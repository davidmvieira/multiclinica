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
  canUserManageFinance,
  isValidPaymentMethod,
  PAYMENT_METHOD_META,
  parseNonNegativeCents,
  recordFinancialAuditEvent,
  triggerInvoiceTodoAutomation,
} from '@/lib/financeiro/server';
import { isSupabaseConfigured } from '@/lib/supabase/config';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import type { PaymentMethod } from '@/types/financeiro';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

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
      { error: 'Permissão negada para registrar recebimentos.' },
      { status: 403 }
    );
  }

  const chargeId =
    typeof body.chargeId === 'string' ? body.chargeId.trim() : '';
  if (!UUID_REGEX.test(chargeId)) {
    return NextResponse.json(
      { error: 'Cobrança inválida.' },
      { status: 400 }
    );
  }

  const amountCents = parseNonNegativeCents(body.amountCents);
  if (amountCents === null || amountCents <= 0) {
    return NextResponse.json(
      { error: 'Informe um valor recebido maior que zero.' },
      { status: 400 }
    );
  }

  const paidAt = typeof body.paidAt === 'string' ? body.paidAt.trim() : '';
  if (!DATE_REGEX.test(paidAt)) {
    return NextResponse.json(
      { error: 'Informe uma data de pagamento válida.' },
      { status: 400 }
    );
  }

  if (!isValidPaymentMethod(body.paymentMethod)) {
    return NextResponse.json(
      { error: 'Selecione uma forma de pagamento válida.' },
      { status: 400 }
    );
  }
  const paymentMethod: PaymentMethod = body.paymentMethod;

  // Enforce clinic's accepted payment methods configuration
  const { data: settingsRow } = await supabase
    .from('financial_payment_settings')
    .select('accepted_methods')
    .eq('organization_id', context.organization.id)
    .maybeSingle();

  const acceptedMethods =
    settingsRow && Array.isArray(settingsRow.accepted_methods)
      ? (settingsRow.accepted_methods as PaymentMethod[])
      : [...ALL_PAYMENT_METHODS];

  if (
    acceptedMethods.length > 0 &&
    !acceptedMethods.includes(paymentMethod)
  ) {
    return NextResponse.json(
      {
        error: `A forma de pagamento "${PAYMENT_METHOD_META[paymentMethod].label}" está desativada nas configurações desta clínica.`,
      },
      { status: 400 }
    );
  }

  const { data: charge, error: chargeErr } = await supabase
    .from('financial_charges')
    .select('*')
    .eq('id', chargeId)
    .eq('organization_id', context.organization.id)
    .maybeSingle();

  if (chargeErr || !charge) {
    return NextResponse.json(
      { error: 'Cobrança não encontrada nesta organização.' },
      { status: 404 }
    );
  }

  if (charge.status === 'canceled') {
    return NextResponse.json(
      { error: 'Não é possível registrar recebimento em cobrança cancelada.' },
      { status: 400 }
    );
  }

  const sourceIp = extractSourceIp(req);
  const actorName =
    professionals.find((p) => p.user_id === session.user.id)?.name ||
    session.user.name ||
    session.user.email ||
    'Usuário';

  let currentNominal = (charge.nominal_amount_cents as number) ?? 0;
  const currentDiscount = (charge.discount_amount_cents as number) ?? 0;
  const currentPaid = (charge.paid_amount_cents as number) ?? 0;

  // Allow initializing or adjusting nominal_amount_cents on the fly when no payment was recorded yet
  const targetNominalRaw =
    currentNominal === 0 && body.initialNominalCents !== undefined
      ? body.initialNominalCents
      : currentPaid === 0 && body.adjustedNominalCents !== undefined
        ? body.adjustedNominalCents
        : undefined;

  if (targetNominalRaw !== undefined) {
    const nextNominal = parseNonNegativeCents(targetNominalRaw);
    if (
      nextNominal !== null &&
      nextNominal > 0 &&
      nextNominal !== currentNominal &&
      nextNominal >= currentDiscount
    ) {
      const prevNominal = currentNominal;
      const { error: nomErr } = await supabase
        .from('financial_charges')
        .update({
          nominal_amount_cents: nextNominal,
          updated_at: new Date().toISOString(),
        })
        .eq('id', chargeId)
        .eq('organization_id', context.organization.id);

      if (!nomErr) {
        currentNominal = nextNominal;
        await recordFinancialAuditEvent(supabase, {
          organizationId: context.organization.id,
          chargeId,
          patientId: charge.patient_id as string,
          userId: session.user.id,
          userName: actorName,
          userEmail: session.user.email,
          actionExecuted: 'UPDATE_CHARGE_AMOUNT',
          previousValue: { nominalAmountCents: prevNominal },
          newValue: { nominalAmountCents: nextNominal },
          justification:
            prevNominal === 0
              ? 'Definição do valor previsto durante a baixa do atendimento.'
              : 'Ajuste automático conforme modalidade de pagamento selecionada.',
          sourceIp,
        });
      }
    }
  }

  const expectedCents = Math.max(currentNominal - currentDiscount, 0);
  const openBalanceCents = Math.max(expectedCents - currentPaid, 0);

  if (expectedCents > 0 && amountCents > openBalanceCents) {
    return NextResponse.json(
      {
        error:
          'O valor informado supera o saldo em aberto desta cobrança. Ajuste o valor previsto ou lance o valor dentro do saldo.',
      },
      { status: 400 }
    );
  }

  const emitInvoice = Boolean(body.emitInvoice);
  const notes = cleanOptionalText(body.notes, 400);

  const { data: paymentRow, error: payErr } = await supabase
    .from('financial_payments')
    .insert({
      organization_id: context.organization.id,
      charge_id: chargeId,
      patient_id: charge.patient_id,
      appointment_id: charge.appointment_id ?? null,
      patient_package_id: charge.patient_package_id ?? null,
      amount_cents: amountCents,
      paid_at: paidAt,
      payment_method: paymentMethod,
      notes,
      emit_invoice: emitInvoice,
      responsible_user_id: session.user.id,
      responsible_name: actorName,
      source_ip: sourceIp,
      status: 'confirmed',
    })
    .select('*')
    .single();

  if (payErr || !paymentRow) {
    return NextResponse.json(
      { error: 'Não foi possível registrar o recebimento.' },
      { status: 502 }
    );
  }

  await recordFinancialAuditEvent(supabase, {
    organizationId: context.organization.id,
    chargeId,
    paymentId: paymentRow.id as string,
    patientId: charge.patient_id as string,
    userId: session.user.id,
    userName: actorName,
    userEmail: session.user.email,
    actionExecuted: 'RECORD_PAYMENT',
    previousValue: {
      paidAmountCents: currentPaid,
      openBalanceCents,
      status: charge.status,
    },
    newValue: {
      amountCents,
      paidAt,
      paymentMethod,
      emitInvoice,
      newPaidAmountCents: currentPaid + amountCents,
      newOpenBalanceCents: Math.max(openBalanceCents - amountCents, 0),
    },
    justification: notes,
    sourceIp,
  });

  let invoiceTodoId: number | null =
    typeof charge.invoice_todo_id === 'number' ? charge.invoice_todo_id : null;

  if (emitInvoice) {
    if (!charge.emit_invoice) {
      await supabase
        .from('financial_charges')
        .update({ emit_invoice: true, updated_at: new Date().toISOString() })
        .eq('id', chargeId)
        .eq('organization_id', context.organization.id);
    }

    if (!invoiceTodoId) {
      const { data: patientRow } = await supabase
        .from('patients')
        .select('name')
        .eq('id', charge.patient_id)
        .eq('organization_id', context.organization.id)
        .maybeSingle();

      const profUserId = charge.professional_id
        ? professionals.find((p) => p.id === charge.professional_id)?.user_id ??
          null
        : null;

      invoiceTodoId = await triggerInvoiceTodoAutomation(supabase, {
        organizationId: context.organization.id,
        chargeId,
        professionalUserId: profUserId,
        fallbackUserId: session.user.id,
        patientName: (patientRow?.name as string | undefined) ?? 'Paciente',
        amountCents,
        serviceDate: paidAt,
        paymentMethodLabel: PAYMENT_METHOD_META[paymentMethod].shortLabel,
      });

      await recordFinancialAuditEvent(supabase, {
        organizationId: context.organization.id,
        chargeId,
        paymentId: paymentRow.id as string,
        patientId: charge.patient_id as string,
        userId: session.user.id,
        userName: actorName,
        userEmail: session.user.email,
        actionExecuted: 'FLAG_EMIT_INVOICE',
        newValue: { emitInvoice: true, invoiceTodoId },
        sourceIp,
      });
    }
  }

  const response = NextResponse.json(
    { payment: paymentRow, invoiceTodoId },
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

  if (body.action !== 'refund') {
    return NextResponse.json(
      {
        error:
          'Recebimentos confirmados são imutáveis. Apenas estornos justificados são permitidos.',
      },
      { status: 400 }
    );
  }

  const paymentId =
    typeof body.paymentId === 'string' ? body.paymentId.trim() : '';
  if (!UUID_REGEX.test(paymentId)) {
    return NextResponse.json(
      { error: 'Identificador de recebimento inválido.' },
      { status: 400 }
    );
  }

  const refundReason = cleanOptionalText(body.refundReason, 500);
  if (!refundReason || refundReason.length < 5) {
    return NextResponse.json(
      {
        error:
          'O estorno exige uma justificativa obrigatória com pelo menos 5 caracteres.',
      },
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
      { error: 'Permissão negada para estornar recebimentos.' },
      { status: 403 }
    );
  }

  const { data: paymentRow, error: payLoadErr } = await supabase
    .from('financial_payments')
    .select('*')
    .eq('id', paymentId)
    .eq('organization_id', context.organization.id)
    .maybeSingle();

  if (payLoadErr || !paymentRow) {
    return NextResponse.json(
      { error: 'Recebimento não encontrado nesta organização.' },
      { status: 404 }
    );
  }

  if (paymentRow.status === 'refunded') {
    return NextResponse.json(
      { error: 'Este recebimento já foi estornado anteriormente.' },
      { status: 409 }
    );
  }

  const actorName =
    professionals.find((p) => p.user_id === session.user.id)?.name ||
    session.user.name ||
    session.user.email ||
    'Usuário';
  const sourceIp = extractSourceIp(req);

  const { data: updated, error: refundErr } = await supabase
    .from('financial_payments')
    .update({
      status: 'refunded',
      refunded_at_utc: new Date().toISOString(),
      refunded_by_user_id: session.user.id,
      refunded_by_name: actorName,
      refund_reason: refundReason,
    })
    .eq('id', paymentId)
    .eq('organization_id', context.organization.id)
    .select('*')
    .single();

  if (refundErr || !updated) {
    return NextResponse.json(
      { error: 'Não foi possível concluir o estorno do recebimento.' },
      { status: 502 }
    );
  }

  await recordFinancialAuditEvent(supabase, {
    organizationId: context.organization.id,
    chargeId: paymentRow.charge_id as string,
    paymentId,
    patientId: paymentRow.patient_id as string,
    userId: session.user.id,
    userName: actorName,
    userEmail: session.user.email,
    actionExecuted: 'REFUND_PAYMENT',
    previousValue: {
      status: 'confirmed',
      amountCents: paymentRow.amount_cents,
      paymentMethod: paymentRow.payment_method,
    },
    newValue: {
      status: 'refunded',
      refundedAmountCents: paymentRow.amount_cents,
      refundedBy: actorName,
    },
    justification: refundReason,
    sourceIp,
  });

  const response = NextResponse.json({ payment: updated });
  if (session.refreshed) {
    setSessionCookies(response, req, session.accessToken, session.refreshToken);
  }
  return response;
}
