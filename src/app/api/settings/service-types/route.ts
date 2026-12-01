import { NextRequest, NextResponse } from 'next/server';

import { resolveAgendaAccessContext } from '@/lib/agenda/permissions';
import {
  getAuthenticatedSession,
  setSessionCookies,
  verifySameOrigin,
} from '@/lib/auth/session';
import { isValidBillingOrigin } from '@/lib/financeiro/server';
import { isSupabaseConfigured } from '@/lib/supabase/config';
import { createSupabaseServerClient } from '@/lib/supabase/server';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: NextRequest) {
  if (!verifySameOrigin(req)) {
    return NextResponse.json(
      { error: 'Origem da requisição não autorizada.' },
      { status: 403 }
    );
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { error: 'Supabase não configurado.', code: 'SUPABASE_NOT_CONFIGURED' },
      { status: 503 }
    );
  }

  const session = await getAuthenticatedSession(req);
  if (!session) {
    return NextResponse.json(
      { error: 'Autenticação necessária.', code: 'UNAUTHORIZED' },
      { status: 401 }
    );
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: 'Formato de requisição inválido.' },
      { status: 400 }
    );
  }

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name || name.length < 2 || name.length > 120) {
    return NextResponse.json(
      { error: 'Informe o nome do tipo de atendimento (2 a 120 caracteres).' },
      { status: 400 }
    );
  }

  const durationMinutes =
    typeof body.durationMinutes === 'number' &&
    Number.isFinite(body.durationMinutes) &&
    body.durationMinutes >= 10 &&
    body.durationMinutes <= 240
      ? Math.round(body.durationMinutes)
      : 60;

  const specialtyId =
    typeof body.specialtyId === 'string' && UUID_REGEX.test(body.specialtyId)
      ? body.specialtyId
      : null;
  const unitId =
    typeof body.unitId === 'string' && UUID_REGEX.test(body.unitId)
      ? body.unitId
      : null;
  const professionalId =
    typeof body.professionalId === 'string' && UUID_REGEX.test(body.professionalId)
      ? body.professionalId
      : null;

  const billingOrigin = isValidBillingOrigin(body.billingOrigin)
    ? body.billingOrigin
    : 'particular_single';

  const packageSessionsCount =
    billingOrigin === 'particular_package' &&
    typeof body.packageSessionsCount === 'number' &&
    Number.isInteger(body.packageSessionsCount) &&
    body.packageSessionsCount >= 1 &&
    body.packageSessionsCount <= 200
      ? body.packageSessionsCount
      : 1;

  const supabase = createSupabaseServerClient(session.accessToken);
  const { context } = await resolveAgendaAccessContext(
    supabase,
    session.user.id,
    session.user.email,
    session.activeOrganizationId
  );

  if (!context || !context.isAdmin) {
    return NextResponse.json(
      {
        error:
          'Apenas administradores ou gestores podem configurar tipos de atendimento.',
      },
      { status: 403 }
    );
  }

  // Require at least one schedule configured for a professional before creating attendance types
  const { count: scheduleCount } = await supabase
    .from('schedules')
    .select('id', { count: 'exact', head: true })
    .eq('organization_id', context.organization.id);

  if ((scheduleCount ?? 0) === 0) {
    return NextResponse.json(
      {
        error:
          'Cadastre primeiro um profissional com agenda ativa antes de configurar os tipos de atendimento.',
      },
      { status: 400 }
    );
  }

  if (specialtyId) {
    const { data: sp } = await supabase
      .from('specialties')
      .select('id')
      .eq('organization_id', context.organization.id)
      .eq('id', specialtyId)
      .maybeSingle();
    if (!sp) {
      return NextResponse.json(
        { error: 'Especialidade inválida para esta clínica.' },
        { status: 400 }
      );
    }
  }

  if (unitId) {
    const { data: u } = await supabase
      .from('units')
      .select('id')
      .eq('organization_id', context.organization.id)
      .eq('id', unitId)
      .maybeSingle();
    if (!u) {
      return NextResponse.json(
        { error: 'Unidade inválida para esta clínica.' },
        { status: 400 }
      );
    }
  }

  if (professionalId) {
    const { data: p } = await supabase
      .from('professionals')
      .select('id')
      .eq('organization_id', context.organization.id)
      .eq('id', professionalId)
      .maybeSingle();
    if (!p) {
      return NextResponse.json(
        { error: 'Profissional inválido para esta clínica.' },
        { status: 400 }
      );
    }
  }

  let { data: service, error } = await supabase
    .from('services')
    .insert({
      organization_id: context.organization.id,
      specialty_id: specialtyId,
      unit_id: unitId,
      professional_id: professionalId,
      billing_origin: billingOrigin,
      package_sessions_count: packageSessionsCount,
      name,
      duration_minutes: durationMinutes,
      is_active: true,
    })
    .select(
      'id, organization_id, specialty_id, unit_id, professional_id, billing_origin, package_sessions_count, name, duration_minutes, is_active'
    )
    .single();

  let migrationPending = false;
  if (error && error.code === '42703') {
    migrationPending = true;
    const fallback = await supabase
      .from('services')
      .insert({
        organization_id: context.organization.id,
        specialty_id: specialtyId,
        name,
        duration_minutes: durationMinutes,
        is_active: true,
      })
      .select('id, organization_id, specialty_id, name, duration_minutes, is_active')
      .single();
    service = fallback.data
      ? {
          ...fallback.data,
          unit_id: null,
          professional_id: null,
          billing_origin: 'particular_single',
          package_sessions_count: 1,
        }
      : null;
    error = fallback.error;
  }

  if (error || !service) {
    return NextResponse.json(
      { error: 'Não foi possível cadastrar o tipo de atendimento.' },
      { status: 502 }
    );
  }

  const response = NextResponse.json(
    { service, migrationPending },
    { status: 201 }
  );
  if (session.refreshed) {
    setSessionCookies(response, req, session.accessToken, session.refreshToken);
  }
  return response;
}

