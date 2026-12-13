import type {
  OrganizationDashboardConfig,
  RoleDashboardConfig,
} from '@/lib/dashboard/config';
import type { AppointmentStatus, MemberRole } from '@/types/agenda';

export type DashboardPeriodFilter =
  | 'day'
  | 'week'
  | 'month'
  | 'all'
  | 'custom';

export interface DashboardFilterState {
  period: DashboardPeriodFilter;
  dateFrom: string;
  dateTo: string;
  unitId: string;
  professionalId: string;
  specialtyId: string;
}

export interface DashboardUnitOption {
  id: string;
  name: string;
}

export interface DashboardSpecialtyOption {
  id: string;
  name: string;
  color: string;
}

export interface DashboardProfessionalOption {
  id: string;
  user_id: string | null;
  name: string;
  color: string;
  logo_url: string | null;
  is_active: boolean;
}

export interface DashboardOverviewMetrics {
  totalAppointments: number;
  completedAppointments: number;
  scheduledUpcomingAppointments: number;
  canceledAppointments: number;
  noShowAppointments: number;
  attendanceRatePct: number;
  pendingEvolutionsCount: number;
  finalizedEvolutionsCount: number;
  avgEvaImprovement: number | null;
  expectedRevenueCents: number;
  receivedRevenueCents: number;
  openBalanceCents: number;
  particularReceivedCents: number;
  insuranceReceivedCents: number;
  pendingChargesCount: number;
}

export interface DashboardProfessionalBreakdownRow {
  professionalId: string;
  professionalName: string;
  professionalColor: string;
  professionalLogoUrl: string | null;
  totalAppointments: number;
  completedAppointments: number;
  canceledOrNoShowAppointments: number;
  pendingEvolutionsCount: number;
  expectedCents: number;
  receivedCents: number;
  openBalanceCents: number;
  pendingChargesCount: number;
}

export interface DashboardAppointmentSummaryItem {
  id: string;
  patientId: string;
  patientName: string;
  professionalId: string;
  professionalName: string;
  unitName: string | null;
  serviceName: string;
  startsAt: string;
  endsAt: string;
  status: AppointmentStatus;
}

export interface DashboardPendingEvolutionItem {
  id: string;
  appointmentId: string;
  patientId: string;
  patientName: string;
  professionalId: string;
  professionalName: string;
  sessionStartsAt: string;
}

export interface DashboardPendingChargeItem {
  id: string;
  patientId: string;
  patientName: string;
  professionalId: string | null;
  professionalName: string | null;
  description: string;
  serviceDate: string;
  openBalanceCents: number;
  billingOrigin: 'particular_single' | 'particular_package' | 'insurance';
}

export interface DashboardEvolutionPoint {
  key: string;
  label: string;
  completedAppointments: number;
  totalAppointments: number;
  missedAppointments: number;
  finalizedEvolutions: number;
  avgEvaBefore: number | null;
  avgEvaAfter: number | null;
  evaSampleCount: number;
  receivedCents: number;
  expectedCents: number;
}

export interface DashboardTodayDigest {
  dateYmd: string;
  appointments: DashboardAppointmentSummaryItem[];
  tasks: Array<{
    id: string | number;
    title: string;
    dueTime: string | null;
    professionalId: string | null;
    professionalName: string | null;
    isComplete: boolean;
  }>;
}

export interface DashboardPayload {
  organization: {
    id: string;
    name: string;
    timezone: string;
    logo_url?: string | null;
  } | null;
  organizations: Array<{
    id: string;
    name: string;
    timezone: string;
    logo_url?: string | null;
  }>;
  role: MemberRole;
  isAdmin: boolean;
  isOwner: boolean;
  currentUserId: string;
  currentProfessionalId: string | null;
  currentProfessionalName: string | null;
  needsBootstrap: boolean;
  dashboardConfig: OrganizationDashboardConfig;
  visibility: RoleDashboardConfig;
  configMigrationPending: boolean;
  todosMigrationPending: boolean;
  evolutionsMigrationPending: boolean;
  financialMigrationPending: boolean;
  filters: DashboardFilterState;
  units: DashboardUnitOption[];
  specialties: DashboardSpecialtyOption[];
  professionals: DashboardProfessionalOption[];
  overviewMetrics: DashboardOverviewMetrics;
  evolutionGranularity: 'day' | 'month';
  evolutionSeries: DashboardEvolutionPoint[];
  professionalBreakdown: DashboardProfessionalBreakdownRow[];
  recentAppointments: DashboardAppointmentSummaryItem[];
  pendingEvolutions: DashboardPendingEvolutionItem[];
  pendingCharges: DashboardPendingChargeItem[];
  todayDigest: DashboardTodayDigest;
}
