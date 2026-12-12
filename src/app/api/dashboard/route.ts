import { NextRequest, NextResponse } from 'next/server';

import {
  isMissingAgendaTableError,
  resolveAgendaAccessContext,
} from '@/lib/agenda/permissions';
import {
  getAuthenticatedSession,
  setSessionCookies,
} from '@/lib/auth/session';
import {
  DEFAULT_DASHBOARD_CONFIG,
  resolveRoleDashboardVisibility,
  sanitizeDashboardConfig,
} from '@/lib/dashboard/config';
import { isValidBillingOrigin } from '@/lib/financeiro/server';
import { isSupabaseConfigured } from '@/lib/supabase/config';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import type { AppointmentStatus } from '@/types/agenda';
import type {
  DashboardAppointmentSummaryItem,
  DashboardPendingChargeItem,
  DashboardPendingEvolutionItem,
  DashboardPeriodFilter,
  DashboardProfessionalBreakdownRow,
  DashboardTodayDigest,
} from '@/types/dashboard';

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isMissingColumnError(
  err: { code?: string | null; message?: string | null } | null | undefined
): boolean {
  return err?.code === '42703' || err?.code === 'PGRST204';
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

function getYmdInTimezone(iso: string, tz: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date(iso));
    const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
    const m = parts.find((p) => p.type === 'month')?.value ?? '01';
    const d = parts.find((p) => p.type === 'day')?.value ?? '01';
    return `${y}-${m}-${d}`;
  } catch {
    return iso.slice(0, 10);
  }
}

function addDaysYmd(ymd: string, delta: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
}

