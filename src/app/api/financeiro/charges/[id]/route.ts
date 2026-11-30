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
  canUserManageFinance,
  parseNonNegativeCents,
  recordFinancialAuditEvent,
  triggerInvoiceTodoAutomation,
} from '@/lib/financeiro/server';
import { isSupabaseConfigured } from '@/lib/supabase/config';
import { createSupabaseServerClient } from '@/lib/supabase/server';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function computeStatusFromBalances(
  nominalCents: number,
  discountCents: number,
  paidCents: number
): 'pending' | 'partial' | 'paid' {
  const expected = Math.max(nominalCents - discountCents, 0);
  if (expected > 0 && paidCents >= expected) return 'paid';
  if (paidCents > 0 && expected === 0) return 'paid';
  if (paidCents > 0) return 'partial';
  return 'pending';
}

export async function PATCH(
  req: NextRequest,
  contextRoute: { params: Promise<{ id: string }> }
) {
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

  const { id: chargeId } = await contextRoute.params;
  if (!UUID_REGEX.test(chargeId)) {
    return NextResponse.json(
      { error: 'Identificador de cobrança inválido.' },
      { status: 400 }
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
      { error: 'Permissão negada para alterar cobranças financeiras.' },
      { status: 403 }
    );
  }

  const { data: charge, error: loadErr } = await supabase
    .from('financial_charges')
    .select('*')
    .eq('id', chargeId)
    .eq('organization_id', context.organization.id)
    .maybeSingle();

  if (loadErr || !charge) {
    return NextResponse.json(
      { error: 'Cobrança não encontrada nesta organização.' },
      { status: 404 }
    );
  }

  const action = typeof body.action === 'string' ? body.action : '';
  const sourceIp = extractSourceIp(req);
  const actorName =
    professionals.find((p) => p.user_id === session.user.id)?.name ||
    session.user.name ||
    session.user.email ||
    'Usuário';

  const { data: patientRow } = await supabase
    .from('patients')
    .select('id, name')
    .eq('id', charge.patient_id)
    .eq('organization_id', context.organization.id)
    .maybeSingle();
  const patientName = (patientRow?.name as string | undefined) ?? 'Paciente';

  if (action === 'update_amounts') {
    if (charge.status === 'canceled') {
      return NextResponse.json(
        { error: 'Não é possível editar uma cobrança cancelada.' },
        { status: 400 }
      );
    }

    const nextNominal =
      body.nominalAmountCents !== undefined
        ? parseNonNegativeCents(body.nominalAmountCents)
        : (charge.nominal_amount_cents as number);
    const nextCopay =
      body.copayAmountCents !== undefined
        ? parseNonNegativeCents(body.copayAmountCents)
        : (charge.copay_amount_cents as number);

    if (nextNominal === null || nextCopay === null) {
      return NextResponse.json(
        { error: 'Valores informados são inválidos.' },
        { status: 400 }
      );
    }

    const discountCents = (charge.discount_amount_cents as number) ?? 0;
    const paidCents = (charge.paid_amount_cents as number) ?? 0;
    if (nextNominal < discountCents) {
      return NextResponse.json(
        { error: 'O valor previsto não pode ser menor que o desconto aplicado.' },
        { status: 400 }
      );
    }
    if (nextNominal - discountCents < paidCents) {
      return NextResponse.json(
        {
          error:
            'O valor previsto líquido não pode ficar abaixo do valor já recebido. Estorne o pagamento excedente antes de reduzir.',
        },
        { status: 400 }
      );
    }

    const nextStatus = computeStatusFromBalances(
      nextNominal,
      discountCents,
      paidCents
    );

    const updates: Record<string, unknown> = {
      nominal_amount_cents: nextNominal,
      copay_amount_cents: nextCopay,
      status: nextStatus,
      updated_at: new Date().toISOString(),
    };

    if (typeof body.description === 'string' && body.description.trim().length >= 2) {
      updates.description = body.description.trim().slice(0, 200);
    }
    if (typeof body.dueDate === 'string' && DATE_REGEX.test(body.dueDate)) {
      updates.due_date = body.dueDate;
    }
    if (body.insuranceGuideCode !== undefined) {
      updates.insurance_guide_code = cleanOptionalText(
        body.insuranceGuideCode,
        80
      );
    }

    const { data: updated, error: updErr } = await supabase
      .from('financial_charges')
      .update(updates)
      .eq('id', chargeId)
      .eq('organization_id', context.organization.id)
      .select('*')
      .single();

    if (updErr || !updated) {
      return NextResponse.json(
        { error: 'Não foi possível atualizar os valores da cobrança.' },
        { status: 502 }
      );
    }

    await recordFinancialAuditEvent(supabase, {
      organizationId: context.organization.id,
      chargeId,
      patientId: charge.patient_id as string,
      userId: session.user.id,
      userName: actorName,
      userEmail: session.user.email,
      actionExecuted: 'UPDATE_CHARGE_AMOUNT',
      previousValue: {
        nominalAmountCents: charge.nominal_amount_cents,
        copayAmountCents: charge.copay_amount_cents,
        insuranceGuideCode: charge.insurance_guide_code,
        status: charge.status,
      },
      newValue: {
        nominalAmountCents: nextNominal,
        copayAmountCents: nextCopay,
        insuranceGuideCode: updates.insurance_guide_code ?? charge.insurance_guide_code,
        status: nextStatus,
      },
      justification: cleanOptionalText(body.justification, 400),
      sourceIp,
    });

    const response = NextResponse.json({ charge: updated });
    if (session.refreshed) {
      setSessionCookies(response, req, session.accessToken, session.refreshToken);
    }
    return response;
  }

  if (action === 'apply_discount') {
    if (charge.status === 'canceled') {
      return NextResponse.json(
        { error: 'Não é possível aplicar desconto em cobrança cancelada.' },
        { status: 400 }
      );
    }

    const nextDiscount = parseNonNegativeCents(body.discountAmountCents);
    const reason = cleanOptionalText(body.discountReason, 400);
    if (nextDiscount === null) {
      return NextResponse.json(
        { error: 'Valor de desconto inválido.' },
        { status: 400 }
      );
    }

    const nominalCents = charge.nominal_amount_cents as number;
    const paidCents = (charge.paid_amount_cents as number) ?? 0;

    if (nextDiscount > nominalCents) {
      return NextResponse.json(
        { error: 'O desconto não pode superar o valor previsto.' },
        { status: 400 }
      );
    }

    if (nominalCents - nextDiscount < paidCents) {
      return NextResponse.json(
        {
          error:
            'O desconto deixaria o saldo líquido menor do que o valor já recebido.',
        },
        { status: 400 }
      );
    }

    if (nextDiscount > 0 && (!reason || reason.length < 3)) {
      return NextResponse.json(
        { error: 'Informe a justificativa do desconto.' },
        { status: 400 }
      );
    }

    const nextStatus = computeStatusFromBalances(
      nominalCents,
      nextDiscount,
      paidCents
    );

    const { data: updated, error: updErr } = await supabase
      .from('financial_charges')
      .update({
        discount_amount_cents: nextDiscount,
        discount_reason: nextDiscount > 0 ? reason : null,
        status: nextStatus,
        updated_at: new Date().toISOString(),
      })
      .eq('id', chargeId)
      .eq('organization_id', context.organization.id)
      .select('*')
      .single();

    if (updErr || !updated) {
      return NextResponse.json(
        { error: 'Não foi possível aplicar o desconto.' },
        { status: 502 }
      );
    }

    await recordFinancialAuditEvent(supabase, {
      organizationId: context.organization.id,
      chargeId,
      patientId: charge.patient_id as string,
      userId: session.user.id,
      userName: actorName,
      userEmail: session.user.email,
      actionExecuted: 'APPLY_DISCOUNT',
      previousValue: {
        discountAmountCents: charge.discount_amount_cents,
        discountReason: charge.discount_reason,
      },
      newValue: {
        discountAmountCents: nextDiscount,
        discountReason: nextDiscount > 0 ? reason : null,
        expectedAmountCents: Math.max(nominalCents - nextDiscount, 0),
      },
      justification: reason,
      sourceIp,
    });

    const response = NextResponse.json({ charge: updated });
    if (session.refreshed) {
      setSessionCookies(response, req, session.accessToken, session.refreshToken);
    }
    return response;
  }

  if (action === 'toggle_emit_invoice') {
    const emitInvoice = Boolean(body.emitInvoice);
    let invoiceTodoId: number | null =
      typeof charge.invoice_todo_id === 'number'
        ? charge.invoice_todo_id
        : null;

    if (emitInvoice && !invoiceTodoId) {
      const profUserId = charge.professional_id
        ? professionals.find((p) => p.id === charge.professional_id)?.user_id ??
          null
        : null;
      const expectedCents = Math.max(
        (charge.nominal_amount_cents as number) -
          ((charge.discount_amount_cents as number) ?? 0),
        0
      );

      invoiceTodoId = await triggerInvoiceTodoAutomation(supabase, {
        organizationId: context.organization.id,
        chargeId,
        professionalUserId: profUserId,
        fallbackUserId: session.user.id,
        patientName,
        amountCents: expectedCents,
        serviceDate: String(charge.service_date ?? ''),
      });
    }

    const { data: updated, error: updErr } = await supabase
      .from('financial_charges')
      .update({
        emit_invoice: emitInvoice,
        ...(invoiceTodoId ? { invoice_todo_id: invoiceTodoId } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq('id', chargeId)
      .eq('organization_id', context.organization.id)
      .select('*')
      .single();

    if (updErr || !updated) {
      return NextResponse.json(
        { error: 'Não foi possível atualizar a sinalização de nota fiscal.' },
        { status: 502 }
      );
    }

    await recordFinancialAuditEvent(supabase, {
      organizationId: context.organization.id,
      chargeId,
      patientId: charge.patient_id as string,
      userId: session.user.id,
      userName: actorName,
      userEmail: session.user.email,
      actionExecuted: 'FLAG_EMIT_INVOICE',
      previousValue: {
        emitInvoice: charge.emit_invoice,
        invoiceTodoId: charge.invoice_todo_id,
      },
      newValue: {
        emitInvoice,
        invoiceTodoId,
      },
      sourceIp,
    });

    const response = NextResponse.json({ charge: updated, invoiceTodoId });
    if (session.refreshed) {
      setSessionCookies(response, req, session.accessToken, session.refreshToken);
    }
    return response;
  }

  if (action === 'mark_invoice_issued') {
    const invoiceIssued = Boolean(body.invoiceIssued);
    const { data: updated, error: updErr } = await supabase
      .from('financial_charges')
      .update({
        invoice_issued: invoiceIssued,
        ...(invoiceIssued ? { emit_invoice: true } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq('id', chargeId)
      .eq('organization_id', context.organization.id)
      .select('*')
      .single();

    if (updErr || !updated) {
      return NextResponse.json(
        { error: 'Não foi possível atualizar o status da nota fiscal.' },
        { status: 502 }
      );
    }

    if (invoiceIssued && typeof charge.invoice_todo_id === 'number') {
      try {
        await supabase
          .from('todos')
          .update({ is_complete: true })
          .eq('id', charge.invoice_todo_id);
      } catch {
        // Ignore if todo belongs to another professional under user-scoped RLS
      }
    }

    await recordFinancialAuditEvent(supabase, {
      organizationId: context.organization.id,
      chargeId,
      patientId: charge.patient_id as string,
      userId: session.user.id,
      userName: actorName,
      userEmail: session.user.email,
      actionExecuted: 'MARK_INVOICE_ISSUED',
      previousValue: { invoiceIssued: charge.invoice_issued },
      newValue: { invoiceIssued },
      sourceIp,
    });

    const response = NextResponse.json({ charge: updated });
    if (session.refreshed) {
      setSessionCookies(response, req, session.accessToken, session.refreshToken);
    }
    return response;
  }

  if (action === 'cancel_charge') {
    if (charge.status === 'canceled') {
      return NextResponse.json(
        { error: 'Esta cobrança já está cancelada.' },
        { status: 400 }
      );
    }

    if (((charge.paid_amount_cents as number) ?? 0) > 0) {
      return NextResponse.json(
        {
          error:
            'Existem pagamentos confirmados nesta cobrança. Estorne os recebimentos antes de cancelar.',
        },
        { status: 400 }
      );
    }

    const justification = cleanOptionalText(body.justification, 500);
    if (!justification || justification.length < 5) {
      return NextResponse.json(
        {
          error:
            'Informe uma justificativa com pelo menos 5 caracteres para cancelar a cobrança.',
        },
        { status: 400 }
      );
    }

    const { data: updated, error: updErr } = await supabase
      .from('financial_charges')
      .update({
        status: 'canceled',
        canceled_at: new Date().toISOString(),
        canceled_reason: justification,
        updated_at: new Date().toISOString(),
      })
      .eq('id', chargeId)
      .eq('organization_id', context.organization.id)
      .select('*')
      .single();

    if (updErr || !updated) {
      return NextResponse.json(
        { error: 'Não foi possível cancelar a cobrança.' },
        { status: 502 }
      );
    }

    await recordFinancialAuditEvent(supabase, {
      organizationId: context.organization.id,
      chargeId,
      patientId: charge.patient_id as string,
      userId: session.user.id,
      userName: actorName,
      userEmail: session.user.email,
      actionExecuted: 'CANCEL_CHARGE',
      previousValue: {
        status: charge.status,
        nominalAmountCents: charge.nominal_amount_cents,
      },
      newValue: {
        status: 'canceled',
      },
      justification,
      sourceIp,
    });

    const response = NextResponse.json({ charge: updated });
    if (session.refreshed) {
      setSessionCookies(response, req, session.accessToken, session.refreshToken);
    }
    return response;
  }

  return NextResponse.json(
    { error: 'Ação financeira inválida.' },
    { status: 400 }
  );
}
