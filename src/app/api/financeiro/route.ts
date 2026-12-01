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
import {
  cleanOptionalText,
  extractSourceIp,
} from '@/lib/evaluations/server';
import {
  ALL_PAYMENT_METHODS,
  canUserManageFinance,
  canUserManageFinanceCatalog,
  canUserManagePriceTable,
  isValidBillingOrigin,
  parseNonNegativeCents,
  recordFinancialAuditEvent,
  sanitizeMethodPricesCents,
  triggerInvoiceTodoAutomation,
} from '@/lib/financeiro/server';
import { getPlanBySlug, isValidPlanSlug } from '@/lib/plans';
import { isSupabaseConfigured } from '@/lib/supabase/config';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import type {
  FinancialAuditEventRecord,
  FinancialChargeRecord,
  FinancialInsurance,
  FinancialPaymentRecord,
  FinancialPaymentSettings,
  FinancialPeriodFilter,
  FinancialPriceItem,
  PatientPackageRecord,
  PaymentMethod,
} from '@/types/financeiro';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

async function resolveOrgPlanLimits(
  supabase: ReturnType<typeof createSupabaseServerClient>,
  userId: string,
  fallbackSlug: string | null | undefined
) {
  let planSlug = isValidPlanSlug(fallbackSlug) ? fallbackSlug : 'free';
  const { data: subRow } = await supabase
    .from('subscriptions')
    .select('plan_slug')
    .eq('user_id', userId)
    .maybeSingle();

  if (subRow && isValidPlanSlug(subRow.plan_slug)) {
    planSlug = subRow.plan_slug;
  }

  const planDef = getPlanBySlug(planSlug);
  return {
    planSlug: planDef.slug,
    planName: planDef.name,
    maxProfessionals: planDef.max_professionals,
    maxPatients: planDef.max_patients,
  };
}

