import type { MemberRole } from '@/types/agenda';

export type ConfigurableDashboardRole =
  | 'professional'
  | 'reception'
  | 'financial'
  | 'unit_manager'
  | 'delegated_manager';

export interface RoleDashboardConfig {
  show_appointments_metrics: boolean;
  show_clinical_pendencies: boolean;
  show_financial_summary: boolean;
  show_revenue_by_professional: boolean;
  show_tasks_section: boolean;
  show_tasks_on_agenda: boolean;
  show_daily_digest: boolean;
}

export type OrganizationDashboardConfig = Record<
  ConfigurableDashboardRole,
  RoleDashboardConfig
>;

export const CONFIGURABLE_DASHBOARD_ROLES: readonly ConfigurableDashboardRole[] =
  [
    'professional',
    'reception',
    'financial',
    'unit_manager',
    'delegated_manager',
  ] as const;

export const DEFAULT_DASHBOARD_CONFIG: OrganizationDashboardConfig = {
  professional: {
    show_appointments_metrics: true,
    show_clinical_pendencies: true,
    show_financial_summary: true,
    show_revenue_by_professional: false,
    show_tasks_section: true,
    show_tasks_on_agenda: true,
    show_daily_digest: true,
  },
  reception: {
    show_appointments_metrics: true,
    show_clinical_pendencies: false,
    show_financial_summary: true,
    show_revenue_by_professional: false,
    show_tasks_section: true,
    show_tasks_on_agenda: true,
    show_daily_digest: true,
  },
  financial: {
    show_appointments_metrics: true,
    show_clinical_pendencies: false,
    show_financial_summary: true,
    show_revenue_by_professional: true,
    show_tasks_section: true,
    show_tasks_on_agenda: false,
    show_daily_digest: false,
  },
  unit_manager: {
    show_appointments_metrics: true,
    show_clinical_pendencies: true,
    show_financial_summary: true,
    show_revenue_by_professional: true,
    show_tasks_section: true,
    show_tasks_on_agenda: true,
    show_daily_digest: true,
  },
  delegated_manager: {
    show_appointments_metrics: true,
    show_clinical_pendencies: false,
    show_financial_summary: false,
    show_revenue_by_professional: false,
    show_tasks_section: true,
    show_tasks_on_agenda: true,
    show_daily_digest: true,
  },
};

export const ADMIN_FULL_DASHBOARD_VISIBILITY: RoleDashboardConfig = {
  show_appointments_metrics: true,
  show_clinical_pendencies: true,
  show_financial_summary: true,
  show_revenue_by_professional: true,
  show_tasks_section: true,
  show_tasks_on_agenda: true,
  show_daily_digest: true,
};

function sanitizeRoleConfig(
  roleKey: ConfigurableDashboardRole,
  raw: unknown
): RoleDashboardConfig {
  const base = DEFAULT_DASHBOARD_CONFIG[roleKey];
  const obj =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};

  const pickBool = (k: keyof RoleDashboardConfig): boolean =>
    typeof obj[k] === 'boolean' ? (obj[k] as boolean) : base[k];

  // LGPD and domain invariants enforced on both server and UI
  const isClinicalRestricted =
    roleKey === 'reception' || roleKey === 'financial';
  const canCompareOtherProfessionals =
    roleKey === 'unit_manager' || roleKey === 'financial';

  return {
    show_appointments_metrics: pickBool('show_appointments_metrics'),
    show_clinical_pendencies: isClinicalRestricted
      ? false
      : pickBool('show_clinical_pendencies'),
    show_financial_summary: pickBool('show_financial_summary'),
    show_revenue_by_professional: canCompareOtherProfessionals
      ? pickBool('show_revenue_by_professional')
      : false,
    show_tasks_section: pickBool('show_tasks_section'),
    show_tasks_on_agenda: pickBool('show_tasks_on_agenda'),
    show_daily_digest: pickBool('show_daily_digest'),
  };
}

export function sanitizeDashboardConfig(
  raw: unknown
): OrganizationDashboardConfig {
  const obj =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};

  return {
    professional: sanitizeRoleConfig('professional', obj.professional),
    reception: sanitizeRoleConfig('reception', obj.reception),
    financial: sanitizeRoleConfig('financial', obj.financial),
    unit_manager: sanitizeRoleConfig('unit_manager', obj.unit_manager),
    delegated_manager: sanitizeRoleConfig(
      'delegated_manager',
      obj.delegated_manager
    ),
  };
}

export function resolveRoleDashboardVisibility(
  role: MemberRole,
  isOwner: boolean,
  config: OrganizationDashboardConfig
): RoleDashboardConfig {
  if (isOwner || role === 'admin') {
    return ADMIN_FULL_DASHBOARD_VISIBILITY;
  }
  if (role in config) {
    return sanitizeRoleConfig(
      role as ConfigurableDashboardRole,
      config[role as ConfigurableDashboardRole]
    );
  }
  return DEFAULT_DASHBOARD_CONFIG.delegated_manager;
}
