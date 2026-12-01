'use client';

import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  FileText,
  RotateCcw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';

import {
  PAYMENT_METHOD_META,
  formatBrlFromCents,
  parseCurrencyToCents,
} from '@/lib/financeiro/server';
import type {
  FinancialChargeRecord,
  FinancialPaymentRecord,
  FinancialPaymentSettings,
  FinancialPriceItem,
  PaymentMethod,
} from '@/types/financeiro';

export type PaymentModalMode =
  | { type: 'settle'; charge: FinancialChargeRecord }
  | { type: 'edit_charge'; charge: FinancialChargeRecord }
  | {
      type: 'refund';
      charge: FinancialChargeRecord;
      payment: FinancialPaymentRecord;
    }
  | { type: 'cancel_charge'; charge: FinancialChargeRecord };

interface PaymentModalProps {
  mode: PaymentModalMode;
  paymentSettings: FinancialPaymentSettings;
  priceItems?: FinancialPriceItem[];
  onClose: () => void;
  onSaved: (message: string) => Promise<void>;
}

function centsToInput(cents: number): string {
  return (cents / 100).toFixed(2).replace('.', ',');
}

function getTodayYmd(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function PaymentModal({
  mode,
  paymentSettings,
  priceItems = [],
  onClose,
  onSaved,
}: PaymentModalProps) {
  const charge = mode.charge;
  const acceptedMethods = paymentSettings.accepted_methods;

  const linkedPriceItem = useMemo(() => {
    if (charge.price_item_id) {
      const exact = priceItems.find((p) => p.id === charge.price_item_id);
      if (exact) return exact;
    }
    if (charge.service_id) {
      return (
        priceItems.find(
          (p) =>
            p.service_id === charge.service_id &&
            p.billing_origin === charge.billing_origin &&
            p.is_active
        ) ??
        priceItems.find(
          (p) => p.service_id === charge.service_id && p.is_active
        ) ??
        null
      );
    }
    return null;
  }, [
    charge.billing_origin,
    charge.price_item_id,
    charge.service_id,
    priceItems,
  ]);

  const methodPricesCents = useMemo(
    () => linkedPriceItem?.method_prices_cents ?? {},
    [linkedPriceItem]
  );

  const initialMethod: PaymentMethod = acceptedMethods[0] ?? 'pix';
  const initialMethodOverride =
    charge.paid_amount_cents === 0 ? methodPricesCents[initialMethod] : undefined;

  const startingNominalCents =
    initialMethodOverride !== undefined
      ? initialMethodOverride
      : charge.nominal_amount_cents > 0
        ? charge.nominal_amount_cents
        : linkedPriceItem?.nominal_amount_cents ?? 18000;

  const startingOpenCents =
    initialMethodOverride !== undefined
      ? Math.max(initialMethodOverride - charge.discount_amount_cents, 0)
      : charge.open_balance_cents > 0
        ? charge.open_balance_cents
        : startingNominalCents;

  // Settle state
  const [initialNominalText, setInitialNominalText] = useState(
    centsToInput(startingNominalCents)
  );
  const [amountText, setAmountText] = useState(
    centsToInput(startingOpenCents)
  );
  const [amountManuallyEdited, setAmountManuallyEdited] = useState(false);
  const [paidAt, setPaidAt] = useState(getTodayYmd());
  const [paymentMethod, setPaymentMethod] =
    useState<PaymentMethod>(initialMethod);
  const [notes, setNotes] = useState('');
  const [emitInvoice, setEmitInvoice] = useState(
    charge.emit_invoice || paymentSettings.default_emit_invoice
  );

  // Edit charge state
  const [editNominalText, setEditNominalText] = useState(
    centsToInput(charge.nominal_amount_cents)
  );
  const [editCopayText, setEditCopayText] = useState(
    centsToInput(charge.copay_amount_cents)
  );
  const [editGuideCode, setEditGuideCode] = useState(
    charge.insurance_guide_code ?? ''
  );
  const [editDiscountText, setEditDiscountText] = useState(
    centsToInput(charge.discount_amount_cents)
  );
  const [editDiscountReason, setEditDiscountReason] = useState(
    charge.discount_reason ?? ''
  );
  const [editJustification, setEditJustification] = useState('');

  // Refund / cancel state
  const [justificationText, setJustificationText] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedMethodNominal =
    charge.paid_amount_cents === 0 ? methodPricesCents[paymentMethod] : undefined;

  function handleSelectPaymentMethod(nextMethod: PaymentMethod) {
    setPaymentMethod(nextMethod);
    if (charge.paid_amount_cents !== 0) return;

    const methodCents = methodPricesCents[nextMethod];
    const baseNominal =
      charge.nominal_amount_cents > 0
        ? charge.nominal_amount_cents
        : linkedPriceItem?.nominal_amount_cents;

    if (charge.nominal_amount_cents === 0 && methodCents !== undefined) {
      setInitialNominalText(centsToInput(methodCents));
    } else if (
      charge.nominal_amount_cents === 0 &&
      baseNominal !== undefined
    ) {
      setInitialNominalText(centsToInput(baseNominal));
    }

    if (!amountManuallyEdited) {
      if (methodCents !== undefined) {
        const nextNet = Math.max(methodCents - charge.discount_amount_cents, 0);
        setAmountText(centsToInput(nextNet));
      } else if (charge.open_balance_cents > 0) {
        setAmountText(centsToInput(charge.open_balance_cents));
      } else if (baseNominal !== undefined) {
        setAmountText(centsToInput(baseNominal));
      }
    }
  }

  async function handleSettleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const parsedAmount = parseCurrencyToCents(amountText);
    if (parsedAmount === null || parsedAmount <= 0) {
      setError('Informe um valor recebido maior que zero.');
      return;
    }

    const parsedInitNominal =
      charge.nominal_amount_cents === 0
        ? parseCurrencyToCents(initialNominalText)
        : undefined;

    if (
      charge.nominal_amount_cents === 0 &&
      (parsedInitNominal === null ||
        parsedInitNominal === undefined ||
        parsedInitNominal < parsedAmount)
    ) {
      setError(
        'O valor previsto da sessão deve ser maior ou igual ao valor recebido.'
      );
      return;
    }

    const adjustedNominalCents =
      charge.paid_amount_cents === 0 &&
      charge.nominal_amount_cents > 0 &&
      selectedMethodNominal !== undefined &&
      selectedMethodNominal !== charge.nominal_amount_cents
        ? selectedMethodNominal
        : undefined;

    setSubmitting(true);
    try {
      const res = await fetch('/api/financeiro/payments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chargeId: charge.id,
          amountCents: parsedAmount,
          initialNominalCents: parsedInitNominal,
          adjustedNominalCents,
          paidAt,
          paymentMethod,
          notes: notes.trim() || null,
          emitInvoice,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Não foi possível registrar a baixa.');
        return;
      }

      const todoSuffix = data.invoiceTodoId
        ? ' Tarefa "Emitir Nota" adicionada automaticamente ao Todo.'
        : '';
      await onSaved(`Recebimento confirmado.${todoSuffix}`);
      onClose();
    } catch {
      setError('Falha de conexão ao confirmar pagamento.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleEditChargeSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const nextNominal = parseCurrencyToCents(editNominalText);
    const nextCopay = parseCurrencyToCents(editCopayText) ?? 0;
    const nextDiscount = parseCurrencyToCents(editDiscountText) ?? 0;

    if (nextNominal === null) {
      setError('Informe um valor previsto válido.');
      return;
    }
    if (nextDiscount > nextNominal) {
      setError('O desconto não pode superar o valor previsto.');
      return;
    }
    if (nextDiscount > 0 && editDiscountReason.trim().length < 3) {
      setError('Informe a justificativa do desconto.');
      return;
    }

    setSubmitting(true);
    try {
      const amountsChanged =
        nextNominal !== charge.nominal_amount_cents ||
        nextCopay !== charge.copay_amount_cents ||
        editGuideCode.trim() !== (charge.insurance_guide_code ?? '');

      if (amountsChanged) {
        const res = await fetch(`/api/financeiro/charges/${charge.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'update_amounts',
            nominalAmountCents: nextNominal,
            copayAmountCents: nextCopay,
            insuranceGuideCode: editGuideCode.trim() || null,
            justification: editJustification.trim() || null,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setError(data.error ?? 'Erro ao atualizar valor previsto.');
          return;
        }
      }

      const discountChanged =
        nextDiscount !== charge.discount_amount_cents ||
        editDiscountReason.trim() !== (charge.discount_reason ?? '');

      if (discountChanged) {
        const res = await fetch(`/api/financeiro/charges/${charge.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'apply_discount',
            discountAmountCents: nextDiscount,
            discountReason:
              nextDiscount > 0 ? editDiscountReason.trim() : null,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setError(data.error ?? 'Erro ao atualizar desconto.');
          return;
        }
      }

      await onSaved('Valores da cobrança atualizados com registro em auditoria.');
      onClose();
    } catch {
      setError('Falha de conexão ao salvar ajustes.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRefundSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (mode.type !== 'refund') return;
    setError(null);

    if (justificationText.trim().length < 5) {
      setError('Informe uma justificativa com pelo menos 5 caracteres.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/financeiro/payments', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'refund',
          paymentId: mode.payment.id,
          refundReason: justificationText.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Não foi possível estornar o recebimento.');
        return;
      }

      await onSaved('Recebimento estornado com sucesso e registrado em auditoria.');
      onClose();
    } catch {
      setError('Falha de conexão ao registrar estorno.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCancelChargeSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (justificationText.trim().length < 5) {
      setError('Informe uma justificativa com pelo menos 5 caracteres.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`/api/financeiro/charges/${charge.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'cancel_charge',
          justification: justificationText.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Não foi possível cancelar a cobrança.');
        return;
      }

      await onSaved('Cobrança cancelada e registrada na trilha de auditoria.');
      onClose();
    } catch {
      setError('Falha de conexão ao cancelar cobrança.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
    >
      <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div
              className={`flex h-9 w-9 items-center justify-center rounded-lg border ${
                mode.type === 'refund' || mode.type === 'cancel_charge'
                  ? 'border-red-200 bg-red-50 text-red-700'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-700'
              }`}
            >
              {mode.type === 'settle' && <Banknote className="h-4 w-4" />}
              {mode.type === 'edit_charge' && (
                <SlidersHorizontal className="h-4 w-4" />
              )}
              {mode.type === 'refund' && <RotateCcw className="h-4 w-4" />}
              {mode.type === 'cancel_charge' && (
                <AlertTriangle className="h-4 w-4" />
              )}
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {mode.type === 'settle' && 'Dar Baixa / Registrar Recebimento'}
                {mode.type === 'edit_charge' &&
                  'Ajustar Valor Previsto e Desconto'}
                {mode.type === 'refund' && 'Estornar Recebimento Confirmado'}
                {mode.type === 'cancel_charge' && 'Cancelar Cobrança'}
              </h2>
              <p className="text-xs text-slate-500">
                {charge.patient_name} · {charge.description}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {mode.type === 'settle' && (
          <form onSubmit={handleSettleSubmit} className="space-y-4 p-5">
            <div className="grid grid-cols-2 gap-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-4">
              <div>
                <span className="block text-[11px] text-slate-500">
                  Previsto
                </span>
                <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                  {formatBrlFromCents(charge.nominal_amount_cents)}
                </span>
              </div>
              <div>
                <span className="block text-[11px] text-slate-500">
                  Desconto
                </span>
                <span className="font-mono text-sm font-semibold text-slate-700 tabular-nums">
                  {formatBrlFromCents(charge.discount_amount_cents)}
                </span>
              </div>
              <div>
                <span className="block text-[11px] text-slate-500">
                  Recebido
                </span>
                <span className="font-mono text-sm font-semibold text-emerald-700 tabular-nums">
                  {formatBrlFromCents(charge.paid_amount_cents)}
                </span>
              </div>
              <div>
                <span className="block text-[11px] text-slate-500">
                  Saldo em Aberto
                </span>
                <span className="font-mono text-sm font-bold text-amber-700 tabular-nums">
                  {formatBrlFromCents(charge.open_balance_cents)}
                </span>
              </div>
            </div>

            {charge.nominal_amount_cents === 0 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
                <label
                  htmlFor="settle-init-nominal"
                  className="block text-xs font-semibold text-amber-900"
                >
                  Definir Valor Previsto da Sessão (R$) *
                </label>
                <p className="mt-0.5 text-[11px] text-amber-800">
                  Esta sessão realizada veio da agenda sem tabela de preço vinculada. Informe o valor previsto para registrar a baixa corretamente.
                </p>
                <input
                  id="settle-init-nominal"
                  type="text"
                  required
                  value={initialNominalText}
                  onChange={(e) => {
                    setInitialNominalText(e.target.value);
                    setAmountText(e.target.value);
                  }}
                  className="mt-2 h-9 w-44 rounded-lg border border-amber-300 bg-white px-3 font-mono text-sm font-semibold tabular-nums text-slate-900 outline-none focus:border-emerald-600"
                />
              </div>
            )}

            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div>
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="settle-amount"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Valor Recebido (R$) *
                  </label>
                  {charge.open_balance_cents > 0 && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setAmountText(
                            centsToInput(Math.round(charge.open_balance_cents / 2))
                          )
                        }
                        className="cursor-pointer text-[11px] font-medium text-slate-600 underline hover:text-slate-900"
                      >
                        50% parcial
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setAmountText(centsToInput(charge.open_balance_cents))
                        }
                        className="cursor-pointer text-[11px] font-semibold text-emerald-700 underline hover:text-emerald-800"
                      >
                        Integral
                      </button>
                    </div>
                  )}
                </div>
                <input
                  id="settle-amount"
                  type="text"
                  required
                  value={amountText}
                  onChange={(e) => {
                    setAmountManuallyEdited(true);
                    setAmountText(e.target.value);
                  }}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm font-bold tabular-nums text-slate-900 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20"
                />
              </div>

              <div>
                <label
                  htmlFor="settle-date"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Data do Pagamento *
                </label>
                <input
                  id="settle-date"
                  type="date"
                  required
                  value={paidAt}
                  onChange={(e) => setPaidAt(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm tabular-nums text-slate-900 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20"
                />
              </div>
            </div>

            <div>
              <span className="block text-xs font-semibold text-slate-700">
                Forma de Pagamento *
              </span>
              <div className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {acceptedMethods.map((method) => {
                  const selected = paymentMethod === method;
                  const methodPrice = methodPricesCents[method];
                  return (
                    <button
                      key={method}
                      type="button"
                      onClick={() => handleSelectPaymentMethod(method)}
                      className={`flex min-h-9 cursor-pointer items-center justify-between gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                        selected
                          ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span>{PAYMENT_METHOD_META[method].shortLabel}</span>
                      {methodPrice !== undefined && (
                        <span className="font-mono text-[11px] tabular-nums opacity-85">
                          {formatBrlFromCents(methodPrice)}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label
                htmlFor="settle-notes"
                className="block text-xs font-semibold text-slate-700"
              >
                Observação (opcional)
              </label>
              <input
                id="settle-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ex.: Comprovante Pix enviado pelo paciente"
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-600"
              />
            </div>

            <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
              <input
                type="checkbox"
                checked={emitInvoice}
                onChange={(e) => setEmitInvoice(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
              />
              <span>
                <span className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
                  <FileText className="h-3.5 w-3.5 text-emerald-600" />
                  Emitir Nota
                </span>
                <span className="block text-xs text-slate-500">
                  Cria automaticamente um lembrete na lista de afazeres (Todo) para emissão da nota fiscal.
                </span>
              </span>
            </label>

            {error && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
              >
                {error}
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={onClose}
                className="h-10 cursor-pointer rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                {submitting ? 'Confirmando...' : 'Confirmar recebimento'}
              </button>
            </div>
          </form>
        )}

        {mode.type === 'edit_charge' && (
          <form onSubmit={handleEditChargeSubmit} className="space-y-4 p-5">
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="edit-nominal"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Valor Previsto (R$) *
                </label>
                <input
                  id="edit-nominal"
                  type="text"
                  required
                  value={editNominalText}
                  onChange={(e) => setEditNominalText(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm font-semibold tabular-nums text-slate-900 outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label
                  htmlFor="edit-discount"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Desconto (R$)
                </label>
                <input
                  id="edit-discount"
                  type="text"
                  value={editDiscountText}
                  onChange={(e) => setEditDiscountText(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm tabular-nums text-slate-900 outline-none focus:border-emerald-600"
                />
              </div>
            </div>

            {charge.billing_origin === 'insurance' && (
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="edit-guide"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Nº da Guia
                  </label>
                  <input
                    id="edit-guide"
                    type="text"
                    value={editGuideCode}
                    onChange={(e) => setEditGuideCode(e.target.value)}
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm text-slate-900 outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label
                    htmlFor="edit-copay"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Copagamento (R$)
                  </label>
                  <input
                    id="edit-copay"
                    type="text"
                    value={editCopayText}
                    onChange={(e) => setEditCopayText(e.target.value)}
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm tabular-nums text-slate-900 outline-none focus:border-emerald-600"
                  />
                </div>
              </div>
            )}

            <div>
              <label
                htmlFor="edit-discount-reason"
                className="block text-xs font-semibold text-slate-700"
              >
                Justificativa do desconto (obrigatória se houver desconto)
              </label>
              <input
                id="edit-discount-reason"
                type="text"
                value={editDiscountReason}
                onChange={(e) => setEditDiscountReason(e.target.value)}
                placeholder="Ex.: Cortesia ou desconto de pacote"
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-600"
              />
            </div>

            <div>
              <label
                htmlFor="edit-just"
                className="block text-xs font-semibold text-slate-700"
              >
                Observação de auditoria (opcional)
              </label>
              <input
                id="edit-just"
                type="text"
                value={editJustification}
                onChange={(e) => setEditJustification(e.target.value)}
                placeholder="Ex.: Correção de tabela do convênio"
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-600"
              />
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
              >
                {error}
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={onClose}
                className="h-10 cursor-pointer rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="h-10 cursor-pointer rounded-lg bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                {submitting ? 'Salvando...' : 'Salvar ajustes'}
              </button>
            </div>
          </form>
        )}

        {mode.type === 'refund' && (
          <form onSubmit={handleRefundSubmit} className="space-y-4 p-5">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-sm text-slate-700">
              <p className="font-semibold text-slate-900">
                Recebimento imutável de{' '}
                <span className="font-mono tabular-nums">
                  {formatBrlFromCents(mode.payment.amount_cents)}
                </span>{' '}
                via {PAYMENT_METHOD_META[mode.payment.payment_method].label}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Pago em{' '}
                <span className="font-mono tabular-nums">
                  {mode.payment.paid_at}
                </span>{' '}
                · Responsável: {mode.payment.responsible_name}
              </p>
              <p className="mt-2 text-xs text-slate-600">
                Por segurança e auditoria, pagamentos confirmados não são apagados. O estorno mantém o registro original e restaura o saldo em aberto da cobrança.
              </p>
            </div>

            <div>
              <label
                htmlFor="refund-reason"
                className="block text-xs font-semibold text-slate-700"
              >
                Justificativa obrigatória do estorno *
              </label>
              <textarea
                id="refund-reason"
                rows={3}
                required
                value={justificationText}
                onChange={(e) => setJustificationText(e.target.value)}
                placeholder="Ex.: Lançamento em duplicidade ou devolução acordada com o paciente"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-red-500"
              />
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
              >
                {error}
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={onClose}
                className="h-10 cursor-pointer rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Voltar
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
              >
                <RotateCcw className="h-4 w-4" />
                {submitting ? 'Estornando...' : 'Confirmar estorno'}
              </button>
            </div>
          </form>
        )}

        {mode.type === 'cancel_charge' && (
          <form onSubmit={handleCancelChargeSubmit} className="space-y-4 p-5">
            <div className="rounded-lg border border-red-200 bg-red-50 p-3.5 text-xs text-red-800">
              O cancelamento remove a cobrança do saldo a receber, preservando todo o histórico na trilha de auditoria.
            </div>

            <div>
              <label
                htmlFor="cancel-reason"
                className="block text-xs font-semibold text-slate-700"
              >
                Justificativa obrigatória do cancelamento *
              </label>
              <textarea
                id="cancel-reason"
                rows={3}
                required
                value={justificationText}
                onChange={(e) => setJustificationText(e.target.value)}
                placeholder="Ex.: Sessão cobrada dentro de pacote mensal já faturado"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-red-500"
              />
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
              >
                {error}
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={onClose}
                className="h-10 cursor-pointer rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Voltar
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="h-10 cursor-pointer rounded-lg bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
              >
                {submitting ? 'Cancelando...' : 'Confirmar cancelamento'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