export async function PATCH(req: NextRequest) {
  if (!verifySameOrigin(req)) {
    return NextResponse.json(
      { error: 'Origem da requisição não autorizada.' },
      { status: 403 }
    );
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { error: 'Supabase não configurado.', code: 'SUPABASE_NOT_CONFIGURED' },
      { status: 503 }
    );
  }

  const session = await getAuthenticatedSession(req);
  if (!session) {
    return NextResponse.json(
      { error: 'Autenticação necessária.', code: 'UNAUTHORIZED' },
      { status: 401 }
    );
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: 'Formato de requisição inválido.' },
      { status: 400 }
    );
  }

  const id = typeof body.id === 'string' ? body.id.trim() : '';
  if (!UUID_REGEX.test(id)) {
    return NextResponse.json(
      { error: 'Identificador do tipo de atendimento inválido.' },
      { status: 400 }
    );
  }

  const supabase = createSupabaseServerClient(session.accessToken);
  const { context } = await resolveAgendaAccessContext(
    supabase,
    session.user.id,
    session.user.email,
    session.activeOrganizationId
  );

  if (!context || !context.isAdmin) {
    return NextResponse.json(
      {
        error:
          'Apenas administradores ou gestores podem editar tipos de atendimento.',
      },
      { status: 403 }
    );
  }

  const baseUpdates: Record<string, unknown> = {};
  if (typeof body.name === 'string') {
    const trimmed = body.name.trim();
    if (trimmed.length < 2 || trimmed.length > 120) {
      return NextResponse.json(
        { error: 'O nome deve ter entre 2 e 120 caracteres.' },
        { status: 400 }
      );
    }
    baseUpdates.name = trimmed;
  }
  if (
    typeof body.durationMinutes === 'number' &&
    Number.isFinite(body.durationMinutes) &&
    body.durationMinutes >= 10 &&
    body.durationMinutes <= 240
  ) {
    baseUpdates.duration_minutes = Math.round(body.durationMinutes);
  }
  if (body.specialtyId !== undefined) {
    baseUpdates.specialty_id =
      typeof body.specialtyId === 'string' && UUID_REGEX.test(body.specialtyId)
        ? body.specialtyId
        : null;
  }
  if (typeof body.isActive === 'boolean') {
    baseUpdates.is_active = body.isActive;
  }

  const extendedUpdates: Record<string, unknown> = { ...baseUpdates };
  if (body.unitId !== undefined) {
    extendedUpdates.unit_id =
      typeof body.unitId === 'string' && UUID_REGEX.test(body.unitId)
        ? body.unitId
        : null;
  }
  if (body.professionalId !== undefined) {
    extendedUpdates.professional_id =
      typeof body.professionalId === 'string' &&
      UUID_REGEX.test(body.professionalId)
        ? body.professionalId
        : null;
  }
  if (body.billingOrigin !== undefined && isValidBillingOrigin(body.billingOrigin)) {
    extendedUpdates.billing_origin = body.billingOrigin;
  }
  if (
    typeof body.packageSessionsCount === 'number' &&
    Number.isInteger(body.packageSessionsCount) &&
    body.packageSessionsCount >= 1 &&
    body.packageSessionsCount <= 200
  ) {
    extendedUpdates.package_sessions_count = body.packageSessionsCount;
  }

  let { data: updated, error } = await supabase
    .from('services')
    .update(extendedUpdates)
    .eq('id', id)
    .eq('organization_id', context.organization.id)
    .select(
      'id, organization_id, specialty_id, unit_id, professional_id, billing_origin, package_sessions_count, name, duration_minutes, is_active'
    )
    .single();

  if (error && error.code === '42703') {
    const fallback = await supabase
      .from('services')
      .update(baseUpdates)
      .eq('id', id)
      .eq('organization_id', context.organization.id)
      .select('id, organization_id, specialty_id, name, duration_minutes, is_active')
      .single();
    updated = fallback.data
      ? {
          ...fallback.data,
          unit_id: null,
          professional_id: null,
          billing_origin: 'particular_single',
          package_sessions_count: 1,
        }
      : null;
    error = fallback.error;
  }

  if (error || !updated) {
    return NextResponse.json(
      { error: 'Não foi possível atualizar o tipo de atendimento.' },
      { status: 502 }
    );
  }

  const response = NextResponse.json({ service: updated });
  if (session.refreshed) {
    setSessionCookies(response, req, session.accessToken, session.refreshToken);
  }
  return response;
}

