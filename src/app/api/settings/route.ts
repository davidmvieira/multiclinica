import { NextRequest, NextResponse } from 'next/server';

import {
  isMissingAgendaTableError,
  resolveAgendaAccessContext,
} from '@/lib/agenda/permissions';
import {
  getAuthenticatedSession,
  setSessionCookies,
  verifySameOrigin,
} from '@/lib/auth/session';
import { sanitizeLogoDataUrl } from '@/lib/branding/logo';
import {
  DEFAULT_DASHBOARD_CONFIG,
  sanitizeDashboardConfig,
} from '@/lib/dashboard/config';
import { getPlanBySlug, isValidPlanSlug } from '@/lib/plans';
import { isSupabaseConfigured } from '@/lib/supabase/config';
import {
  createSupabaseServerClient,
  hasSupabaseServiceRoleKey,
} from '@/lib/supabase/server';
import type {
  AgendaSchedule,
  AgendaService,
  AgendaSpecialty,
  MemberRole,
} from '@/types/agenda';
import type {
  OrganizationInviteStatus,
  SettingsMember,
  SettingsProfessional,
  SettingsUnit,
} from '@/types/settings';

const VALID_TIMEZONES = new Set([
  'America/Sao_Paulo',
  'America/Manaus',
  'America/Belem',
  'America/Fortaleza',
  'America/Cuiaba',
  'America/Rio_Branco',
  'America/Noronha',
]);

function isMissingColumnError(
  err: { code?: string | null; message?: string | null } | null | undefined
): boolean {
  return err?.code === '42703' || err?.code === 'PGRST204';
}