function getTodayYmdInTimezone(tz: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
    const m = parts.find((p) => p.type === 'month')?.value ?? '01';
    const d = parts.find((p) => p.type === 'day')?.value ?? '01';
    return `${y}-${m}-${d}`;
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function isDateInPeriod(
  ymd: string,
  todayYmd: string,
  period: FinancialPeriodFilter
): boolean {
  if (period === 'all') return true;
  if (!DATE_REGEX.test(ymd)) return false;
  if (period === 'day') return ymd === todayYmd;
  if (period === 'month') return ymd.slice(0, 7) === todayYmd.slice(0, 7);

  // 'week': last 7 days ending today (inclusive)
  const targetMs = Date.parse(`${ymd}T12:00:00Z`);
  const todayMs = Date.parse(`${todayYmd}T12:00:00Z`);
  const diffDays = (todayMs - targetMs) / (1000 * 60 * 60 * 24);
  return diffDays >= -1 && diffDays <= 6;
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

  const rawPeriod = req.nextUrl.searchParams.get('period');
  const period: FinancialPeriodFilter =
    rawPeriod === 'day' ||
    rawPeriod === 'week' ||
    rawPeriod === 'month' ||
    rawPeriod === 'all'
      ? rawPeriod
      : 'month';

  const supabase = createSupabaseServerClient(session.accessToken);
  const planLimits = await resolveOrgPlanLimits(
    supabase,
    session.user.id,
    session.user.plan_slug
  );

  try {
    const { context, migrationPending: contextMigrationPending } =
      await resolveAgendaAccessContext(
        supabase,
        session.user.id,
        session.user.email,
        session.activeOrganizationId
      );

    if (contextMigrationPending) {
      return NextResponse.json(
        {
          error: 'As tabelas da clínica ainda não foram criadas no Supabase.',
          code: 'TABLE_NOT_FOUND',
          planLimits,
        },
        { status: 404 }
      );
    }

    if (!context) {
      return NextResponse.json({
        organization: null,
        organizations: [],
        role: 'admin',
        isAdmin: true,
        canManageFinance: true,
        canManageCatalog: true,
        canManagePrices: true,
        currentUserId: session.user.id,
        currentUserName: session.user.name || session.user.email || 'Usuário',
        summary: {
          period,
          receivedInPeriodCents: 0,
          openBalanceTotalCents: 0,
          forecastParticularCents: 0,
          forecastInsuranceCents: 0,
          pendingRealizedCount: 0,
          emitInvoicePendingCount: 0,
        },
        charges: [],
        packages: [],
        insurances: [],
        priceItems: [],
        paymentSettings: {
          organization_id: '',
          accepted_methods: [...ALL_PAYMENT_METHODS],
          default_emit_invoice: false,
          updated_at: new Date().toISOString(),
        },
        auditEvents: [],
        patients: [],
        professionals: [],
        services: [],
        availableAppointments: [],
        migrationPending: false,
        needsBootstrap: true,
        planLimits,
      });
    }

    const isOwner = context.organization.owner_user_id === session.user.id;
    const [profsRes, patientsRes, unitsRes, specialtiesRes, servicesRes, apptsRes] =
      await Promise.all([
        supabase
          .from('professionals')
          .select('id, user_id, name')
          .eq('organization_id', context.organization.id)
          .order('name', { ascending: true }),
        supabase
          .from('patients')
          .select('id, name, cpf')
          .eq('organization_id', context.organization.id)
          .order('name', { ascending: true }),
        supabase
          .from('units')
          .select('id, name')
          .eq('organization_id', context.organization.id),
        supabase
          .from('specialties')
          .select('id, name')
          .eq('organization_id', context.organization.id),
        supabase
          .from('services')
          .select(
            'id, name, specialty_id, unit_id, professional_id, billing_origin, package_sessions_count, duration_minutes, is_active'
          )
          .eq('organization_id', context.organization.id)
          .order('name', { ascending: true }),
        supabase
          .from('appointments')
          .select(
            'id, patient_id, professional_id, unit_id, service_id, starts_at, ends_at, status'
          )
          .eq('organization_id', context.organization.id)
          .in('status', ['completed', 'confirmed', 'in_service', 'awaiting_service', 'pending'])
          .order('starts_at', { ascending: false })
          .limit(200),
      ]);

    const professionals = (profsRes.data ?? []) as {
      id: string;
      user_id: string | null;
      name: string;
    }[];
    const hasActiveProf = professionals.some((p) => p.user_id === session.user.id);
    const canManage = canUserManageFinance(context.role, isOwner, hasActiveProf);
    const canManageCatalog = canUserManageFinanceCatalog(context.role, isOwner);
    const canManagePrices = canUserManagePriceTable(
      context.role,
      isOwner,
      hasActiveProf
    );

    if (!canManage) {
      return NextResponse.json(
        {
          error: 'Você não possui permissão para acessar o módulo financeiro.',
          code: 'FORBIDDEN',
        },
        { status: 403 }
      );
    }

    const patients = (patientsRes.data ?? []) as {
      id: string;
      name: string;
      cpf: string | null;
    }[];
    const units = (unitsRes.data ?? []) as { id: string; name: string }[];
    const specialties = (specialtiesRes.data ?? []) as {
      id: string;
      name: string;
    }[];

    let rawServices = (servicesRes.data ?? []) as Array<{
      id: string;
      name: string;
      specialty_id?: string | null;
      unit_id?: string | null;
      professional_id?: string | null;
      billing_origin?: string | null;
      package_sessions_count?: number | null;
      duration_minutes?: number | null;
      is_active?: boolean;
    }>;

    if (servicesRes.error && servicesRes.error.code === '42703') {
      const legacyServicesRes = await supabase
        .from('services')
        .select('id, name, specialty_id, duration_minutes, is_active')
        .eq('organization_id', context.organization.id)
        .order('name', { ascending: true });
      rawServices = (legacyServicesRes.data ?? []) as typeof rawServices;
    }

    const profById = new Map(professionals.map((p) => [p.id, p]));
    const patientById = new Map(patients.map((p) => [p.id, p]));
    const unitById = new Map(units.map((u) => [u.id, u.name]));
    const specialtyById = new Map(specialties.map((s) => [s.id, s.name]));

    const services = rawServices.map((s) => ({
      id: s.id,
      name: s.name,
      specialty_id: s.specialty_id ?? null,
      specialty_name: s.specialty_id
        ? specialtyById.get(s.specialty_id) ?? null
        : null,
      unit_id: s.unit_id ?? null,
      unit_name: s.unit_id ? unitById.get(s.unit_id) ?? null : null,
      professional_id: s.professional_id ?? null,
      professional_name: s.professional_id
        ? profById.get(s.professional_id)?.name ?? null
        : null,
      duration_minutes:
        typeof s.duration_minutes === 'number' ? s.duration_minutes : 30,
      billing_origin: isValidBillingOrigin(s.billing_origin)
        ? s.billing_origin
        : 'particular_single',
      package_sessions_count:
        typeof s.package_sessions_count === 'number' &&
        s.package_sessions_count >= 1
          ? s.package_sessions_count
          : 1,
      is_active: s.is_active !== false,
    }));

    const appointments = (apptsRes.data ?? []) as {
      id: string;
      patient_id: string;
      professional_id: string;
      unit_id: string | null;
      service_id: string | null;
      starts_at: string;
      ends_at: string;
      status: string;
    }[];

    const [
      insurancesRes,
      priceItemsRes,
      settingsRes,
      packagesRes,
      chargesRes,
      paymentsRes,
      auditRes,
    ] = await Promise.all([
      supabase
        .from('financial_insurances')
        .select('*')
        .eq('organization_id', context.organization.id)
        .order('name', { ascending: true }),
      supabase
        .from('financial_price_items')
        .select('*')
        .eq('organization_id', context.organization.id)
        .order('billing_origin', { ascending: true })
        .order('name', { ascending: true }),
      supabase
        .from('financial_payment_settings')
        .select('*')
        .eq('organization_id', context.organization.id)
        .maybeSingle(),
      supabase
        .from('patient_packages')
        .select('*')
        .eq('organization_id', context.organization.id)
        .order('created_at', { ascending: false }),
      supabase
        .from('financial_charges')
        .select('*')
        .eq('organization_id', context.organization.id)
        .order('service_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(400),
      supabase
        .from('financial_payments')
        .select('*')
        .eq('organization_id', context.organization.id)
        .order('paid_at', { ascending: false })
        .order('created_at_utc', { ascending: false })
        .limit(600),
      supabase
        .from('financial_audit_events')
        .select('*')
        .eq('organization_id', context.organization.id)
        .order('timestamp_utc', { ascending: false })
        .limit(120),
    ]);

    const firstMissingErr = [
      insurancesRes.error,
      priceItemsRes.error,
      settingsRes.error,
      packagesRes.error,
      chargesRes.error,
      paymentsRes.error,
      auditRes.error,
    ].find((e) => e && isMissingAgendaTableError(e));

    if (firstMissingErr) {
      return NextResponse.json({
        organization: context.organization,
        organizations: context.organizations,
        role: context.role,
        isAdmin: context.isAdmin,
        canManageFinance: canManage,
        canManageCatalog,
        canManagePrices,
        currentUserId: session.user.id,
        currentUserName: session.user.name || session.user.email || 'Usuário',
        summary: {
          period,
          receivedInPeriodCents: 0,
          openBalanceTotalCents: 0,
          forecastParticularCents: 0,
          forecastInsuranceCents: 0,
          pendingRealizedCount: 0,
          emitInvoicePendingCount: 0,
        },
        charges: [],
        packages: [],
        insurances: [],
        priceItems: [],
        paymentSettings: {
          organization_id: context.organization.id,
          accepted_methods: [...ALL_PAYMENT_METHODS],
          default_emit_invoice: false,
          updated_at: new Date().toISOString(),
        },
        auditEvents: [],
        patients,
        professionals,
        services,
        availableAppointments: [],
        migrationPending: true,
        needsBootstrap: false,
        planLimits,
      });
    }

    const serviceById = new Map(services.map((s) => [s.id, s.name]));
    const apptById = new Map(appointments.map((a) => [a.id, a]));

    const insurances = (insurancesRes.data ?? []) as FinancialInsurance[];
    const insuranceById = new Map(insurances.map((i) => [i.id, i.name]));

    const priceItems = (
      (priceItemsRes.data ?? []) as Array<
        Omit<FinancialPriceItem, 'insurance_name' | 'service_name'> & {
          method_prices_cents?: unknown;
        }
      >
    ).map((item) => ({
      ...item,
      method_prices_cents: sanitizeMethodPricesCents(item.method_prices_cents),
      insurance_name: item.insurance_id
        ? insuranceById.get(item.insurance_id) ?? null
        : null,
      service_name: item.service_id
        ? serviceById.get(item.service_id) ?? null
        : null,
    }));
    const priceItemById = new Map(priceItems.map((pi) => [pi.id, pi]));

    // Auto-create pending charges for any completed appointments missing an active charge
    let rawCharges = (chargesRes.data ?? []) as Array<
      Record<string, unknown> & {
        id: string;
        appointment_id: string | null;
        status: string;
      }
    >;

    const activeChargeApptIds = new Set(
      rawCharges
        .filter((c) => c.appointment_id && c.status !== 'canceled')
        .map((c) => c.appointment_id as string)
    );

    const missingCompletedAppts = appointments.filter(
      (a) => a.status === 'completed' && !activeChargeApptIds.has(a.id)
    );

    if (missingCompletedAppts.length > 0) {
      const tz = context.organization.timezone || 'America/Sao_Paulo';
      const toInsert = missingCompletedAppts.slice(0, 30).map((appt) => {
        const matchedPrice = appt.service_id
          ? priceItems.find(
              (pi) => pi.service_id === appt.service_id && pi.is_active
            )
          : undefined;
        const serviceName = appt.service_id
          ? serviceById.get(appt.service_id)
          : null;
        const ymd = (() => {
          try {
            return new Intl.DateTimeFormat('en-CA', {
              timeZone: tz,
              year: 'numeric',
              month: '2-digit',
              day: '2-digit',
            }).format(new Date(appt.starts_at));
          } catch {
            return appt.starts_at.slice(0, 10);
          }
        })();

        return {
          organization_id: context.organization.id,
          patient_id: appt.patient_id,
          appointment_id: appt.id,
          professional_id: appt.professional_id,
          unit_id: appt.unit_id,
          price_item_id: matchedPrice?.id ?? null,
          billing_origin: matchedPrice?.billing_origin ?? 'particular_single',
          insurance_id: matchedPrice?.insurance_id ?? null,
          insurance_name_snapshot: matchedPrice?.insurance_name ?? null,
          description: serviceName || 'Sessão realizada na agenda',
          service_date: ymd,
          due_date: ymd,
          nominal_amount_cents: matchedPrice?.nominal_amount_cents ?? 0,
          copay_amount_cents: matchedPrice?.copay_amount_cents ?? 0,
          status: 'pending',
          created_by_user_id: session.user.id,
        };
      });

      const { data: insertedCharges } = await supabase
        .from('financial_charges')
        .insert(toInsert)
        .select('*');

      if (Array.isArray(insertedCharges) && insertedCharges.length > 0) {
        rawCharges = [
          ...(insertedCharges as typeof rawCharges),
          ...rawCharges,
        ];
      }
    }

    const packages = (
      (packagesRes.data ?? []) as PatientPackageRecord[]
    ).map((pkg) => ({
      ...pkg,
      patient_name: patientById.get(pkg.patient_id)?.name ?? 'Paciente',
    }));
    const packageById = new Map(packages.map((p) => [p.id, p]));

    const payments = (paymentsRes.data ?? []) as FinancialPaymentRecord[];
    const paymentsByCharge = new Map<string, FinancialPaymentRecord[]>();
    for (const pay of payments) {
      const list = paymentsByCharge.get(pay.charge_id) ?? [];
      list.push(pay);
      paymentsByCharge.set(pay.charge_id, list);
    }

    const charges: FinancialChargeRecord[] = rawCharges.map((raw) => {
      const c = raw as unknown as FinancialChargeRecord;
      const pat = patientById.get(c.patient_id);
      const prof = c.professional_id
        ? profById.get(c.professional_id)
        : undefined;
      const appt = c.appointment_id ? apptById.get(c.appointment_id) : undefined;
      const pkg = c.patient_package_id
        ? packageById.get(c.patient_package_id)
        : undefined;
      const expected = Math.max(
        (c.nominal_amount_cents ?? 0) - (c.discount_amount_cents ?? 0),
        0
      );
      const paid = c.paid_amount_cents ?? 0;
      const openBalance =
        c.status === 'canceled' ? 0 : Math.max(expected - paid, 0);

      const matchedPrice = c.price_item_id
        ? priceItemById.get(c.price_item_id)
        : undefined;
      return {
        ...c,
        service_id: matchedPrice?.service_id ?? appt?.service_id ?? null,
        expected_amount_cents: expected,
        open_balance_cents: openBalance,
        patient_name: pat?.name ?? 'Paciente',
        patient_cpf: pat?.cpf ?? null,
        appointment_starts_at: appt?.starts_at ?? null,
        appointment_status: appt?.status ?? null,
        package_title: pkg?.title ?? null,
        professional_name: prof?.name ?? null,
        professional_user_id: prof?.user_id ?? null,
        unit_name: c.unit_id ? unitById.get(c.unit_id) ?? null : null,
        payments: paymentsByCharge.get(c.id) ?? [],
      };
    });

    const todayYmd = getTodayYmdInTimezone(
      context.organization.timezone || 'America/Sao_Paulo'
    );

    const receivedInPeriodCents = payments
      .filter(
        (p) =>
          p.status === 'confirmed' &&
          isDateInPeriod(p.paid_at, todayYmd, period)
      )
      .reduce((acc, p) => acc + p.amount_cents, 0);

    const activeCharges = charges.filter((c) => c.status !== 'canceled');
    const openBalanceTotalCents = activeCharges.reduce(
      (acc, c) => acc + c.open_balance_cents,
      0
    );
    const forecastParticularCents = activeCharges
      .filter((c) => c.billing_origin !== 'insurance')
      .reduce((acc, c) => acc + c.expected_amount_cents, 0);
    const forecastInsuranceCents = activeCharges
      .filter((c) => c.billing_origin === 'insurance')
      .reduce((acc, c) => acc + c.expected_amount_cents, 0);

    const pendingRealizedCount = charges.filter(
      (c) =>
        c.appointment_status === 'completed' &&
        (c.status === 'pending' || c.status === 'partial')
    ).length;

    const emitInvoicePendingCount = activeCharges.filter(
      (c) => c.emit_invoice && !c.invoice_issued
    ).length;

    const paymentSettings: FinancialPaymentSettings = settingsRes.data
      ? {
          organization_id: context.organization.id,
          accepted_methods: Array.isArray(
            (settingsRes.data as { accepted_methods?: PaymentMethod[] })
              .accepted_methods
          )
            ? ((settingsRes.data as { accepted_methods: PaymentMethod[] })
                .accepted_methods.filter((m) =>
                ALL_PAYMENT_METHODS.includes(m)
              ) as PaymentMethod[])
            : [...ALL_PAYMENT_METHODS],
          default_emit_invoice: Boolean(
            (settingsRes.data as { default_emit_invoice?: boolean })
              .default_emit_invoice
          ),
          updated_at: String(
            (settingsRes.data as { updated_at?: string }).updated_at ??
              new Date().toISOString()
          ),
        }
      : {
          organization_id: context.organization.id,
          accepted_methods: [...ALL_PAYMENT_METHODS],
          default_emit_invoice: false,
          updated_at: new Date().toISOString(),
        };

    if (paymentSettings.accepted_methods.length === 0) {
      paymentSettings.accepted_methods = [...ALL_PAYMENT_METHODS];
    }

    const auditEvents = (
      (auditRes.data ?? []) as FinancialAuditEventRecord[]
    ).map((ev) => ({
      ...ev,
      patient_name: ev.patient_id
        ? patientById.get(ev.patient_id)?.name ?? null
        : null,
    }));

    const chargedAppts = new Set(
      activeCharges
        .filter((c) => c.appointment_id)
        .map((c) => c.appointment_id as string)
    );

    const availableAppointments = appointments
      .filter((a) => !chargedAppts.has(a.id))
      .map((a) => ({
        id: a.id,
        patient_id: a.patient_id,
        patient_name: patientById.get(a.patient_id)?.name ?? 'Paciente',
        professional_id: a.professional_id,
        professional_name:
          profById.get(a.professional_id)?.name ?? 'Profissional',
        service_id: a.service_id ?? null,
        starts_at: a.starts_at,
        status: a.status,
      }));

    const currentUserProf = professionals.find(
      (p) => p.user_id === session.user.id
    );

    const response = NextResponse.json({
      organization: context.organization,
      organizations: context.organizations,
      role: context.role,
      isAdmin: context.isAdmin,
      canManageFinance: canManage,
      canManageCatalog,
      canManagePrices,
      currentUserId: session.user.id,
      currentUserName:
        currentUserProf?.name ||
        session.user.name ||
        session.user.email ||
        'Usuário',
      summary: {
        period,
        receivedInPeriodCents,
        openBalanceTotalCents,
        forecastParticularCents,
        forecastInsuranceCents,
        pendingRealizedCount,
        emitInvoicePendingCount,
      },
      charges,
      packages,
      insurances,
      priceItems,
      paymentSettings,
      auditEvents,
      patients,
      professionals,
      services,
      availableAppointments,
      migrationPending: false,
      needsBootstrap: false,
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
    const msg =
      err instanceof Error ? err.message : 'Erro ao carregar módulo financeiro.';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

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

  const isOwner = context.organization.owner_user_id === session.user.id;
  const { data: profs } = await supabase
    .from('professionals')
    .select('id, user_id, name')
    .eq('organization_id', context.organization.id);
  const professionals = (profs ?? []) as {
    id: string;
    user_id: string | null;
    name: string;
  }[];
  const hasActiveProf = professionals.some((p) => p.user_id === session.user.id);

  if (!canUserManageFinance(context.role, isOwner, hasActiveProf)) {
    return NextResponse.json(
      { error: 'Permissão negada para lançamentos financeiros.' },
      { status: 403 }
    );
  }

  const patientId =
    typeof body.patientId === 'string' ? body.patientId.trim() : '';
  if (!UUID_REGEX.test(patientId)) {
    return NextResponse.json(
      { error: 'Selecione um paciente válido.' },
      { status: 400 }
    );
  }

  const { data: patientRow } = await supabase
    .from('patients')
    .select('id, name')
    .eq('organization_id', context.organization.id)
    .eq('id', patientId)
    .maybeSingle();

  if (!patientRow) {
    return NextResponse.json(
      { error: 'Paciente não encontrado nesta organização.' },
      { status: 404 }
    );
  }

  const billingOrigin = isValidBillingOrigin(body.billingOrigin)
    ? body.billingOrigin
    : 'particular_single';
  const description = cleanOptionalText(body.description, 200);
  if (!description || description.length < 2) {
    return NextResponse.json(
      { error: 'Informe a descrição da cobrança ou pacote.' },
      { status: 400 }
    );
  }

  const nominalCents = parseNonNegativeCents(body.nominalAmountCents);
  const copayCents = parseNonNegativeCents(body.copayAmountCents ?? 0) ?? 0;
  const discountCents =
    parseNonNegativeCents(body.discountAmountCents ?? 0) ?? 0;
  const discountReason = cleanOptionalText(body.discountReason, 400);

  if (nominalCents === null) {
    return NextResponse.json(
      { error: 'Informe um valor previsto válido.' },
      { status: 400 }
    );
  }

  if (discountCents > 0 && (!discountReason || discountReason.length < 3)) {
    return NextResponse.json(
      { error: 'Descontos exigem justificativa textual.' },
      { status: 400 }
    );
  }

  if (discountCents > nominalCents) {
    return NextResponse.json(
      { error: 'O desconto não pode exceder o valor previsto.' },
      { status: 400 }
    );
  }

  const appointmentId =
    typeof body.appointmentId === 'string' && UUID_REGEX.test(body.appointmentId)
      ? body.appointmentId
      : null;
  let professionalId =
    typeof body.professionalId === 'string' && UUID_REGEX.test(body.professionalId)
      ? body.professionalId
      : null;
  let unitId: string | null = null;

  if (appointmentId) {
    const { data: apptRow } = await supabase
      .from('appointments')
      .select('id, patient_id, professional_id, unit_id')
      .eq('organization_id', context.organization.id)
      .eq('id', appointmentId)
      .maybeSingle();

    if (!apptRow || apptRow.patient_id !== patientId) {
      return NextResponse.json(
        { error: 'Atendimento vinculado inválido para este paciente.' },
        { status: 400 }
      );
    }

    professionalId = professionalId ?? (apptRow.professional_id as string | null);
    unitId = (apptRow.unit_id as string | null) ?? null;

    const { data: existingApptCharge } = await supabase
      .from('financial_charges')
      .select('id')
      .eq('organization_id', context.organization.id)
      .eq('appointment_id', appointmentId)
      .neq('status', 'canceled')
      .maybeSingle();

    if (existingApptCharge) {
      return NextResponse.json(
        { error: 'Este atendimento já possui uma cobrança ativa vinculada.' },
        { status: 409 }
      );
    }
  }

  const insuranceId =
    billingOrigin === 'insurance' &&
    typeof body.insuranceId === 'string' &&
    UUID_REGEX.test(body.insuranceId)
      ? body.insuranceId
      : null;

  let insuranceNameSnapshot: string | null = cleanOptionalText(
    body.insuranceName,
    120
  );
  if (insuranceId) {
    const { data: insRow } = await supabase
      .from('financial_insurances')
      .select('id, name')
      .eq('organization_id', context.organization.id)
      .eq('id', insuranceId)
      .maybeSingle();
    if (insRow) {
      insuranceNameSnapshot = insRow.name as string;
    }
  }

  const insuranceGuideCode =
    billingOrigin === 'insurance'
      ? cleanOptionalText(body.insuranceGuideCode, 80)
      : null;

  const priceItemId =
    typeof body.priceItemId === 'string' && UUID_REGEX.test(body.priceItemId)
      ? body.priceItemId
      : null;

  const serviceDate =
    typeof body.serviceDate === 'string' && DATE_REGEX.test(body.serviceDate)
      ? body.serviceDate
      : getTodayYmdInTimezone(
          context.organization.timezone || 'America/Sao_Paulo'
        );

  const dueDate =
    typeof body.dueDate === 'string' && DATE_REGEX.test(body.dueDate)
      ? body.dueDate
      : serviceDate;

  const emitInvoice = Boolean(body.emitInvoice);

  // Optional: create Patient Package when origin is particular_package or createPackage is true
  let patientPackageId =
    typeof body.patientPackageId === 'string' &&
    UUID_REGEX.test(body.patientPackageId)
      ? body.patientPackageId
      : null;

  const packageSessionsCount =
    typeof body.packageSessionsCount === 'number' &&
    Number.isInteger(body.packageSessionsCount) &&
    body.packageSessionsCount >= 1 &&
    body.packageSessionsCount <= 200
      ? body.packageSessionsCount
      : 10;

  if (billingOrigin === 'particular_package' && !patientPackageId) {
    const { data: pkgRow, error: pkgErr } = await supabase
      .from('patient_packages')
      .insert({
        organization_id: context.organization.id,
        patient_id: patientId,
        price_item_id: priceItemId,
        title: description,
        total_sessions: packageSessionsCount,
        used_sessions: 0,
        total_amount_cents: Math.max(nominalCents - discountCents, 0),
        status: 'active',
        created_by_user_id: session.user.id,
      })
      .select('*')
      .single();

    if (pkgErr || !pkgRow) {
      return NextResponse.json(
        { error: 'Não foi possível criar o pacote de sessões.' },
        { status: 502 }
      );
    }

    patientPackageId = pkgRow.id as string;

    await recordFinancialAuditEvent(supabase, {
      organizationId: context.organization.id,
      patientId,
      userId: session.user.id,
      userName: session.user.name || session.user.email || 'Usuário',
      userEmail: session.user.email,
      actionExecuted: 'CREATE_PACKAGE',
      newValue: {
        packageId: patientPackageId,
        title: description,
        totalSessions: packageSessionsCount,
        totalAmountCents: Math.max(nominalCents - discountCents, 0),
      },
      sourceIp: extractSourceIp(req),
    });
  }

  const { data: chargeRow, error: chargeErr } = await supabase
    .from('financial_charges')
    .insert({
      organization_id: context.organization.id,
      patient_id: patientId,
      appointment_id: appointmentId,
      patient_package_id: patientPackageId,
      professional_id: professionalId,
      unit_id: unitId,
      price_item_id: priceItemId,
      billing_origin: billingOrigin,
      insurance_id: insuranceId,
      insurance_name_snapshot: insuranceNameSnapshot,
      insurance_guide_code: insuranceGuideCode,
      description,
      service_date: serviceDate,
      due_date: dueDate,
      nominal_amount_cents: nominalCents,
      copay_amount_cents: copayCents,
      discount_amount_cents: discountCents,
      discount_reason: discountReason,
      status: 'pending',
      emit_invoice: emitInvoice,
      created_by_user_id: session.user.id,
    })
    .select('*')
    .single();

  if (chargeErr || !chargeRow) {
    return NextResponse.json(
      { error: 'Não foi possível lançar a cobrança financeira.' },
      { status: 502 }
    );
  }

  const sourceIp = extractSourceIp(req);
  const actorName =
    professionals.find((p) => p.user_id === session.user.id)?.name ||
    session.user.name ||
    session.user.email ||
    'Usuário';

  await recordFinancialAuditEvent(supabase, {
    organizationId: context.organization.id,
    chargeId: chargeRow.id as string,
    patientId,
    userId: session.user.id,
    userName: actorName,
    userEmail: session.user.email,
    actionExecuted: 'CREATE_CHARGE',
    newValue: {
      billingOrigin,
      nominalAmountCents: nominalCents,
      discountAmountCents: discountCents,
      expectedAmountCents: Math.max(nominalCents - discountCents, 0),
      emitInvoice,
    },
    justification: discountReason,
    sourceIp,
  });

  let invoiceTodoId: number | null = null;
  if (emitInvoice) {
    const profUserId = professionalId
      ? professionals.find((p) => p.id === professionalId)?.user_id ?? null
      : null;

    invoiceTodoId = await triggerInvoiceTodoAutomation(supabase, {
      organizationId: context.organization.id,
      chargeId: chargeRow.id as string,
      professionalUserId: profUserId,
      fallbackUserId: session.user.id,
      patientName: patientRow.name as string,
      amountCents: Math.max(nominalCents - discountCents, 0),
      serviceDate,
    });

    await recordFinancialAuditEvent(supabase, {
      organizationId: context.organization.id,
      chargeId: chargeRow.id as string,
      patientId,
      userId: session.user.id,
      userName: actorName,
      userEmail: session.user.email,
      actionExecuted: 'FLAG_EMIT_INVOICE',
      newValue: { emitInvoice: true, invoiceTodoId },
      sourceIp,
    });
  }

  const response = NextResponse.json(
    { charge: chargeRow, invoiceTodoId },
    { status: 201 }
  );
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