export async function DELETE(req: NextRequest) {
  if (!verifySameOrigin(req)) {
    return NextResponse.json(
      { error: 'Origem da requisição não autorizada.' },
      { status: 403 }
    );
  }

  const session = await getAuthenticatedSession(req);
  if (!session) {
    return NextResponse.json(
      { error: 'Autenticação necessária.', code: 'UNAUTHORIZED' },
      { status: 401 }
    );
  }

  const id = req.nextUrl.searchParams.get('id') ?? '';
  if (!UUID_REGEX.test(id)) {
    return NextResponse.json(
      { error: 'Identificador inválido.' },
      { status: 400 }
    );
  }

  const supabase = createSupabaseServerClient(session.accessToken);
  const { context } = await resolveAgendaAccessContext(
    supabase,
    session.user.id,
    session.user.email,
    session.activeOrganizationId
  );

  if (!context || !context.isAdmin) {
    return NextResponse.json(
      { error: 'Permissão negada.' },
      { status: 403 }
    );
  }

  const { error } = await supabase
    .from('services')
    .update({ is_active: false })
    .eq('id', id)
    .eq('organization_id', context.organization.id);

  if (error) {
    return NextResponse.json(
      { error: 'Não foi possível desativar o tipo de atendimento.' },
      { status: 502 }
    );
  }

  return NextResponse.json({ ok: true });
}