export async function GET(req: NextRequest) {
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

  const supabase = createSupabaseServerClient(session.accessToken);

  try {
    const { context, migrationPending } = await resolveAgendaAccessContext(
      supabase,
      session.user.id,
      session.user.email,
      session.activeOrganizationId
    );

    if (migrationPending) {
      return NextResponse.json(
        {
          error: 'As tabelas da clínica ainda não existem no Supabase.',
          code: 'TABLE_NOT_FOUND',
        },
        { status: 404 }
      );
    }

    let planSlug = isValidPlanSlug(session.user.plan_slug)
      ? session.user.plan_slug
      : 'free';

    const { data: subRow } = await supabase
      .from('subscriptions')
      .select('plan_slug')
      .eq('user_id', session.user.id)
      .maybeSingle();

    if (subRow && isValidPlanSlug(subRow.plan_slug)) {
      planSlug = subRow.plan_slug;
    }

    const planDef = getPlanBySlug(planSlug);
    const planLimits = {
      planSlug: planDef.slug,
      planName: planDef.name,
      maxProfessionals: planDef.max_professionals,
      maxPatients: planDef.max_patients,
    };

    if (!context) {
      const response = NextResponse.json({
        organization: null,
        currentUserId: session.user.id,
        role: 'admin' as MemberRole,
        isAdmin: true,
        isOwner: true,
        hasServiceRole: hasSupabaseServiceRoleKey(),
        needsBootstrap: true,
        settingsMigrationPending: false,
        serviceTypesMigrationPending: false,
        members: [],
        units: [],
        professionals: [],
        specialties: [],
        services: [],
        patientCount: 0,
        planLimits,
      });
      if (session.refreshed) {
        setSessionCookies(
          response,
          req,
          session.accessToken,
          session.refreshToken
        );
      }
      return response;
    }

    const orgId = context.organization.id;
    const isOwner = context.organization.owner_user_id === session.user.id;

    if (!context.isAdmin) {
      const response = NextResponse.json({
        organization: context.organization,
        organizations: context.organizations,
        currentUserId: session.user.id,
        role: context.role,
        isAdmin: false,
        isOwner: false,
        hasServiceRole: false,
        needsBootstrap: false,
        settingsMigrationPending: false,
        serviceTypesMigrationPending: false,
        members: [],
        units: [],
        professionals: [],
        specialties: [],
        services: [],
        patientCount: 0,
        planLimits,
      });
      if (session.refreshed) {
        setSessionCookies(
          response,
          req,
          session.accessToken,
          session.refreshToken
        );
      }
      return response;
    }

    let settingsMigrationPending = false;

    const membersRes = await supabase
      .from('organization_members')
      .select(
        'id, organization_id, user_id, unit_id, role, display_name, email, phone, is_active, invite_status, created_at'
      )
      .eq('organization_id', orgId)
      .order('created_at', { ascending: true });

    let membersRows: Record<string, unknown>[] = (membersRes.data ?? []) as Record<
      string,
      unknown
    >[];
    let membersError = membersRes.error;

    if (membersError && membersError.code === '42703') {
      settingsMigrationPending = true;
      const fallback = await supabase
        .from('organization_members')
        .select(
          'id, organization_id, user_id, unit_id, role, display_name, email, created_at'
        )
        .eq('organization_id', orgId)
        .order('created_at', { ascending: true });

      membersError = fallback.error;
      membersRows = (fallback.data ?? []).map((row) => ({
        ...row,
        phone: null,
        is_active: true,
        invite_status: 'active',
      }));
    }

    const unitsRes = await supabase
      .from('units')
      .select(
        'id, organization_id, name, address, phone, timezone, is_active, created_at'
      )
      .eq('organization_id', orgId)
      .order('created_at', { ascending: true });

    let unitsRows: Record<string, unknown>[] = (unitsRes.data ?? []) as Record<
      string,
      unknown
    >[];
    let unitsError = unitsRes.error;

    if (unitsError && unitsError.code === '42703') {
      settingsMigrationPending = true;
      const fallback = await supabase
        .from('units')
        .select('id, organization_id, name, address, timezone, is_active, created_at')
        .eq('organization_id', orgId)
        .order('created_at', { ascending: true });
      unitsError = fallback.error;
      unitsRows = (fallback.data ?? []).map((row) => ({ ...row, phone: null }));
    }

    let logoMigrationPending = false;
    let dashboardConfigMigrationPending = false;
    let dashboardConfig = DEFAULT_DASHBOARD_CONFIG;

    const orgLogoCheck = await supabase
      .from('organizations')
      .select('logo_url')
      .eq('id', orgId)
      .maybeSingle();

    if (orgLogoCheck.error && isMissingColumnError(orgLogoCheck.error)) {
      logoMigrationPending = true;
    }

    const orgDashboardCfgRes = await supabase
      .from('organizations')
      .select('dashboard_config')
      .eq('id', orgId)
      .maybeSingle();

    if (
      orgDashboardCfgRes.error &&
      isMissingColumnError(orgDashboardCfgRes.error)
    ) {
      dashboardConfigMigrationPending = true;
    } else if (orgDashboardCfgRes.data?.dashboard_config) {
      dashboardConfig = sanitizeDashboardConfig(
        orgDashboardCfgRes.data.dashboard_config
      );
    }

    const profsRes = await supabase
      .from('professionals')
      .select(
        'id, organization_id, unit_id, user_id, name, email, phone, council_number, color, logo_url, is_active'
      )
      .eq('organization_id', orgId)
      .order('created_at', { ascending: true });

    let profsRows: Record<string, unknown>[] = (profsRes.data ?? []) as Record<
      string,
      unknown
    >[];
    let profsError = profsRes.error;

    if (profsError && isMissingColumnError(profsError)) {
      const fallbackWithExtra = await supabase
        .from('professionals')
        .select(
          'id, organization_id, unit_id, user_id, name, email, phone, council_number, color, is_active'
        )
        .eq('organization_id', orgId)
        .order('created_at', { ascending: true });

      if (
        fallbackWithExtra.error &&
        isMissingColumnError(fallbackWithExtra.error)
      ) {
        settingsMigrationPending = true;
        logoMigrationPending = true;
        const fallbackBasic = await supabase
          .from('professionals')
          .select('id, organization_id, unit_id, user_id, name, email, color, is_active')
          .eq('organization_id', orgId)
          .order('created_at', { ascending: true });
        profsError = fallbackBasic.error;
        profsRows = (fallbackBasic.data ?? []).map((row) => ({
          ...row,
          phone: null,
          council_number: null,
          logo_url: null,
        }));
      } else {
        logoMigrationPending = true;
        profsError = fallbackWithExtra.error;
        profsRows = (fallbackWithExtra.data ?? []).map((row) => ({
          ...row,
          logo_url: null,
        }));
      }
    }

    let serviceTypesMigrationPending = false;

    const [
      specsRes,
      profSpecsExtRes,
      profUnitsExtRes,
      schedulesRes,
      servicesExtRes,
      patientsCountRes,
    ] = await Promise.all([
      supabase
        .from('specialties')
        .select('id, organization_id, name, color')
        .eq('organization_id', orgId)
        .order('name', { ascending: true }),
      supabase
        .from('professional_specialties')
        .select('professional_id, specialty_id, unit_ids, unit_durations'),
      supabase
        .from('professional_units')
        .select('professional_id, unit_id, default_duration_minutes'),
      supabase
        .from('schedules')
        .select(
          'id, organization_id, unit_id, professional_id, name, slot_duration_minutes, min_advance_minutes, allow_overbooking, is_active'
        )
        .eq('organization_id', orgId),
      supabase
        .from('services')
        .select(
          'id, organization_id, specialty_id, unit_id, professional_id, billing_origin, package_sessions_count, name, duration_minutes, is_active'
        )
        .eq('organization_id', orgId)
        .order('name', { ascending: true }),
      supabase
        .from('patients')
        .select('id', { count: 'exact', head: true })
        .eq('organization_id', orgId),
    ]);

    let profSpecsRows = (profSpecsExtRes.data ?? []) as Array<{
      professional_id: string;
      specialty_id: string;
      unit_ids?: string[] | null;
      unit_durations?: Record<string, number> | null;
    }>;
    let profSpecsError = profSpecsExtRes.error;
    if (profSpecsError && profSpecsError.code === '42703') {
      serviceTypesMigrationPending = true;
      const fallbackWithUnits = await supabase
        .from('professional_specialties')
        .select('professional_id, specialty_id, unit_ids');
      if (fallbackWithUnits.error && fallbackWithUnits.error.code === '42703') {
        const fallbackBasic = await supabase
          .from('professional_specialties')
          .select('professional_id, specialty_id');
        profSpecsError = fallbackBasic.error;
        profSpecsRows = (fallbackBasic.data ?? []).map((row) => ({
          ...row,
          unit_ids: null,
          unit_durations: null,
        }));
      } else {
        profSpecsError = fallbackWithUnits.error;
        profSpecsRows = (fallbackWithUnits.data ?? []).map((row) => ({
          ...row,
          unit_durations: null,
        }));
      }
    }

    let profUnitsRows = (profUnitsExtRes.data ?? []) as Array<{
      professional_id: string;
      unit_id: string;
      default_duration_minutes?: number | null;
    }>;
    let profUnitsError = profUnitsExtRes.error;
    if (profUnitsError && profUnitsError.code === '42703') {
      serviceTypesMigrationPending = true;
      const fallback = await supabase
        .from('professional_units')
        .select('professional_id, unit_id');
      profUnitsError = fallback.error;
      profUnitsRows = (fallback.data ?? []).map((row) => ({
        ...row,
        default_duration_minutes: null,
      }));
    }

    let servicesRows = (servicesExtRes.data ?? []) as AgendaService[];
    let servicesError = servicesExtRes.error;
    if (servicesError && servicesError.code === '42703') {
      serviceTypesMigrationPending = true;
      const fallback = await supabase
        .from('services')
        .select('id, organization_id, specialty_id, name, duration_minutes, is_active')
        .eq('organization_id', orgId)
        .order('name', { ascending: true });
      servicesError = fallback.error;
      servicesRows = ((fallback.data ?? []) as AgendaService[]).map((s) => ({
        ...s,
        unit_id: null,
        professional_id: null,
        billing_origin: 'particular_single',
        package_sessions_count: 1,
      }));
    }

    const firstErr =
      membersError ||
      unitsError ||
      profsError ||
      specsRes.error ||
      profSpecsError ||
      schedulesRes.error ||
      servicesError;

    if (firstErr) {
      if (isMissingAgendaTableError(firstErr)) {
        return NextResponse.json(
          {
            error: 'As tabelas da clínica ainda não existem no Supabase.',
            code: 'TABLE_NOT_FOUND',
          },
          { status: 404 }
        );
      }
      throw new Error(
        `[settings:${firstErr.code ?? 'ERR'}] ${firstErr.message ?? 'Erro ao carregar configurações'}`
      );
    }

    const specsByProf = new Map<string, string[]>();
    const specUnitsByProf = new Map<string, Record<string, string[]>>();
    const specUnitDurationsByProf = new Map<
      string,
      Record<string, Record<string, number>>
    >();
    for (const link of profSpecsRows) {
      const list = specsByProf.get(link.professional_id) ?? [];
      list.push(link.specialty_id);
      specsByProf.set(link.professional_id, list);

      if (Array.isArray(link.unit_ids) && link.unit_ids.length > 0) {
        const current = specUnitsByProf.get(link.professional_id) ?? {};
        current[link.specialty_id] = link.unit_ids.filter(
          (u): u is string => typeof u === 'string'
        );
        specUnitsByProf.set(link.professional_id, current);
      }

      if (
        link.unit_durations &&
        typeof link.unit_durations === 'object' &&
        !Array.isArray(link.unit_durations)
      ) {
        const cleanMap: Record<string, number> = {};
        for (const [uid, mins] of Object.entries(link.unit_durations)) {
          if (typeof mins === 'number' && mins >= 10 && mins <= 240) {
            cleanMap[uid] = Math.round(mins);
          }
        }
        if (Object.keys(cleanMap).length > 0) {
          const currentDurs =
            specUnitDurationsByProf.get(link.professional_id) ?? {};
          currentDurs[link.specialty_id] = cleanMap;
          specUnitDurationsByProf.set(link.professional_id, currentDurs);
        }
      }
    }

    const unitsByProf = new Map<string, string[]>();
    const unitDurationsByProf = new Map<string, Record<string, number>>();
    if (!profUnitsError) {
      for (const link of profUnitsRows) {
        const list = unitsByProf.get(link.professional_id) ?? [];
        list.push(link.unit_id);
        unitsByProf.set(link.professional_id, list);

        if (
          typeof link.default_duration_minutes === 'number' &&
          link.default_duration_minutes >= 10 &&
          link.default_duration_minutes <= 240
        ) {
          const durations = unitDurationsByProf.get(link.professional_id) ?? {};
          durations[link.unit_id] = link.default_duration_minutes;
          unitDurationsByProf.set(link.professional_id, durations);
        }
      }
    }

    const scheduleByProf = new Map<string, AgendaSchedule>();
    for (const sched of (schedulesRes.data ?? []) as AgendaSchedule[]) {
      scheduleByProf.set(sched.professional_id, sched);
    }

    const professionals: SettingsProfessional[] = profsRows.map((prof) => {
      const profId = String(prof.id);
      const sched = scheduleByProf.get(profId);
      const primaryUnitId = (prof.unit_id as string | null) ?? null;
      const unitIds = Array.from(
        new Set([
          ...(primaryUnitId ? [primaryUnitId] : []),
          ...(unitsByProf.get(profId) ?? []),
        ])
      );
      return {
        id: profId,
        organization_id: String(prof.organization_id),
        unit_id: primaryUnitId,
        unit_ids: unitIds,
        unit_durations: unitDurationsByProf.get(profId) ?? {},
        specialty_units: specUnitsByProf.get(profId) ?? {},
        specialty_unit_durations: specUnitDurationsByProf.get(profId) ?? {},
        user_id: (prof.user_id as string | null) ?? null,
        name: String(prof.name ?? ''),
        email: (prof.email as string | null) ?? null,
        phone: (prof.phone as string | null) ?? null,
        council_number: (prof.council_number as string | null) ?? null,
        color: String(prof.color ?? '#059669'),
        logo_url: (prof.logo_url as string | null) ?? null,
        is_active: prof.is_active !== false,
        specialty_ids: specsByProf.get(profId) ?? [],
        schedule: sched
          ? {
              id: sched.id,
              slot_duration_minutes: sched.slot_duration_minutes,
              is_active: sched.is_active,
              allow_overbooking: sched.allow_overbooking,
            }
          : null,
      };
    });

    const members: SettingsMember[] = membersRows.map((m) => {
      const userId = (m.user_id as string | null) ?? null;
      const inviteRaw = m.invite_status;
      return {
        id: String(m.id),
        organization_id: String(m.organization_id),
        user_id: userId,
        unit_id: (m.unit_id as string | null) ?? null,
        role: m.role as MemberRole,
        display_name: (m.display_name as string | null) ?? null,
        email: (m.email as string | null) ?? null,
        phone: (m.phone as string | null) ?? null,
        is_active: m.is_active !== false,
        invite_status: (inviteRaw === 'pending' || inviteRaw === 'inactive'
          ? inviteRaw
          : userId
            ? 'active'
            : 'pending') as OrganizationInviteStatus,
        created_at: String(m.created_at ?? ''),
        is_owner:
          Boolean(userId) && userId === context.organization.owner_user_id,
      };
    });

    const response = NextResponse.json({
      organization: context.organization,
      organizations: context.organizations,
      currentUserId: session.user.id,
      role: context.role,
      isAdmin: true,
      isOwner,
      hasServiceRole: hasSupabaseServiceRoleKey(),
      needsBootstrap: false,
      settingsMigrationPending,
      serviceTypesMigrationPending,
      logoMigrationPending,
      dashboardConfigMigrationPending,
      dashboardConfig,
      members,
      units: unitsRows as unknown as SettingsUnit[],
      professionals,
      specialties: (specsRes.data ?? []) as AgendaSpecialty[],
      services: servicesRows,
      patientCount: patientsCountRes.count ?? 0,
      planLimits,
    });

    if (session.refreshed) {
      setSessionCookies(
        response,
        req,
        session.accessToken,
        session.refreshToken
      );
    }
    return response;
  } catch (err) {
    console.error('[GET /api/settings] failed:', err);
    const detail = err instanceof Error ? err.message : '';
    return NextResponse.json(
      {
        error: detail
          ? `Não foi possível carregar as configurações (${detail}).`
          : 'Não foi possível carregar as configurações.',
      },
      { status: 502 }
    );
  }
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

  const supabase = createSupabaseServerClient(session.accessToken);
  const { context } = await resolveAgendaAccessContext(
    supabase,
    session.user.id,
    session.user.email,
    session.activeOrganizationId
  );

  if (!context || !context.isAdmin) {
    return NextResponse.json(
      { error: 'Apenas administradores podem atualizar os dados da clínica.' },
      { status: 403 }
    );
  }

  if (
    context.organization.owner_user_id !== session.user.id &&
    context.role !== 'admin'
  ) {
    return NextResponse.json(
      {
        error:
          'Apenas o administrador principal da clínica pode alterar nome e fuso horário.',
      },
      { status: 403 }
    );
  }

  const name =
    typeof body.name === 'string' && body.name.trim()
      ? body.name.trim().slice(0, 120)
      : context.organization.name;
  const timezone =
    typeof body.timezone === 'string' && VALID_TIMEZONES.has(body.timezone)
      ? body.timezone
      : context.organization.timezone;

  if (name.length < 2) {
    return NextResponse.json(
      { error: 'Informe um nome válido para a clínica.' },
      { status: 400 }
    );
  }

  const hasLogoField = Object.prototype.hasOwnProperty.call(body, 'logoUrl');
  let sanitizedLogo: string | null | undefined = undefined;
  if (hasLogoField) {
    const check = sanitizeLogoDataUrl(body.logoUrl);
    if (!check.valid) {
      return NextResponse.json(
        { error: check.error ?? 'Imagem de logotipo inválida.' },
        { status: 400 }
      );
    }
    sanitizedLogo = check.value;
  }

  const hasDashboardConfigField = Object.prototype.hasOwnProperty.call(
    body,
    'dashboardConfig'
  );
  const sanitizedDashboardConfig = hasDashboardConfigField
    ? sanitizeDashboardConfig(body.dashboardConfig)
    : undefined;

  const updatePayload: Record<string, unknown> = { name, timezone };
  if (sanitizedLogo !== undefined) {
    updatePayload.logo_url = sanitizedLogo;
  }
  if (sanitizedDashboardConfig !== undefined) {
    updatePayload.dashboard_config = sanitizedDashboardConfig;
  }

  let { data: updated, error } = await supabase
    .from('organizations')
    .update(updatePayload)
    .eq('id', context.organization.id)
    .select('id, owner_user_id, name, timezone, logo_url')
    .single();

  if (error && isMissingColumnError(error) && sanitizedDashboardConfig !== undefined) {
    return NextResponse.json(
      {
        error:
          'A coluna de configuração do painel ainda não foi criada no banco. Execute a Seção 13 do sql.md no Supabase.',
        code: 'DASHBOARD_CONFIG_MIGRATION_PENDING',
      },
      { status: 409 }
    );
  }

  if (error && isMissingColumnError(error) && sanitizedLogo !== undefined) {
    return NextResponse.json(
      {
        error:
          'A coluna de logotipo ainda não foi criada no banco de dados. Execute a Seção 12 do sql.md no Supabase.',
        code: 'LOGO_MIGRATION_PENDING',
      },
      { status: 409 }
    );
  }

  if (error && isMissingColumnError(error)) {
    const fallback = await supabase
      .from('organizations')
      .update({ name, timezone })
      .eq('id', context.organization.id)
      .select('id, owner_user_id, name, timezone')
      .single();
    updated = fallback.data ? { ...fallback.data, logo_url: null } : null;
    error = fallback.error;
  }

  if (error || !updated) {
    const isPermissionError =
      error?.code === '42501' || error?.code === 'PGRST116';
    return NextResponse.json(
      {
        error: isPermissionError
          ? 'Permissão de atualização bloqueada no banco. Execute a Seção 12 do sql.md para liberar administradores da clínica.'
          : 'Não foi possível atualizar os dados da clínica. Verifique se a Seção 12 do sql.md já foi executada.',
      },
      { status: isPermissionError ? 403 : 502 }
    );
  }

  const response = NextResponse.json({
    organization: updated,
    ...(sanitizedDashboardConfig ? { dashboardConfig: sanitizedDashboardConfig } : {}),
  });
  if (session.refreshed) {
    setSessionCookies(
      response,
      req,
      session.accessToken,
      session.refreshToken
    );
  }
  return response;
}
