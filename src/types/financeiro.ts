import type { AgendaOrganization, MemberRole } from '@/types/agenda';

export type BillingOrigin =
  | 'particular_single'
  | 'particular_package'
  | 'insurance';

export type PaymentMethod =
  | 'pix'
  | 'credit_card'
  | 'debit_card'
  | 'cash'
  | 'bank_transfer'
  | 'boleto';

export type ChargeStatus = 'pending' | 'partial' | 'paid' | 'canceled';

export type PaymentRecordStatus = 'confirmed' | 'refunded';

export type FinancialPeriodFilter = 'day' | 'week' | 'month' | 'all';

export type FinancialAuditAction =
  | 'CREATE_CHARGE'
  | 'UPDATE_CHARGE_AMOUNT'
  | 'APPLY_DISCOUNT'
  | 'CANCEL_CHARGE'
  | 'RECORD_PAYMENT'
  | 'REFUND_PAYMENT'
  | 'CHANGE_PAYMENT_METHOD'
  | 'FLAG_EMIT_INVOICE'
  | 'MARK_INVOICE_ISSUED'
  | 'MANAGE_PRICE_TABLE'
  | 'MANAGE_INSURANCE'
  | 'CREATE_PACKAGE';

export interface FinancialInsurance {
  id: string;
  organization_id: string;
  name: string;
  ans_code: string | null;
  default_guide_amount_cents: number;
  default_copay_amount_cents: number;
  notes: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface FinancialPriceItem {
  id: string;
  organization_id: string;
  name: string;
  billing_origin: BillingOrigin;
  insurance_id: string | null;
  insurance_name?: string | null;
  package_sessions_count: number;
  nominal_amount_cents: number;
  copay_amount_cents: number;
  method_prices_cents?: Partial<Record<PaymentMethod, number>>;
  service_id: string | null;
  service_name?: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface FinancialPaymentSettings {
  organization_id: string;
  accepted_methods: PaymentMethod[];
  default_emit_invoice: boolean;
  updated_at: string;
}

export interface PatientPackageRecord {
  id: string;
  organization_id: string;
  patient_id: string;
  patient_name?: string;
  price_item_id: string | null;
  title: string;
  total_sessions: number;
  used_sessions: number;
  total_amount_cents: number;
  status: 'active' | 'completed' | 'canceled';
  created_at: string;
  updated_at: string;
}

export interface FinancialPaymentRecord {
  id: string;
  organization_id: string;
  charge_id: string;
  patient_id: string;
  appointment_id: string | null;
  patient_package_id: string | null;
  amount_cents: number;
  paid_at: string;
  payment_method: PaymentMethod;
  notes: string | null;
  emit_invoice: boolean;
  responsible_user_id: string;
  responsible_name: string;
  source_ip: string;
  status: PaymentRecordStatus;
  refunded_at_utc: string | null;
  refunded_by_user_id: string | null;
  refunded_by_name: string | null;
  refund_reason: string | null;
  created_at_utc: string;
}

export interface FinancialChargeRecord {
  id: string;
  organization_id: string;
  patient_id: string;
  patient_name: string;
  patient_cpf: string | null;
  appointment_id: string | null;
  appointment_starts_at: string | null;
  appointment_status: string | null;
  patient_package_id: string | null;
  package_title: string | null;
  professional_id: string | null;
  professional_name: string | null;
  professional_user_id: string | null;
  unit_id: string | null;
  unit_name: string | null;
  price_item_id: string | null;
  service_id?: string | null;
  billing_origin: BillingOrigin;
  insurance_id: string | null;
  insurance_name_snapshot: string | null;
  insurance_guide_code: string | null;
  description: string;
  service_date: string;
  due_date: string | null;
  nominal_amount_cents: number;
  copay_amount_cents: number;
  discount_amount_cents: number;
  discount_reason: string | null;
  expected_amount_cents: number;
  paid_amount_cents: number;
  refunded_amount_cents: number;
  open_balance_cents: number;
  status: ChargeStatus;
  emit_invoice: boolean;
  invoice_issued: boolean;
  invoice_todo_id: number | null;
  invoice_todo_created_at: string | null;
  created_at: string;
  updated_at: string;
  payments: FinancialPaymentRecord[];
}

export interface FinancialAuditEventRecord {
  id: string;
  organization_id: string;
  charge_id: string | null;
  payment_id: string | null;
  patient_id: string | null;
  patient_name: string | null;
  user_id: string;
  user_name: string | null;
  user_email: string | null;
  action_executed: FinancialAuditAction;
  previous_value: Record<string, unknown> | null;
  new_value: Record<string, unknown> | null;
  justification: string | null;
  source_ip: string;
  timestamp_utc: string;
}

export interface FinanceOptionPatient {
  id: string;
  name: string;
  cpf: string | null;
}

export interface FinanceOptionProfessional {
  id: string;
  name: string;
  user_id: string | null;
}

export interface FinanceOptionService {
  id: string;
  name: string;
  specialty_id: string | null;
  specialty_name?: string | null;
  unit_id?: string | null;
  unit_name?: string | null;
  professional_id?: string | null;
  professional_name?: string | null;
  duration_minutes: number;
  billing_origin?: BillingOrigin;
  package_sessions_count?: number;
  is_active: boolean;
}

export interface FinanceOptionAppointment {
  id: string;
  patient_id: string;
  patient_name: string;
  professional_id: string;
  professional_name: string;
  service_id?: string | null;
  starts_at: string;
  status: string;
}

export interface FinanceiroSummaryMetrics {
  period: FinancialPeriodFilter;
  receivedInPeriodCents: number;
  openBalanceTotalCents: number;
  forecastParticularCents: number;
  forecastInsuranceCents: number;
  pendingRealizedCount: number;
  emitInvoicePendingCount: number;
}

export interface FinanceiroWorkspacePayload {
  organization: AgendaOrganization | null;
  organizations: AgendaOrganization[];
  role: MemberRole;
  isAdmin: boolean;
  canManageFinance: boolean;
  canManageCatalog: boolean;
  canManagePrices?: boolean;
  currentUserId: string;
  currentUserName: string;
  summary: FinanceiroSummaryMetrics;
  charges: FinancialChargeRecord[];
  packages: PatientPackageRecord[];
  insurances: FinancialInsurance[];
  priceItems: FinancialPriceItem[];
  paymentSettings: FinancialPaymentSettings;
  auditEvents: FinancialAuditEventRecord[];
  patients: FinanceOptionPatient[];
  professionals: FinanceOptionProfessional[];
  services: FinanceOptionService[];
  availableAppointments: FinanceOptionAppointment[];
  migrationPending: boolean;
  needsBootstrap: boolean;
  planLimits: {
    planSlug: string;
    planName: string;
    maxProfessionals: number | null;
    maxPatients: number | null;
  };
}
