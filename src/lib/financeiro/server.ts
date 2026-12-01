import type { SupabaseClient } from '@supabase/supabase-js';

import { cleanOptionalText } from '@/lib/evaluations/server';
import type { MemberRole } from '@/types/agenda';
import type {
  BillingOrigin,
  FinancialAuditAction,
  PaymentMethod,
} from '@/types/financeiro';

export const ALL_PAYMENT_METHODS: readonly PaymentMethod[] = [
  'pix',
  'credit_card',
  'debit_card',
  'cash',
  'bank_transfer',
  'boleto',
] as const;

export const PAYMENT_METHOD_META: Record<
  PaymentMethod,
  { label: string; shortLabel: string }
> = {
  pix: { label: 'Pix', shortLabel: 'Pix' },
  credit_card: { label: 'Cartão de Crédito', shortLabel: 'Crédito' },
  debit_card: { label: 'Cartão de Débito', shortLabel: 'Débito' },
  cash: { label: 'Dinheiro', shortLabel: 'Dinheiro' },
  bank_transfer: {
    label: 'Transferência Bancária / Depósito',
    shortLabel: 'Transferência',
  },
  boleto: { label: 'Boleto', shortLabel: 'Boleto' },
};

export const BILLING_ORIGIN_META: Record<
  BillingOrigin,
  { label: string; shortLabel: string }
> = {
  particular_single: {
    label: 'Particular (Sessão Avulsa)',
    shortLabel: 'Particular Avulsa',
  },
  particular_package: {
    label: 'Particular (Pacote de Sessões)',
    shortLabel: 'Pacote',
  },
  insurance: {
    label: 'Convênio / Plano de Saúde',
    shortLabel: 'Convênio',
  },
};

export const FINANCIAL_AUDIT_ACTION_LABELS: Record<
  FinancialAuditAction,
  string
> = {
  CREATE_CHARGE: 'Lançamento de cobrança',
  UPDATE_CHARGE_AMOUNT: 'Ajuste de valor previsto / guia',
  APPLY_DISCOUNT: 'Concessão de desconto',
  CANCEL_CHARGE: 'Cancelamento de cobrança',
  RECORD_PAYMENT: 'Registro de recebimento / baixa',
  REFUND_PAYMENT: 'Estorno de recebimento',
  CHANGE_PAYMENT_METHOD: 'Alteração de forma de pagamento',
  FLAG_EMIT_INVOICE: 'Sinalização "Emitir Nota" (Todo automático)',
  MARK_INVOICE_ISSUED: 'Nota fiscal marcada como emitida',
  MANAGE_PRICE_TABLE: 'Atualização na tabela de preços',
  MANAGE_INSURANCE: 'Atualização no cadastro de convênio',
  CREATE_PACKAGE: 'Contratação de pacote de sessões',
};

export function isValidPaymentMethod(val: unknown): val is PaymentMethod {
  return (
    typeof val === 'string' &&
    (ALL_PAYMENT_METHODS as readonly string[]).includes(val)
  );
}

export function isValidBillingOrigin(val: unknown): val is BillingOrigin {
  return (
    val === 'particular_single' ||
    val === 'particular_package' ||
    val === 'insurance'
  );
}

export function parseCurrencyToCents(raw: unknown): number | null {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0) return null;
    return Math.round(raw * 100);
  }
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/[R$\s]/g, '');
  if (!cleaned) return null;

  // Handle Brazilian formatting like "1.250,50" or standard "1250.50"
  let normalized = cleaned;
  if (cleaned.includes(',') && cleaned.includes('.')) {
    normalized = cleaned.replace(/\./g, '').replace(',', '.');
  } else if (cleaned.includes(',')) {
    normalized = cleaned.replace(',', '.');
  }

  const num = Number(normalized);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num * 100);
}

export function parseNonNegativeCents(raw: unknown): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) {
    return null;
  }
  return Math.round(raw);
}

