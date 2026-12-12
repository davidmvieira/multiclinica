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
import { getPlanBySlug, isValidPlanSlug } from '@/lib/plans';
import { isSupabaseConfigured } from '@/lib/supabase/config';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export async function GET(req: NextRequest) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      {
        error: 'Supabase não configurado.',
        code: 'SUPABASE_NOT_CONFIGURED',
      },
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
          error: 'As tabelas da agenda ainda não existem no Supabase.',
          code: 'TABLE_NOT_FOUND',
        },
        { status: 404 }
      );
    }

    // Resolve user plan limits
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
        needsBootstrap: true,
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
    const visibleScheduleIds = context.visibleSchedules.map((s) => s.id);

    const [
      unitsRes,
      specialtiesRes,
      professionalsRes,
      profSpecRes,
      profUnitsRes,
      managersRes,
      availabilityRes,
      blocksRes,
      patientsRes,
      servicesRes,
      appointmentsRes,
      auditRes,
    ] = await Promise.all([
      supabase
        .from('units')
        .select('id, organization_id, name, address, timezone, is_active')
        .eq('organization_id', orgId)
        .order('created_at', { ascending: true }),
      supabase
        .from('specialties')
        .select('id, organization_id, name, color')
        .eq('organization_id', orgId)
        .order('name', { ascending: true }),
      supabase
        .from('professionals')
        .select('id, organization_id, unit_id, user_id, name, email, color, logo_url, is_active')
        .eq('organization_id', orgId)
        .order('created_at', { ascending: true }),
      supabase
        .from('professional_specialties')
        .select('professional_id, specialty_id, unit_ids, unit_durations'),
      supabase
        .from('professional_units')
        .select('professional_id, unit_id, default_duration_minutes'),
      visibleScheduleIds.length > 0
        ? supabase
            .from('schedule_managers')
            .select(
              'id, organization_id, schedule_id, user_id, manager_name, manager_email, role, can_view, can_manage_appointments, can_manage_availability, can_manage_blocks'
            )
            .eq('organization_id', orgId)
            .in('schedule_id', visibleScheduleIds)
        : Promise.resolve({ data: [], error: null }),
      visibleScheduleIds.length > 0
        ? supabase
            .from('availability_rules')
            .select(
              'id, organization_id, schedule_id, day_of_week, start_time, end_time, break_start, break_end, is_active'
            )
            .eq('organization_id', orgId)
            .in('schedule_id', visibleScheduleIds)
        : Promise.resolve({ data: [], error: null }),
      supabase
        .from('schedule_blocks')
        .select(
          'id, organization_id, unit_id, schedule_id, title, reason, starts_at, ends_at, is_recurring'
        )
        .eq('organization_id', orgId)
        .order('starts_at', { ascending: true }),
      supabase
        .from('patients')
        .select('id, organization_id, name, phone, email')
        .eq('organization_id', orgId)
        .order('name', { ascending: true }),
      supabase
        .from('services')
        .select(
          'id, organization_id, specialty_id, unit_id, professional_id, billing_origin, package_sessions_count, name, duration_minutes, is_active'
        )
        .eq('organization_id', orgId)
        .order('name', { ascending: true }),
      visibleScheduleIds.length > 0
        ? supabase
            .from('appointments')
            .select(
              'id, organization_id, unit_id, schedule_id, professional_id, patient_id, service_id, specialty_id, starts_at, ends_at, status, is_fit_in, recurrence_group_id, notes_admin, created_at, updated_at'
            )
            .eq('organization_id', orgId)
            .in('schedule_id', visibleScheduleIds)
            .order('starts_at', { ascending: true })
        : Promise.resolve({ data: [], error: null }),
      supabase
        .from('appointment_audit_logs')
        .select(
          'id, organization_id, appointment_id, schedule_id, actor_user_id, actor_email, action, previous_values, new_values, created_at'
        )
        .eq('organization_id', orgId)
        .order('created_at', { ascending: false })
        .limit(80),
    ]);

    let resolvedProfSpecsRes: {
      data: Array<{
        professional_id: string;
        specialty_id: string;
        unit_ids?: string[] | null;
        unit_durations?: Record<string, number> | null;
      }> | null;
      error: typeof profSpecRes.error;
    } = profSpecRes as {
      data: Array<{
        professional_id: string;
        specialty_id: string;
        unit_ids?: string[] | null;
        unit_durations?: Record<string, number> | null;
      }> | null;
      error: typeof profSpecRes.error;
    };
    if (profSpecRes.error && profSpecRes.error.code === '42703') {
      const withUnits = await supabase
        .from('professional_specialties')
        .select('professional_id, specialty_id, unit_ids');
      if (withUnits.error && withUnits.error.code === '42703') {
        resolvedProfSpecsRes = await supabase
          .from('professional_specialties')
          .select('professional_id, specialty_id');
      } else {
        resolvedProfSpecsRes = withUnits;
      }
    }

    let resolvedProfUnitsRes: {
      data: Array<{
        professional_id: string;
        unit_id: string;
        default_duration_minutes?: number | null;
      }> | null;
      error: typeof profUnitsRes.error;
    } = profUnitsRes;
    if (profUnitsRes.error && profUnitsRes.error.code === '42703') {
      resolvedProfUnitsRes = await supabase
        .from('professional_units')
        .select('professional_id, unit_id');
    }

    let resolvedServicesRes: {
      data: Array<Record<string, unknown>> | null;
      error: typeof servicesRes.error;
    } = servicesRes;
    if (servicesRes.error && servicesRes.error.code === '42703') {
      resolvedServicesRes = await supabase
        .from('services')
        .select('id, organization_id, specialty_id, name, duration_minutes, is_active')
        .eq('organization_id', orgId)
        .order('name', { ascending: true });
    }

    let resolvedProfessionalsRes: {
      data: Array<Record<string, unknown>> | null;
      error: typeof professionalsRes.error;
    } = professionalsRes;
    if (professionalsRes.error && professionalsRes.error.code === '42703') {
      const basicProfs = await supabase
        .from('professionals')
        .select('id, organization_id, unit_id, user_id, name, email, color, is_active')
        .eq('organization_id', orgId)
        .order('created_at', { ascending: true });
      resolvedProfessionalsRes = {
        ...basicProfs,
        data: (basicProfs.data ?? []).map((p) => ({ ...p, logo_url: null })),
      };
    }

    const queryResults = [
      unitsRes,
      specialtiesRes,
      resolvedProfessionalsRes,
      resolvedProfSpecsRes,
      managersRes,
      availabilityRes,
      blocksRes,
      patientsRes,
      resolvedServicesRes,
      appointmentsRes,
      auditRes,
    ];
    const firstTableMissing = queryResults.find(
      (r) => r.error && isMissingAgendaTableError(r.error)
    );
    if (firstTableMissing) {
      return NextResponse.json(
        {
          error: 'As tabelas da agenda ainda não existem no Supabase.',
          code: 'TABLE_NOT_FOUND',
        },
        { status: 404 }
      );
    }

    const firstQueryErr = queryResults.find((r) => r.error)?.error;
    if (firstQueryErr) {
      throw new Error(
        `[agenda_data:${firstQueryErr.code ?? 'ERR'}] ${firstQueryErr.message ?? 'Erro ao carregar registros'}`
      );
    }

    const specLinks = (resolvedProfSpecsRes.data ?? []) as Array<{
      professional_id: string;
      specialty_id: string;
      unit_ids?: string[] | null;
      unit_durations?: Record<string, number> | null;
    }>;
    const specsByProf = new Map<string, string[]>();
    const specUnitsByProf = new Map<string, Record<string, string[]>>();
    const specUnitDurationsByProf = new Map<
      string,
      Record<string, Record<string, number>>
    >();
    for (const link of specLinks) {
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
    if (!resolvedProfUnitsRes.error) {
      for (const link of resolvedProfUnitsRes.data ?? []) {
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

    const visibleProfIds = new Set(
      context.visibleSchedules.map((s) => s.professional_id)
    );
    const professionals = (resolvedProfessionalsRes.data ?? [])
      .filter((p) => context.isAdmin || visibleProfIds.has(String(p.id)))
      .map((p) => {
        const pid = String(p.id);
        const uid = (p.unit_id as string | null) ?? null;
        const extraUnits = unitsByProf.get(pid) ?? [];
        const unitIds = Array.from(
          new Set([...(uid ? [uid] : []), ...extraUnits])
        );
        return {
          ...p,
          id: pid,
          name: String(p.name ?? ''),
          user_id: (p.user_id as string | null) ?? null,
          unit_ids: unitIds,
          unit_durations: unitDurationsByProf.get(pid) ?? {},
          specialty_units: specUnitsByProf.get(pid) ?? {},
          specialty_unit_durations: specUnitDurationsByProf.get(pid) ?? {},
          specialty_ids: specsByProf.get(pid) ?? [],
        };
      });

    const blocks = (blocksRes.data ?? []).filter(
      (b) => b.schedule_id === null || visibleScheduleIds.includes(b.schedule_id)
    );

    let tasksMigrationPending = false;
    let showTasksOnAgenda = true;
    const isOwner = context.organization.owner_user_id === session.user.id;

    const cfgRes = await supabase
      .from('organizations')
      .select('dashboard_config')
      .eq('id', orgId)
      .maybeSingle();

    if (cfgRes.error && cfgRes.error.code === '42703') {
      tasksMigrationPending = true;
    } else if (cfgRes.data?.dashboard_config) {
      const cfg = sanitizeDashboardConfig(cfgRes.data.dashboard_config);
      showTasksOnAgenda = resolveRoleDashboardVisibility(
        context.role,
        isOwner,
        cfg
      ).show_tasks_on_agenda;
    }

    const profNameById = new Map(
      professionals.map((p) => [p.id, p.name])
    );

    let agendaTasks: Array<Record<string, unknown>> = [];
    if (showTasksOnAgenda) {
      const todosRes = await supabase
        .from('todos')
        .select(
          'id, user_id, organization_id, professional_id, due_date, due_time, show_on_agenda, title, is_complete, created_at'
        )
        .eq('organization_id', orgId)
        .not('due_date', 'is', null)
        .neq('show_on_agenda', false)
        .order('due_date', { ascending: true })
        .order('due_time', { ascending: true, nullsFirst: false });

      if (todosRes.error) {
        if (
          todosRes.error.code === '42703' ||
          todosRes.error.code === 'PGRST204' ||
          todosRes.error.code === '42P01' ||
          todosRes.error.code === 'PGRST205'
        ) {
          tasksMigrationPending = true;
        }
      } else {
        const ownProfIds = new Set(
          professionals
            .filter((p) => p.user_id === session.user.id)
            .map((p) => p.id)
        );
        agendaTasks = (todosRes.data ?? [])
          .filter((t) => {
            if (context.role === 'professional' && !context.isAdmin) {
              return (
                t.user_id === session.user.id ||
                (t.professional_id && ownProfIds.has(String(t.professional_id)))
              );
            }
            return true;
          })
          .map((t) => ({
            id: t.id,
            user_id: t.user_id ?? null,
            organization_id: t.organization_id ?? null,
            professional_id: t.professional_id ?? null,
            professional_name: t.professional_id
              ? profNameById.get(String(t.professional_id)) ?? null
              : null,
            due_date: t.due_date ?? null,
            due_time:
              typeof t.due_time === 'string' ? t.due_time.slice(0, 5) : null,
            show_on_agenda: t.show_on_agenda !== false,
            title: String(t.title ?? ''),
            is_complete: Boolean(t.is_complete),
            created_at: t.created_at ?? null,
          }));
      }
    }

    const response = NextResponse.json({
      organization: context.organization,
      organizations: context.organizations,
      role: context.role,
      isAdmin: context.isAdmin,
      permissionsBySchedule: context.permissionsBySchedule,
      units: unitsRes.data ?? [],
      specialties: specialtiesRes.data ?? [],
      professionals,
      schedules: context.visibleSchedules,
      managers: managersRes.data ?? [],
      availabilityRules: availabilityRes.data ?? [],
      blocks,
      patients: patientsRes.data ?? [],
      services: resolvedServicesRes.data ?? [],
      appointments: appointmentsRes.data ?? [],
      auditLogs: auditRes.data ?? [],
      agendaTasks,
      tasksMigrationPending,
      planLimits,
      needsBootstrap: false,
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
    console.error('[GET /api/agenda] failed:', err);
    const detail =
      err instanceof Error
        ? err.message
        : typeof err === 'object' && err !== null && 'message' in err
          ? String((err as { message: unknown }).message)
          : '';
    return NextResponse.json(
      {
        error: detail
          ? `Não foi possível carregar os dados da agenda (${detail}).`
          : 'Não foi possível carregar os dados da agenda.',
        code: 'AGENDA_LOAD_FAILED',
      },
      { status: 502 }
    );
  }
}