function isYmdInRange(
  ymd: string,
  todayYmd: string,
  period: DashboardPeriodFilter,
  dateFrom: string,
  dateTo: string
): boolean {
  if (period === 'all') return true;
  if (!DATE_REGEX.test(ymd)) return false;
  if (period === 'day') return ymd === todayYmd;
  if (period === 'month') return ymd.slice(0, 7) === todayYmd.slice(0, 7);
  if (period === 'week') {
    const start = addDaysYmd(todayYmd, -6);
    return ymd >= start && ymd <= todayYmd;
  }
  if (period === 'custom') {
    if (dateFrom && ymd < dateFrom) return false;
    if (dateTo && ymd > dateTo) return false;
    return true;
  }
  return true;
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
  const period: DashboardPeriodFilter =
    rawPeriod === 'day' ||
    rawPeriod === 'week' ||
    rawPeriod === 'month' ||
    rawPeriod === 'all' ||
    rawPeriod === 'custom'
      ? rawPeriod
      : 'month';

  const rawFrom = req.nextUrl.searchParams.get('dateFrom') ?? '';
  const rawTo = req.nextUrl.searchParams.get('dateTo') ?? '';
  const dateFrom = DATE_REGEX.test(rawFrom) ? rawFrom : '';
  const dateTo = DATE_REGEX.test(rawTo) ? rawTo : '';

  const rawUnitId = req.nextUrl.searchParams.get('unitId') ?? '';
  const rawProfId = req.nextUrl.searchParams.get('professionalId') ?? '';
  const rawSpecId = req.nextUrl.searchParams.get('specialtyId') ?? '';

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

    if (!context) {
      const visibility = resolveRoleDashboardVisibility(
        'admin',
        true,
        DEFAULT_DASHBOARD_CONFIG
      );
      return NextResponse.json({
        organization: null,
        organizations: [],
        role: 'admin',
        isAdmin: true,
        isOwner: true,
        currentUserId: session.user.id,
        currentProfessionalId: null,
        currentProfessionalName: null,
        needsBootstrap: true,
        dashboardConfig: DEFAULT_DASHBOARD_CONFIG,
        visibility,
        configMigrationPending: false,
        todosMigrationPending: false,
        evolutionsMigrationPending: false,
        financialMigrationPending: false,
        filters: {
          period,
          dateFrom,
          dateTo,
          unitId: '',
          professionalId: '',
          specialtyId: '',
        },
        units: [],
        specialties: [],
        professionals: [],
        overviewMetrics: {
          totalAppointments: 0,
          completedAppointments: 0,
          scheduledUpcomingAppointments: 0,
          canceledAppointments: 0,
          noShowAppointments: 0,
          attendanceRatePct: 0,
          pendingEvolutionsCount: 0,
          expectedRevenueCents: 0,
          receivedRevenueCents: 0,
          openBalanceCents: 0,
          particularReceivedCents: 0,
          insuranceReceivedCents: 0,
          pendingChargesCount: 0,
        },
        professionalBreakdown: [],
        recentAppointments: [],
        pendingEvolutions: [],
        pendingCharges: [],
        todayDigest: {
          dateYmd: new Date().toISOString().slice(0, 10),
          appointments: [],
          tasks: [],
        },
      });
    }

    const orgId = context.organization.id;
    const isOwner = context.organization.owner_user_id === session.user.id;
    const tz = context.organization.timezone || 'America/Sao_Paulo';
    const todayYmd = getTodayYmdInTimezone(tz);

    // 1. Load modular dashboard config (safe fallback if Section 13 not yet run)
    let configMigrationPending = false;
    let dashboardConfig = DEFAULT_DASHBOARD_CONFIG;

    const orgCfgRes = await supabase
      .from('organizations')
      .select('dashboard_config')
      .eq('id', orgId)
      .maybeSingle();

    if (orgCfgRes.error && isMissingColumnError(orgCfgRes.error)) {
      configMigrationPending = true;
    } else if (orgCfgRes.data?.dashboard_config) {
      dashboardConfig = sanitizeDashboardConfig(orgCfgRes.data.dashboard_config);
    }

    const visibility = resolveRoleDashboardVisibility(
      context.role,
      isOwner,
      dashboardConfig
    );

    // 2. Load core directories
    const [unitsRes, specsRes, profsRes, patientsRes, servicesRes] =
      await Promise.all([
        supabase
          .from('units')
          .select('id, name')
          .eq('organization_id', orgId)
          .order('name', { ascending: true }),
        supabase
          .from('specialties')
          .select('id, name, color')
          .eq('organization_id', orgId)
          .order('name', { ascending: true }),
        supabase
          .from('professionals')
          .select('id, user_id, name, color, logo_url, is_active')
          .eq('organization_id', orgId)
          .order('name', { ascending: true }),
        supabase
          .from('patients')
          .select('id, name')
          .eq('organization_id', orgId),
        supabase
          .from('services')
          .select('id, name')
          .eq('organization_id', orgId),
      ]);

    let professionals = (profsRes.data ?? []) as Array<{
      id: string;
      user_id: string | null;
      name: string;
      color: string;
      logo_url?: string | null;
      is_active: boolean;
    }>;

    if (profsRes.error && isMissingColumnError(profsRes.error)) {
      const fallbackProfs = await supabase
        .from('professionals')
        .select('id, user_id, name, color, is_active')
        .eq('organization_id', orgId)
        .order('name', { ascending: true });
      professionals = (fallbackProfs.data ?? []).map((p) => ({
        ...p,
        logo_url: null,
      }));
    }

    const ownProf = professionals.find((p) => p.user_id === session.user.id) ?? null;

    // Server-side scoping: non-admin 'professional' is ALWAYS locked to their own professional profile
    const isLockedToOwnProfile =
      context.role === 'professional' && !isOwner;

    const effectiveUnitId =
      context.role === 'unit_manager' && !isOwner && context.unitId
        ? context.unitId
        : UUID_REGEX.test(rawUnitId)
          ? rawUnitId
          : '';

    const effectiveProfId = isLockedToOwnProfile
      ? ownProf?.id ?? '__unlinked__'
      : UUID_REGEX.test(rawProfId)
        ? rawProfId
        : '';

    const effectiveSpecId = UUID_REGEX.test(rawSpecId) ? rawSpecId : '';

    const units = (unitsRes.data ?? []) as Array<{ id: string; name: string }>;
    const specialties = (specsRes.data ?? []) as Array<{
      id: string;
      name: string;
      color: string;
    }>;
    const patients = (patientsRes.data ?? []) as Array<{
      id: string;
      name: string;
    }>;
    const services = (servicesRes.data ?? []) as Array<{
      id: string;
      name: string;
    }>;

    const unitMap = new Map(units.map((u) => [u.id, u.name]));
    const profMap = new Map(professionals.map((p) => [p.id, p]));
    const patientMap = new Map(patients.map((p) => [p.id, p.name]));
    const serviceMap = new Map(services.map((s) => [s.id, s.name]));

    // 3. Load appointments (filtered safely)
    let apptsQuery = supabase
      .from('appointments')
      .select(
        'id, unit_id, professional_id, patient_id, service_id, specialty_id, starts_at, ends_at, status'
      )
      .eq('organization_id', orgId)
      .order('starts_at', { ascending: false })
      .limit(1000);

    if (effectiveUnitId) apptsQuery = apptsQuery.eq('unit_id', effectiveUnitId);
    if (effectiveProfId && effectiveProfId !== '__unlinked__') {
      apptsQuery = apptsQuery.eq('professional_id', effectiveProfId);
    }
    if (effectiveSpecId) apptsQuery = apptsQuery.eq('specialty_id', effectiveSpecId);

    const apptsRes = await apptsQuery;
    const allMatchingAppts = (
      effectiveProfId === '__unlinked__' ? [] : apptsRes.data ?? []
    ) as Array<{
      id: string;
      unit_id: string | null;
      professional_id: string;
      patient_id: string;
      service_id: string | null;
      specialty_id: string | null;
      starts_at: string;
      ends_at: string;
      status: AppointmentStatus;
    }>;

    const periodAppts = allMatchingAppts.filter((a) =>
      isYmdInRange(
        getYmdInTimezone(a.starts_at, tz),
        todayYmd,
        period,
        dateFrom,
        dateTo
      )
    );

    const todayAppts = allMatchingAppts.filter(
      (a) =>
        getYmdInTimezone(a.starts_at, tz) === todayYmd &&
        a.status !== 'canceled'
    );

    // Appointment metrics (omitted if visibility.show_appointments_metrics === false)
    let totalAppointments = 0;
    let completedAppointments = 0;
    let scheduledUpcomingAppointments = 0;
    let canceledAppointments = 0;
    let noShowAppointments = 0;
    let attendanceRatePct = 0;

    if (visibility.show_appointments_metrics) {
      totalAppointments = periodAppts.length;
      for (const a of periodAppts) {
        if (a.status === 'completed') completedAppointments += 1;
        else if (a.status === 'canceled') canceledAppointments += 1;
        else if (a.status === 'no_show') noShowAppointments += 1;
        else scheduledUpcomingAppointments += 1;
      }
      const denominator = completedAppointments + noShowAppointments;
      attendanceRatePct =
        denominator > 0
          ? Math.round((completedAppointments / denominator) * 100)
          : 0;
    }

    const recentAppointments: DashboardAppointmentSummaryItem[] =
      visibility.show_appointments_metrics
        ? periodAppts.slice(0, 25).map((a) => ({
            id: a.id,
            patientId: a.patient_id,
            patientName: patientMap.get(a.patient_id) ?? 'Paciente',
            professionalId: a.professional_id,
            professionalName:
              profMap.get(a.professional_id)?.name ?? 'Profissional',
            unitName: a.unit_id ? unitMap.get(a.unit_id) ?? null : null,
            serviceName: a.service_id
              ? serviceMap.get(a.service_id) ?? 'Atendimento'
              : 'Atendimento padrão',
            startsAt: a.starts_at,
            endsAt: a.ends_at,
            status: a.status,
          }))
        : [];

    // 4. Evolution pendencies (STRICTLY ONLY when visibility.show_clinical_pendencies === true)
    let evolutionsMigrationPending = false;
    let pendingEvolutions: DashboardPendingEvolutionItem[] = [];
    const pendingEvolByProf = new Map<string, number>();

    if (visibility.show_clinical_pendencies) {
      let pendQuery = supabase
        .from('evolution_pendencies')
        .select('id, appointment_id, patient_id, professional_id, unit_id, session_starts_at')
        .eq('organization_id', orgId)
        .eq('status', 'pending')
        .order('session_starts_at', { ascending: false })
        .limit(400);

      if (effectiveUnitId) pendQuery = pendQuery.eq('unit_id', effectiveUnitId);
      if (effectiveProfId && effectiveProfId !== '__unlinked__') {
        pendQuery = pendQuery.eq('professional_id', effectiveProfId);
      }

      const pendRes = await pendQuery;
      if (pendRes.error) {
        if (isMissingAgendaTableError(pendRes.error)) {
          evolutionsMigrationPending = true;
        }
      } else {
        const rows = (
          effectiveProfId === '__unlinked__' ? [] : pendRes.data ?? []
        ) as Array<{
          id: string;
          appointment_id: string;
          patient_id: string;
          professional_id: string;
          unit_id: string | null;
          session_starts_at: string;
        }>;

        const filteredPend = rows.filter((p) =>
          isYmdInRange(
            getYmdInTimezone(p.session_starts_at, tz),
            todayYmd,
            period,
            dateFrom,
            dateTo
          )
        );

        for (const p of filteredPend) {
          pendingEvolByProf.set(
            p.professional_id,
            (pendingEvolByProf.get(p.professional_id) ?? 0) + 1
          );
        }

        pendingEvolutions = filteredPend.slice(0, 30).map((p) => ({
          id: p.id,
          appointmentId: p.appointment_id,
          patientId: p.patient_id,
          patientName: patientMap.get(p.patient_id) ?? 'Paciente',
          professionalId: p.professional_id,
          professionalName:
            profMap.get(p.professional_id)?.name ?? 'Profissional',
          sessionStartsAt: p.session_starts_at,
        }));
      }
    }

    // 5. Financial revenue & pendencies (STRICTLY ONLY when visibility.show_financial_summary === true)
    let financialMigrationPending = false;
    let expectedRevenueCents = 0;
    let receivedRevenueCents = 0;
    let openBalanceCents = 0;
    let particularReceivedCents = 0;
    let insuranceReceivedCents = 0;
    let pendingChargesCount = 0;
    let pendingCharges: DashboardPendingChargeItem[] = [];

    const profFinancialMap = new Map<
      string,
      {
        expectedCents: number;
        receivedCents: number;
        openBalanceCents: number;
        pendingChargesCount: number;
      }
    >();

    if (visibility.show_financial_summary) {
      let chargesQuery = supabase
        .from('financial_charges')
        .select(
          'id, patient_id, professional_id, unit_id, billing_origin, description, service_date, expected_amount_cents, paid_amount_cents, status'
        )
        .eq('organization_id', orgId)
        .neq('status', 'canceled')
        .order('service_date', { ascending: false })
        .limit(1000);

      if (effectiveUnitId) chargesQuery = chargesQuery.eq('unit_id', effectiveUnitId);
      if (effectiveProfId && effectiveProfId !== '__unlinked__') {
        chargesQuery = chargesQuery.eq('professional_id', effectiveProfId);
      }

      const [chargesRes, paymentsRes] = await Promise.all([
        chargesQuery,
        supabase
          .from('financial_payments')
          .select('id, charge_id, amount_cents, paid_at, status')
          .eq('organization_id', orgId)
          .eq('status', 'confirmed')
          .order('paid_at', { ascending: false })
          .limit(1500),
      ]);

      if (
        (chargesRes.error && isMissingAgendaTableError(chargesRes.error)) ||
        (paymentsRes.error && isMissingAgendaTableError(paymentsRes.error))
      ) {
        financialMigrationPending = true;
      } else {
        const allCharges = (
          effectiveProfId === '__unlinked__' ? [] : chargesRes.data ?? []
        ) as Array<{
          id: string;
          patient_id: string;
          professional_id: string | null;
          unit_id: string | null;
          billing_origin: string;
          description: string;
          service_date: string;
          expected_amount_cents: number;
          paid_amount_cents: number;
          status: string;
        }>;

        const chargeById = new Map(allCharges.map((c) => [c.id, c]));

        const periodCharges = allCharges.filter((c) =>
          isYmdInRange(c.service_date, todayYmd, period, dateFrom, dateTo)
        );

        for (const c of periodCharges) {
          const expected = c.expected_amount_cents ?? 0;
          const paid = c.paid_amount_cents ?? 0;
          const open = Math.max(0, expected - paid);

          expectedRevenueCents += expected;
          openBalanceCents += open;
          if (open > 0 || c.status === 'pending' || c.status === 'partial') {
            pendingChargesCount += 1;
          }

          if (c.professional_id) {
            const agg = profFinancialMap.get(c.professional_id) ?? {
              expectedCents: 0,
              receivedCents: 0,
              openBalanceCents: 0,
              pendingChargesCount: 0,
            };
            agg.expectedCents += expected;
            agg.openBalanceCents += open;
            if (open > 0 || c.status === 'pending' || c.status === 'partial') {
              agg.pendingChargesCount += 1;
            }
            profFinancialMap.set(c.professional_id, agg);
          }
        }

        const confirmedPayments = (paymentsRes.data ?? []) as Array<{
          id: string;
          charge_id: string;
          amount_cents: number;
          paid_at: string;
          status: string;
        }>;

        for (const pay of confirmedPayments) {
          const linkedCharge = chargeById.get(pay.charge_id);
          if (!linkedCharge) continue; // Respects effectiveUnitId & effectiveProfId filters!
          if (!isYmdInRange(pay.paid_at, todayYmd, period, dateFrom, dateTo)) {
            continue;
          }

          receivedRevenueCents += pay.amount_cents;
          if (linkedCharge.billing_origin === 'insurance') {
            insuranceReceivedCents += pay.amount_cents;
          } else {
            particularReceivedCents += pay.amount_cents;
          }

          if (linkedCharge.professional_id) {
            const agg = profFinancialMap.get(linkedCharge.professional_id) ?? {
              expectedCents: 0,
              receivedCents: 0,
              openBalanceCents: 0,
              pendingChargesCount: 0,
            };
            agg.receivedCents += pay.amount_cents;
            profFinancialMap.set(linkedCharge.professional_id, agg);
          }
        }

        pendingCharges = periodCharges
          .filter((c) => {
            const open = Math.max(
              0,
              (c.expected_amount_cents ?? 0) - (c.paid_amount_cents ?? 0)
            );
            return open > 0 || c.status === 'pending' || c.status === 'partial';
          })
          .slice(0, 30)
          .map((c) => ({
            id: c.id,
            patientId: c.patient_id,
            patientName: patientMap.get(c.patient_id) ?? 'Paciente',
            professionalId: c.professional_id,
            professionalName: c.professional_id
              ? profMap.get(c.professional_id)?.name ?? null
              : null,
            description: c.description,
            serviceDate: c.service_date,
            openBalanceCents: Math.max(
              0,
              (c.expected_amount_cents ?? 0) - (c.paid_amount_cents ?? 0)
            ),
            billingOrigin: isValidBillingOrigin(c.billing_origin)
              ? c.billing_origin
              : 'particular_single',
          }));
      }
    }

    // 6. Per-professional breakdown (ONLY when visibility.show_revenue_by_professional === true)
    let professionalBreakdown: DashboardProfessionalBreakdownRow[] = [];
    if (visibility.show_revenue_by_professional && !isLockedToOwnProfile) {
      const targetProfs = effectiveProfId
        ? professionals.filter((p) => p.id === effectiveProfId)
        : professionals;

      professionalBreakdown = targetProfs
        .map((prof) => {
          const profAppts = periodAppts.filter(
            (a) => a.professional_id === prof.id
          );
          const completed = profAppts.filter(
            (a) => a.status === 'completed'
          ).length;
          const missed = profAppts.filter(
            (a) => a.status === 'canceled' || a.status === 'no_show'
          ).length;
          const fin = profFinancialMap.get(prof.id) ?? {
            expectedCents: 0,
            receivedCents: 0,
            openBalanceCents: 0,
            pendingChargesCount: 0,
          };

          return {
            professionalId: prof.id,
            professionalName: prof.name,
            professionalColor: prof.color,
            professionalLogoUrl: prof.logo_url ?? null,
            totalAppointments: profAppts.length,
            completedAppointments: completed,
            canceledOrNoShowAppointments: missed,
            pendingEvolutionsCount: visibility.show_clinical_pendencies
              ? pendingEvolByProf.get(prof.id) ?? 0
              : 0,
            expectedCents: visibility.show_financial_summary
              ? fin.expectedCents
              : 0,
            receivedCents: visibility.show_financial_summary
              ? fin.receivedCents
              : 0,
            openBalanceCents: visibility.show_financial_summary
              ? fin.openBalanceCents
              : 0,
            pendingChargesCount: visibility.show_financial_summary
              ? fin.pendingChargesCount
              : 0,
          };
        })
        .sort(
          (a, b) =>
            b.receivedCents - a.receivedCents ||
            b.completedAppointments - a.completedAppointments
        );
    }

    // 7. Dated tasks & Today Digest
    let todosMigrationPending = false;
    let todayTasks: DashboardTodayDigest['tasks'] = [];

    const todosCheck = await supabase
      .from('todos')
      .select('id, title, is_complete, professional_id, due_date, due_time, organization_id, user_id')
      .eq('organization_id', orgId)
      .eq('due_date', todayYmd)
      .order('due_time', { ascending: true });

    if (todosCheck.error) {
      if (
        isMissingColumnError(todosCheck.error) ||
        isMissingAgendaTableError(todosCheck.error)
      ) {
        todosMigrationPending = true;
      }
    } else {
      const rawTasks = (todosCheck.data ?? []) as Array<{
        id: string | number;
        title: string;
        is_complete: boolean;
        professional_id: string | null;
        due_time: string | null;
        user_id: string | null;
      }>;
      todayTasks = rawTasks
        .filter((t) => {
          if (isLockedToOwnProfile) {
            return (
              t.user_id === session.user.id ||
              (ownProf?.id && t.professional_id === ownProf.id)
            );
          }
          if (effectiveProfId) {
            return t.professional_id === effectiveProfId;
          }
          return true;
        })
        .map((t) => ({
          id: t.id,
          title: t.title,
          dueTime: t.due_time ? String(t.due_time).slice(0, 5) : null,
          professionalId: t.professional_id,
          professionalName: t.professional_id
            ? profMap.get(t.professional_id)?.name ?? null
            : null,
          isComplete: Boolean(t.is_complete),
        }));
    }

    const todayDigest: DashboardTodayDigest = {
      dateYmd: todayYmd,
      appointments: [...todayAppts]
        .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))
        .map((a) => ({
          id: a.id,
          patientId: a.patient_id,
          patientName: patientMap.get(a.patient_id) ?? 'Paciente',
          professionalId: a.professional_id,
          professionalName:
            profMap.get(a.professional_id)?.name ?? 'Profissional',
          unitName: a.unit_id ? unitMap.get(a.unit_id) ?? null : null,
          serviceName: a.service_id
            ? serviceMap.get(a.service_id) ?? 'Atendimento'
            : 'Atendimento padrão',
          startsAt: a.starts_at,
          endsAt: a.ends_at,
          status: a.status,
        })),
      tasks: todayTasks,
    };

    const response = NextResponse.json({
      organization: context.organization,
      organizations: context.organizations,
      role: context.role,
      isAdmin: context.isAdmin,
      isOwner,
      currentUserId: session.user.id,
      currentProfessionalId: ownProf?.id ?? null,
      currentProfessionalName: ownProf?.name ?? null,
      needsBootstrap: false,
      dashboardConfig,
      visibility,
      configMigrationPending,
      todosMigrationPending,
      evolutionsMigrationPending,
      financialMigrationPending,
      filters: {
        period,
        dateFrom,
        dateTo,
        unitId: effectiveUnitId,
        professionalId: isLockedToOwnProfile
          ? ownProf?.id ?? ''
          : effectiveProfId,
        specialtyId: effectiveSpecId,
      },
      units,
      specialties,
      professionals: isLockedToOwnProfile && ownProf ? [ownProf] : professionals,
      overviewMetrics: {
        totalAppointments,
        completedAppointments,
        scheduledUpcomingAppointments,
        canceledAppointments,
        noShowAppointments,
        attendanceRatePct,
        pendingEvolutionsCount: pendingEvolutions.length,
        expectedRevenueCents,
        receivedRevenueCents,
        openBalanceCents,
        particularReceivedCents,
        insuranceReceivedCents,
        pendingChargesCount,
      },
      professionalBreakdown,
      recentAppointments,
      pendingEvolutions,
      pendingCharges,
      todayDigest,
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
    console.error('[GET /api/dashboard] failed:', err);
    return NextResponse.json(
      {
        error: 'Não foi possível carregar os indicadores da Visão Geral.',
        code: 'DASHBOARD_LOAD_FAILED',
      },
      { status: 502 }
    );
  }
}