export function formatBrlFromCents(cents: number): string {
  const safe = Number.isFinite(cents) ? cents : 0;
  return (safe / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

export function canUserManageFinance(
  role: MemberRole,
  isOwner: boolean,
  hasActiveProfessional: boolean
): boolean {
  if (isOwner) return true;
  if (
    role === 'admin' ||
    role === 'unit_manager' ||
    role === 'financial' ||
    role === 'reception' ||
    role === 'professional'
  ) {
    return true;
  }
  return hasActiveProfessional;
}

export function canUserManageFinanceCatalog(
  role: MemberRole,
  isOwner: boolean
): boolean {
  if (isOwner) return true;
  return role === 'admin' || role === 'unit_manager' || role === 'financial';
}

export function canUserManagePriceTable(
  role: MemberRole,
  isOwner: boolean,
  hasActiveProfessional: boolean
): boolean {
  if (isOwner) return true;
  if (
    role === 'admin' ||
    role === 'unit_manager' ||
    role === 'financial' ||
    role === 'professional'
  ) {
    return true;
  }
  return hasActiveProfessional;
}

export function sanitizeMethodPricesCents(
  raw: unknown
): Partial<Record<PaymentMethod, number>> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const result: Partial<Record<PaymentMethod, number>> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!isValidPaymentMethod(key)) continue;
    const cents = parseNonNegativeCents(val);
    if (cents !== null) {
      result[key] = cents;
    }
  }
  return result;
}

export async function recordFinancialAuditEvent(
  supabase: SupabaseClient,
  params: {
    organizationId: string;
    chargeId?: string | null;
    paymentId?: string | null;
    patientId?: string | null;
    userId: string;
    userName: string;
    userEmail: string;
    actionExecuted: FinancialAuditAction;
    previousValue?: Record<string, unknown> | null;
    newValue?: Record<string, unknown> | null;
    justification?: string | null;
    sourceIp: string;
  }
): Promise<void> {
  try {
    await supabase.from('financial_audit_events').insert({
      organization_id: params.organizationId,
      charge_id: params.chargeId ?? null,
      payment_id: params.paymentId ?? null,
      patient_id: params.patientId ?? null,
      user_id: params.userId,
      user_name: cleanOptionalText(params.userName, 120) ?? 'Usuário',
      user_email: cleanOptionalText(params.userEmail, 160),
      action_executed: params.actionExecuted,
      previous_value: params.previousValue ?? null,
      new_value: params.newValue ?? null,
      justification: cleanOptionalText(params.justification, 1000),
      source_ip: params.sourceIp || '0.0.0.0',
    });
  } catch {
    // Do not crash financial write if audit table wasn't initialized yet
  }
}

export async function triggerInvoiceTodoAutomation(
  supabase: SupabaseClient,
  params: {
    organizationId: string;
    chargeId: string;
    professionalUserId: string | null;
    fallbackUserId: string;
    patientName: string;
    amountCents: number;
    serviceDate: string;
    paymentMethodLabel?: string;
  }
): Promise<number | null> {
  const formattedVal = formatBrlFromCents(params.amountCents);
  const dateBr = /^\d{4}-\d{2}-\d{2}$/.test(params.serviceDate)
    ? `${params.serviceDate.slice(8, 10)}/${params.serviceDate.slice(5, 7)}/${params.serviceDate.slice(0, 4)}`
    : params.serviceDate;

  const methodSuffix = params.paymentMethodLabel
    ? ` · ${params.paymentMethodLabel}`
    : '';

  const reminderTitle = `Emitir Nota Fiscal — ${params.patientName} (${formattedVal}${methodSuffix} · ${dateBr})`.slice(
    0,
    200
  );

  const targetUserId = params.professionalUserId || params.fallbackUserId;

  const { data, error } = await supabase.rpc('create_invoice_reminder_todo', {
    target_org_id: params.organizationId,
    target_charge_id: params.chargeId,
    target_user_id: targetUserId,
    reminder_title: reminderTitle,
  });

  if (!error && (typeof data === 'number' || typeof data === 'string')) {
    return Number(data);
  }

  // Fallback if RPC isn't available yet and assignee is current user
  if (targetUserId === params.fallbackUserId) {
    const { data: todoRow } = await supabase
      .from('todos')
      .insert({
        user_id: params.fallbackUserId,
        title: reminderTitle,
        is_complete: false,
      })
      .select('id')
      .single();

    if (todoRow?.id) {
      await supabase
        .from('financial_charges')
        .update({
          emit_invoice: true,
          invoice_todo_id: todoRow.id,
          invoice_todo_created_at: new Date().toISOString(),
        })
        .eq('id', params.chargeId)
        .eq('organization_id', params.organizationId);
      return Number(todoRow.id);
    }
  }

  return null;
}
