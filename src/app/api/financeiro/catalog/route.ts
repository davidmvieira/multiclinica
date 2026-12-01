import { NextRequest, NextResponse } from 'next/server';

import { resolveAgendaAccessContext } from '@/lib/agenda/permissions';
import {
  getAuthenticatedSession,
  setSessionCookies,
  verifySameOrigin,
} from '@/lib/auth/session';
import {
  cleanOptionalText,
  extractSourceIp,
} from '@/lib/evaluations/server';
import {
  ALL_PAYMENT_METHODS,
  canUserManageFinanceCatalog,
  canUserManagePriceTable,
  isValidBillingOrigin,
  isValidPaymentMethod,
  parseNonNegativeCents,
  recordFinancialAuditEvent,
  sanitizeMethodPricesCents,
} from '@/lib/financeiro/server';
import { isSupabaseConfigured } from '@/lib/supabase/config';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import type { PaymentMethod } from '@/types/financeiro';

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

  const supabase = createSupabaseServerClient(session.accessToken);
  const { context } = await resolveAgendaAccessContext(
    supabase,
    session.user.id,
    session.user.email,
    session.activeOrganizationId
  );

  if (!context) {
    return NextResponse.json(
      { error: 'Organização clínica não encontrada.' },
      { status: 404 }
    );
  }

  const kind = typeof body.kind === 'string' ? body.kind : '';
  const isOwner = context.organization.owner_user_id === session.user.id;
  const isPriceKind = kind === 'price_item' || kind === 'upsert_service_price';

  let hasActiveProf = false;
  if (isPriceKind && !canUserManageFinanceCatalog(context.role, isOwner)) {
    const { data: profRows } = await supabase
      .from('professionals')
      .select('id')
      .eq('organization_id', context.organization.id)
      .eq('user_id', session.user.id)
      .limit(1);
    hasActiveProf = Array.isArray(profRows) && profRows.length > 0;
  }

  const allowed = isPriceKind
    ? canUserManagePriceTable(context.role, isOwner, hasActiveProf)
    : canUserManageFinanceCatalog(context.role, isOwner);

  if (!allowed) {
    return NextResponse.json(
      {
        error: isPriceKind
          ? 'Permissão negada para adequar valores de consulta.'
          : 'Apenas Administrador, Gestor de Unidade ou Financeiro podem alterar convênios e formas de pagamento.',
      },
      { status: 403 }
    );
  }

  const sourceIp = extractSourceIp(req);
  const actorName = session.user.name || session.user.email || 'Usuário';

  if (kind === 'insurance') {
    const name = cleanOptionalText(body.name, 120);
    if (!name || name.length < 2) {
      return NextResponse.json(
        { error: 'Informe o nome do convênio / operadora.' },
        { status: 400 }
      );
    }
    const ansCode = cleanOptionalText(body.ansCode, 40);
    const defaultGuideCents =
      parseNonNegativeCents(body.defaultGuideAmountCents ?? 0) ?? 0;
    const defaultCopayCents =
      parseNonNegativeCents(body.defaultCopayAmountCents ?? 0) ?? 0;
    const notes = cleanOptionalText(body.notes, 400);

    const { data, error } = await supabase
      .from('financial_insurances')
      .insert({
        organization_id: context.organization.id,
        name,
        ans_code: ansCode,
        default_guide_amount_cents: defaultGuideCents,
        default_copay_amount_cents: defaultCopayCents,
        notes,
        is_active: true,
      })
      .select('*')
      .single();

    if (error || !data) {
      return NextResponse.json(
        { error: 'Não foi possível salvar o convênio (verifique se já existe com este nome).' },
        { status: 400 }
      );
    }

    await recordFinancialAuditEvent(supabase, {
      organizationId: context.organization.id,
      userId: session.user.id,
      userName: actorName,
      userEmail: session.user.email,
      actionExecuted: 'MANAGE_INSURANCE',
      newValue: {
        id: data.id,
        name,
        defaultGuideAmountCents: defaultGuideCents,
        defaultCopayAmountCents: defaultCopayCents,
      },
      sourceIp,
    });

    const response = NextResponse.json({ insurance: data }, { status: 201 });
    if (session.refreshed) {
      setSessionCookies(response, req, session.accessToken, session.refreshToken);
    }
    return response;
  }

  if (kind === 'upsert_service_price') {
    const serviceId =
      typeof body.serviceId === 'string' && UUID_REGEX.test(body.serviceId)
        ? body.serviceId
        : '';

    if (!serviceId) {
      return NextResponse.json(
        { error: 'Selecione um Tipo de Atendimento válido.' },
        { status: 400 }
      );
    }

    let svcName: string | null = null;
    let svcBillingOrigin = 'particular_single';
    let svcPackageSessions = 1;

    const svcRes = await supabase
      .from('services')
      .select('id, name, billing_origin, package_sessions_count')
      .eq('id', serviceId)
      .eq('organization_id', context.organization.id)
      .maybeSingle();

    if (svcRes.error && svcRes.error.code === '42703') {
      const legacySvc = await supabase
        .from('services')
        .select('id, name')
        .eq('id', serviceId)
        .eq('organization_id', context.organization.id)
        .maybeSingle();
      if (legacySvc.data) {
        svcName = legacySvc.data.name as string;
      }
    } else if (svcRes.data) {
      svcName = svcRes.data.name as string;
      if (isValidBillingOrigin(svcRes.data.billing_origin)) {
        svcBillingOrigin = svcRes.data.billing_origin;
      }
      if (
        typeof svcRes.data.package_sessions_count === 'number' &&
        svcRes.data.package_sessions_count >= 1
      ) {
        svcPackageSessions = svcRes.data.package_sessions_count;
      }
    }

    if (!svcName) {
      return NextResponse.json(
        { error: 'Tipo de Atendimento não encontrado nesta clínica.' },
        { status: 404 }
      );
    }

    const billingOrigin = isValidBillingOrigin(body.billingOrigin)
      ? body.billingOrigin
      : isValidBillingOrigin(svcBillingOrigin)
        ? svcBillingOrigin
        : 'particular_single';

    const nominalCents = parseNonNegativeCents(body.nominalAmountCents);
    if (nominalCents === null) {
      return NextResponse.json(
        { error: 'Informe um valor base válido.' },
        { status: 400 }
      );
    }

    const copayCents =
      billingOrigin === 'insurance'
        ? parseNonNegativeCents(body.copayAmountCents ?? 0) ?? 0
        : 0;

    const packageSessionsCount =
      billingOrigin === 'particular_package'
        ? typeof body.packageSessionsCount === 'number' &&
          Number.isInteger(body.packageSessionsCount) &&
          body.packageSessionsCount >= 1 &&
          body.packageSessionsCount <= 200
          ? body.packageSessionsCount
          : Math.max(svcPackageSessions, 1)
        : 1;

    const insuranceId =
      billingOrigin === 'insurance' &&
      typeof body.insuranceId === 'string' &&
      UUID_REGEX.test(body.insuranceId)
        ? body.insuranceId
        : null;

    const methodPricesCents = sanitizeMethodPricesCents(body.methodPricesCents);
    const customLabel = cleanOptionalText(body.name, 140);
    const itemName = customLabel && customLabel.length >= 2 ? customLabel : svcName;

    const explicitId =
      typeof body.id === 'string' && UUID_REGEX.test(body.id) ? body.id : null;
    const createVariation = Boolean(body.createVariation);

    let targetId = explicitId;
    if (!targetId && !createVariation) {
      let existingQuery = supabase
        .from('financial_price_items')
        .select('id')
        .eq('organization_id', context.organization.id)
        .eq('service_id', serviceId)
        .eq('billing_origin', billingOrigin)
        .eq('is_active', true)
        .limit(1);

      if (insuranceId) {
        existingQuery = existingQuery.eq('insurance_id', insuranceId);
      } else {
        existingQuery = existingQuery.is('insurance_id', null);
      }

      const { data: existingRows } = await existingQuery;
      if (Array.isArray(existingRows) && existingRows.length > 0) {
        targetId = existingRows[0].id as string;
      }
    }

    let savedData: Record<string, unknown> | null = null;
    let methodPricesMigrationPending = false;

    if (targetId) {
      const updatePayload: Record<string, unknown> = {
        name: itemName,
        billing_origin: billingOrigin,
        insurance_id: insuranceId,
        package_sessions_count: packageSessionsCount,
        nominal_amount_cents: nominalCents,
        copay_amount_cents: copayCents,
        method_prices_cents: methodPricesCents,
        is_active: true,
        updated_at: new Date().toISOString(),
      };

      const res = await supabase
        .from('financial_price_items')
        .update(updatePayload)
        .eq('id', targetId)
        .eq('organization_id', context.organization.id)
        .select('*')
        .single();

      if (res.error && res.error.code === '42703') {
        methodPricesMigrationPending = true;
        delete updatePayload.method_prices_cents;
        const legacyRes = await supabase
          .from('financial_price_items')
          .update(updatePayload)
          .eq('id', targetId)
          .eq('organization_id', context.organization.id)
          .select('*')
          .single();
        if (legacyRes.error || !legacyRes.data) {
          return NextResponse.json(
            { error: 'Não foi possível atualizar os valores deste atendimento.' },
            { status: 502 }
          );
        }
        savedData = legacyRes.data as Record<string, unknown>;
      } else if (res.error || !res.data) {
        return NextResponse.json(
          { error: 'Não foi possível atualizar os valores deste atendimento.' },
          { status: 502 }
        );
      } else {
        savedData = res.data as Record<string, unknown>;
      }
    } else {
      const insertPayload: Record<string, unknown> = {
        organization_id: context.organization.id,
        name: itemName,
        billing_origin: billingOrigin,
        insurance_id: insuranceId,
        package_sessions_count: packageSessionsCount,
        nominal_amount_cents: nominalCents,
        copay_amount_cents: copayCents,
        method_prices_cents: methodPricesCents,
        service_id: serviceId,
        is_active: true,
      };

      const res = await supabase
        .from('financial_price_items')
        .insert(insertPayload)
        .select('*')
        .single();

      if (res.error && res.error.code === '42703') {
        methodPricesMigrationPending = true;
        delete insertPayload.method_prices_cents;
        const legacyRes = await supabase
          .from('financial_price_items')
          .insert(insertPayload)
          .select('*')
          .single();
        if (legacyRes.error || !legacyRes.data) {
          return NextResponse.json(
            { error: 'Não foi possível salvar os valores deste atendimento.' },
            { status: 502 }
          );
        }
        savedData = legacyRes.data as Record<string, unknown>;
      } else if (res.error || !res.data) {
        return NextResponse.json(
          { error: 'Não foi possível salvar os valores deste atendimento.' },
          { status: 502 }
        );
      } else {
        savedData = res.data as Record<string, unknown>;
      }
    }

    await recordFinancialAuditEvent(supabase, {
      organizationId: context.organization.id,
      userId: session.user.id,
      userName: actorName,
      userEmail: session.user.email,
      actionExecuted: 'MANAGE_PRICE_TABLE',
      newValue: {
        id: savedData.id,
        serviceId,
        name: itemName,
        billingOrigin,
        nominalAmountCents: nominalCents,
        packageSessionsCount,
        copayAmountCents: copayCents,
        methodPricesCents,
      },
      sourceIp,
    });

    const response = NextResponse.json(
      { priceItem: savedData, methodPricesMigrationPending },
      { status: targetId ? 200 : 201 }
    );
    if (session.refreshed) {
      setSessionCookies(response, req, session.accessToken, session.refreshToken);
    }
    return response;
  }

  if (kind === 'price_item') {
    const name = cleanOptionalText(body.name, 140);
    if (!name || name.length < 2) {
      return NextResponse.json(
        { error: 'Informe o nome do item na tabela de preços.' },
        { status: 400 }
      );
    }

    if (!isValidBillingOrigin(body.billingOrigin)) {
      return NextResponse.json(
        { error: 'Tipo de origem inválido.' },
        { status: 400 }
      );
    }

    const billingOrigin = body.billingOrigin;
    const nominalCents = parseNonNegativeCents(body.nominalAmountCents);
    if (nominalCents === null) {
      return NextResponse.json(
        { error: 'Informe um valor válido.' },
        { status: 400 }
      );
    }

    const copayCents =
      billingOrigin === 'insurance'
        ? parseNonNegativeCents(body.copayAmountCents ?? 0) ?? 0
        : 0;
    const packageSessionsCount =
      billingOrigin === 'particular_package' &&
      typeof body.packageSessionsCount === 'number' &&
      Number.isInteger(body.packageSessionsCount) &&
      body.packageSessionsCount >= 1 &&
      body.packageSessionsCount <= 200
        ? body.packageSessionsCount
        : 1;

    const insuranceId =
      billingOrigin === 'insurance' &&
      typeof body.insuranceId === 'string' &&
      UUID_REGEX.test(body.insuranceId)
        ? body.insuranceId
        : null;

    const serviceId =
      typeof body.serviceId === 'string' && UUID_REGEX.test(body.serviceId)
        ? body.serviceId
        : null;

    const methodPricesCents = sanitizeMethodPricesCents(body.methodPricesCents);

    const insertPayload: Record<string, unknown> = {
      organization_id: context.organization.id,
      name,
      billing_origin: billingOrigin,
      insurance_id: insuranceId,
      package_sessions_count: packageSessionsCount,
      nominal_amount_cents: nominalCents,
      copay_amount_cents: copayCents,
      method_prices_cents: methodPricesCents,
      service_id: serviceId,
      is_active: true,
    };

    let data: Record<string, unknown> | null = null;
    let methodPricesMigrationPending = false;
    const res = await supabase
      .from('financial_price_items')
      .insert(insertPayload)
      .select('*')
      .single();

    if (res.error && res.error.code === '42703') {
      methodPricesMigrationPending = true;
      delete insertPayload.method_prices_cents;
      const legacyRes = await supabase
        .from('financial_price_items')
        .insert(insertPayload)
        .select('*')
        .single();
      if (legacyRes.error || !legacyRes.data) {
        return NextResponse.json(
          { error: 'Não foi possível cadastrar o item na tabela de preços.' },
          { status: 502 }
        );
      }
      data = legacyRes.data as Record<string, unknown>;
    } else if (res.error || !res.data) {
      return NextResponse.json(
        { error: 'Não foi possível cadastrar o item na tabela de preços.' },
        { status: 502 }
      );
    } else {
      data = res.data as Record<string, unknown>;
    }

    await recordFinancialAuditEvent(supabase, {
      organizationId: context.organization.id,
      userId: session.user.id,
      userName: actorName,
      userEmail: session.user.email,
      actionExecuted: 'MANAGE_PRICE_TABLE',
      newValue: {
        id: data.id,
        name,
        billingOrigin,
        nominalAmountCents: nominalCents,
        packageSessionsCount,
        copayAmountCents: copayCents,
        methodPricesCents,
      },
      sourceIp,
    });

    const response = NextResponse.json(
      { priceItem: data, methodPricesMigrationPending },
      { status: 201 }
    );
    if (session.refreshed) {
      setSessionCookies(response, req, session.accessToken, session.refreshToken);
    }
    return response;
  }

  return NextResponse.json(
    { error: 'Tipo de cadastro financeiro inválido.' },
    { status: 400 }
  );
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

  if (!context) {
    return NextResponse.json(
      { error: 'Organização clínica não encontrada.' },
      { status: 404 }
    );
  }

  const kind = typeof body.kind === 'string' ? body.kind : '';
  const isOwner = context.organization.owner_user_id === session.user.id;
  const isPriceKind = kind === 'price_item';

  let hasActiveProf = false;
  if (isPriceKind && !canUserManageFinanceCatalog(context.role, isOwner)) {
    const { data: profRows } = await supabase
      .from('professionals')
      .select('id')
      .eq('organization_id', context.organization.id)
      .eq('user_id', session.user.id)
      .limit(1);
    hasActiveProf = Array.isArray(profRows) && profRows.length > 0;
  }

  const allowed = isPriceKind
    ? canUserManagePriceTable(context.role, isOwner, hasActiveProf)
    : canUserManageFinanceCatalog(context.role, isOwner);

  if (!allowed) {
    return NextResponse.json(
      { error: 'Permissão negada para alterar configurações financeiras.' },
      { status: 403 }
    );
  }

  const sourceIp = extractSourceIp(req);
  const actorName = session.user.name || session.user.email || 'Usuário';

  if (kind === 'payment_settings') {
    const rawMethods = Array.isArray(body.acceptedMethods)
      ? body.acceptedMethods.filter((m): m is PaymentMethod =>
          isValidPaymentMethod(m)
        )
      : [...ALL_PAYMENT_METHODS];

    if (rawMethods.length === 0) {
      return NextResponse.json(
        { error: 'Selecione pelo menos uma forma de pagamento aceita pela clínica.' },
        { status: 400 }
      );
    }

    const uniqueMethods = Array.from(new Set(rawMethods));
    const defaultEmitInvoice = Boolean(body.defaultEmitInvoice);

    const { data, error } = await supabase
      .from('financial_payment_settings')
      .upsert(
        {
          organization_id: context.organization.id,
          accepted_methods: uniqueMethods,
          default_emit_invoice: defaultEmitInvoice,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'organization_id' }
      )
      .select('*')
      .single();

    if (error || !data) {
      return NextResponse.json(
        { error: 'Não foi possível salvar as formas de pagamento.' },
        { status: 502 }
      );
    }

    await recordFinancialAuditEvent(supabase, {
      organizationId: context.organization.id,
      userId: session.user.id,
      userName: actorName,
      userEmail: session.user.email,
      actionExecuted: 'CHANGE_PAYMENT_METHOD',
      newValue: {
        acceptedMethods: uniqueMethods,
        defaultEmitInvoice,
      },
      sourceIp,
    });

    const response = NextResponse.json({ paymentSettings: data });
    if (session.refreshed) {
      setSessionCookies(response, req, session.accessToken, session.refreshToken);
    }
    return response;
  }

  if (kind === 'insurance' && typeof body.id === 'string' && UUID_REGEX.test(body.id)) {
    const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (typeof body.isActive === 'boolean') updates.is_active = body.isActive;
    if (typeof body.name === 'string' && body.name.trim().length >= 2) {
      updates.name = body.name.trim().slice(0, 120);
    }
    if (body.defaultGuideAmountCents !== undefined) {
      const val = parseNonNegativeCents(body.defaultGuideAmountCents);
      if (val !== null) updates.default_guide_amount_cents = val;
    }
    if (body.defaultCopayAmountCents !== undefined) {
      const val = parseNonNegativeCents(body.defaultCopayAmountCents);
      if (val !== null) updates.default_copay_amount_cents = val;
    }

    const { data, error } = await supabase
      .from('financial_insurances')
      .update(updates)
      .eq('id', body.id)
      .eq('organization_id', context.organization.id)
      .select('*')
      .single();

    if (error || !data) {
      return NextResponse.json(
        { error: 'Convênio não encontrado.' },
        { status: 404 }
      );
    }

    await recordFinancialAuditEvent(supabase, {
      organizationId: context.organization.id,
      userId: session.user.id,
      userName: actorName,
      userEmail: session.user.email,
      actionExecuted: 'MANAGE_INSURANCE',
      newValue: updates,
      sourceIp,
    });

    return NextResponse.json({ insurance: data });
  }

  if (kind === 'price_item' && typeof body.id === 'string' && UUID_REGEX.test(body.id)) {
    const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (typeof body.isActive === 'boolean') updates.is_active = body.isActive;
    if (typeof body.name === 'string' && body.name.trim().length >= 2) {
      updates.name = body.name.trim().slice(0, 140);
    }
    if (isValidBillingOrigin(body.billingOrigin)) {
      updates.billing_origin = body.billingOrigin;
      if (body.billingOrigin !== 'insurance') {
        updates.insurance_id = null;
        updates.copay_amount_cents = 0;
      }
      if (body.billingOrigin !== 'particular_package') {
        updates.package_sessions_count = 1;
      }
    }
    if (
      typeof body.insuranceId === 'string' &&
      UUID_REGEX.test(body.insuranceId)
    ) {
      updates.insurance_id = body.insuranceId;
    } else if (body.insuranceId === null) {
      updates.insurance_id = null;
    }
    if (
      typeof body.packageSessionsCount === 'number' &&
      Number.isInteger(body.packageSessionsCount) &&
      body.packageSessionsCount >= 1 &&
      body.packageSessionsCount <= 200
    ) {
      updates.package_sessions_count = body.packageSessionsCount;
    }
    if (body.nominalAmountCents !== undefined) {
      const val = parseNonNegativeCents(body.nominalAmountCents);
      if (val !== null) updates.nominal_amount_cents = val;
    }
    if (body.copayAmountCents !== undefined) {
      const val = parseNonNegativeCents(body.copayAmountCents);
      if (val !== null) updates.copay_amount_cents = val;
    }
    if (body.methodPricesCents !== undefined) {
      updates.method_prices_cents = sanitizeMethodPricesCents(
        body.methodPricesCents
      );
    }

    let data: Record<string, unknown> | null = null;
    let methodPricesMigrationPending = false;
    const res = await supabase
      .from('financial_price_items')
      .update(updates)
      .eq('id', body.id)
      .eq('organization_id', context.organization.id)
      .select('*')
      .single();

    if (res.error && res.error.code === '42703') {
      methodPricesMigrationPending = true;
      delete updates.method_prices_cents;
      const legacyRes = await supabase
        .from('financial_price_items')
        .update(updates)
        .eq('id', body.id)
        .eq('organization_id', context.organization.id)
        .select('*')
        .single();
      if (legacyRes.error || !legacyRes.data) {
        return NextResponse.json(
          { error: 'Item de tabela não encontrado.' },
          { status: 404 }
        );
      }
      data = legacyRes.data as Record<string, unknown>;
    } else if (res.error || !res.data) {
      return NextResponse.json(
        { error: 'Item de tabela não encontrado.' },
        { status: 404 }
      );
    } else {
      data = res.data as Record<string, unknown>;
    }

    await recordFinancialAuditEvent(supabase, {
      organizationId: context.organization.id,
      userId: session.user.id,
      userName: actorName,
      userEmail: session.user.email,
      actionExecuted: 'MANAGE_PRICE_TABLE',
      newValue: updates,
      sourceIp,
    });

    return NextResponse.json({ priceItem: data, methodPricesMigrationPending });
  }

  return NextResponse.json({ error: 'Operação inválida.' }, { status: 400 });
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
    return NextResponse.json({ error: 'Autenticação necessária.' }, { status: 401 });
  }

  const kind = req.nextUrl.searchParams.get('kind');
  const id = req.nextUrl.searchParams.get('id') ?? '';
  if (!UUID_REGEX.test(id)) {
    return NextResponse.json({ error: 'Identificador inválido.' }, { status: 400 });
  }

  const supabase = createSupabaseServerClient(session.accessToken);
  const { context } = await resolveAgendaAccessContext(
    supabase,
    session.user.id,
    session.user.email,
    session.activeOrganizationId
  );

  if (!context) {
    return NextResponse.json({ error: 'Organização não encontrada.' }, { status: 404 });
  }

  const isOwner = context.organization.owner_user_id === session.user.id;
  let hasActiveProf = false;
  if (kind === 'price_item' && !canUserManageFinanceCatalog(context.role, isOwner)) {
    const { data: profRows } = await supabase
      .from('professionals')
      .select('id')
      .eq('organization_id', context.organization.id)
      .eq('user_id', session.user.id)
      .limit(1);
    hasActiveProf = Array.isArray(profRows) && profRows.length > 0;
  }

  const allowed =
    kind === 'price_item'
      ? canUserManagePriceTable(context.role, isOwner, hasActiveProf)
      : canUserManageFinanceCatalog(context.role, isOwner);

  if (!allowed) {
    return NextResponse.json({ error: 'Permissão negada.' }, { status: 403 });
  }

  const table =
    kind === 'insurance'
      ? 'financial_insurances'
      : kind === 'price_item'
        ? 'financial_price_items'
        : null;

  if (!table) {
    return NextResponse.json({ error: 'Tipo inválido.' }, { status: 400 });
  }

  // Soft-deactivate instead of hard delete to preserve historical charge references
  const { error } = await supabase
    .from(table)
    .update({ is_active: false, updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('organization_id', context.organization.id);

  if (error) {
    return NextResponse.json(
      { error: 'Não foi possível arquivar o item.' },
      { status: 502 }
    );
  }

  return NextResponse.json({ ok: true });
}
