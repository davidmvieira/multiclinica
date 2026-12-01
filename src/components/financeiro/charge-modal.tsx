'use client';

import { FileText, Package, Plus, Receipt, X } from 'lucide-react';
import { useMemo, useState } from 'react';

import {
  BILLING_ORIGIN_META,
  PAYMENT_METHOD_META,
  formatBrlFromCents,
  parseCurrencyToCents,
} from '@/lib/financeiro/server';
import type {
  BillingOrigin,
  FinanceOptionAppointment,
  FinanceOptionPatient,
  FinanceOptionProfessional,
  FinanceOptionService,
  FinancialInsurance,
  FinancialPaymentSettings,
  FinancialPriceItem,
  PaymentMethod,
} from '@/types/financeiro';

interface ChargeModalProps {
  patients: FinanceOptionPatient[];
  professionals: FinanceOptionProfessional[];
  services: FinanceOptionService[];
  insurances: FinancialInsurance[];
  priceItems: FinancialPriceItem[];
  availableAppointments: FinanceOptionAppointment[];
  paymentSettings: FinancialPaymentSettings;
  defaultPatientId?: string;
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

export default function ChargeModal({
  patients,
  professionals,
  services,
  insurances,
  priceItems,
  availableAppointments,
  paymentSettings,
  defaultPatientId,
  onClose,
  onSaved,
}: ChargeModalProps) {
  const activeInsurances = useMemo(
    () => insurances.filter((i) => i.is_active),
    [insurances]
  );
  const activePrices = useMemo(
    () => priceItems.filter((p) => p.is_active),
    [priceItems]
  );
  const activeServices = useMemo(
    () => services.filter((s) => s.is_active !== false),
    [services]
  );

  const [patientId, setPatientId] = useState(
    defaultPatientId || patients[0]?.id || ''
  );
  const [appointmentId, setAppointmentId] = useState('');
  const [professionalId, setProfessionalId] = useState(
    professionals[0]?.id || ''
  );
  const [serviceId, setServiceId] = useState('');
  const [billingOrigin, setBillingOrigin] =
    useState<BillingOrigin>('particular_single');
  const [priceItemId, setPriceItemId] = useState('');
  const [insuranceId, setInsuranceId] = useState(activeInsurances[0]?.id || '');
  const [insuranceGuideCode, setInsuranceGuideCode] = useState('');
  const [packageSessionsCount, setPackageSessionsCount] = useState(10);
  const [description, setDescription] = useState('Sessão de Fisioterapia');
  const [nominalText, setNominalText] = useState('180,00');
  const [copayText, setCopayText] = useState('0,00');
  const [discountText, setDiscountText] = useState('0,00');
  const [discountReason, setDiscountReason] = useState('');
  const [serviceDate, setServiceDate] = useState(getTodayYmd());
  const [dueDate, setDueDate] = useState(getTodayYmd());
  const [emitInvoice, setEmitInvoice] = useState(
    paymentSettings.default_emit_invoice
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const patientAppointments = useMemo(
    () => availableAppointments.filter((a) => a.patient_id === patientId),
    [availableAppointments, patientId]
  );

  const originPrices = useMemo(
    () =>
      activePrices.filter(
        (p) =>
          p.billing_origin === billingOrigin &&
          (!serviceId || !p.service_id || p.service_id === serviceId)
      ),
    [activePrices, billingOrigin, serviceId]
  );

  const selectedPriceItem = useMemo(
    () => activePrices.find((p) => p.id === priceItemId) ?? null,
    [activePrices, priceItemId]
  );

  function applyPriceItem(item: FinancialPriceItem) {
    setPriceItemId(item.id);
    setBillingOrigin(item.billing_origin);
    setDescription(item.name);
    setNominalText(centsToInput(item.nominal_amount_cents));
    setCopayText(centsToInput(item.copay_amount_cents));
    if (item.billing_origin === 'particular_package') {
      setPackageSessionsCount(item.package_sessions_count || 10);
    }
    if (item.billing_origin === 'insurance' && item.insurance_id) {
      setInsuranceId(item.insurance_id);
    }
  }

  function handleSelectService(nextServiceId: string) {
    setServiceId(nextServiceId);
    if (!nextServiceId) {
      setPriceItemId('');
      return;
    }
    const svc = activeServices.find((s) => s.id === nextServiceId);
    const matchingPrices = activePrices.filter(
      (p) => p.service_id === nextServiceId
    );
    const preferredPrice =
      matchingPrices.find((p) => p.billing_origin === billingOrigin) ??
      matchingPrices[0];

    if (preferredPrice) {
      applyPriceItem(preferredPrice);
      return;
    }

    setPriceItemId('');
    if (svc) {
      setDescription(svc.name);
      if (svc.billing_origin) {
        setBillingOrigin(svc.billing_origin);
      }
      if (
        svc.billing_origin === 'particular_package' &&
        svc.package_sessions_count
      ) {
        setPackageSessionsCount(svc.package_sessions_count);
      }
    }
  }

  function handleSelectAppointment(nextApptId: string) {
    setAppointmentId(nextApptId);
    const appt = patientAppointments.find((a) => a.id === nextApptId);
    if (appt) {
      setProfessionalId(appt.professional_id);
      const ymd = appt.starts_at.slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(ymd)) {
        setServiceDate(ymd);
        setDueDate(ymd);
      }
      if (appt.service_id) {
        handleSelectService(appt.service_id);
      }
    }
  }

  function handleSelectOrigin(nextOrigin: BillingOrigin) {
    setBillingOrigin(nextOrigin);
    if (serviceId) {
      const matched = activePrices.find(
        (p) => p.service_id === serviceId && p.billing_origin === nextOrigin
      );
      if (matched) {
        applyPriceItem(matched);
        return;
      }
    }
    setPriceItemId('');
    const svc = activeServices.find((s) => s.id === serviceId);
    if (nextOrigin === 'particular_package') {
      setDescription(
        svc ? `${svc.name} (${packageSessionsCount}x)` : `Pacote de ${packageSessionsCount} sessões`
      );
    } else if (nextOrigin === 'insurance') {
      const ins = activeInsurances.find((i) => i.id === insuranceId);
      if (ins) {
        setNominalText(centsToInput(ins.default_guide_amount_cents));
        setCopayText(centsToInput(ins.default_copay_amount_cents));
        setDescription(
          svc ? `${svc.name} — ${ins.name}` : `Atendimento Convênio — ${ins.name}`
        );
      } else {
        setDescription(svc ? svc.name : 'Atendimento via Convênio');
      }
    } else {
      setDescription(svc ? svc.name : 'Sessão de Fisioterapia');
    }
  }

  function handleSelectPriceItem(nextId: string) {
    setPriceItemId(nextId);
    const item = activePrices.find((p) => p.id === nextId);
    if (!item) return;
    applyPriceItem(item);
  }

  function handleSelectInsurance(nextInsId: string) {
    setInsuranceId(nextInsId);
    const ins = activeInsurances.find((i) => i.id === nextInsId);
    if (ins) {
      setNominalText(centsToInput(ins.default_guide_amount_cents));
      setCopayText(centsToInput(ins.default_copay_amount_cents));
      if (!priceItemId) {
        setDescription(`Atendimento Convênio — ${ins.name}`);
      }
    }
  }

  const nominalCents = parseCurrencyToCents(nominalText) ?? 0;
  const discountCents = parseCurrencyToCents(discountText) ?? 0;
  const expectedCents = Math.max(nominalCents - discountCents, 0);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!patientId) {
      setError('Selecione um paciente.');
      return;
    }

    const parsedNominal = parseCurrencyToCents(nominalText);
    const parsedCopay = parseCurrencyToCents(copayText) ?? 0;
    const parsedDiscount = parseCurrencyToCents(discountText) ?? 0;

    if (parsedNominal === null) {
      setError('Informe um valor previsto válido.');
      return;
    }

    if (parsedDiscount > parsedNominal) {
      setError('O desconto não pode ser maior que o valor previsto.');
      return;
    }

    if (parsedDiscount > 0 && discountReason.trim().length < 3) {
      setError('Informe a justificativa do desconto aplicado.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/financeiro', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          patientId,
          appointmentId: appointmentId || null,
          professionalId: professionalId || null,
          billingOrigin,
          priceItemId: priceItemId || null,
          insuranceId: billingOrigin === 'insurance' ? insuranceId || null : null,
          insuranceGuideCode:
            billingOrigin === 'insurance' ? insuranceGuideCode.trim() : null,
          packageSessionsCount:
            billingOrigin === 'particular_package' ? packageSessionsCount : 1,
          description: description.trim(),
          nominalAmountCents: parsedNominal,
          copayAmountCents: billingOrigin === 'insurance' ? parsedCopay : 0,
          discountAmountCents: parsedDiscount,
          discountReason: parsedDiscount > 0 ? discountReason.trim() : null,
          serviceDate,
          dueDate,
          emitInvoice,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Não foi possível lançar a cobrança.');
        return;
      }

      const todoHint = data.invoiceTodoId
        ? ' Lembrete de nota fiscal adicionado à lista de tarefas (Todo).'
        : '';
      await onSaved(`Cobrança registrada com sucesso.${todoHint}`);
      onClose();
    } catch {
      setError('Falha de conexão ao salvar cobrança.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="charge-modal-title"
    >
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700">
              <Receipt className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="charge-modal-title"
                className="text-base font-bold text-slate-900"
              >
                Lançar Cobrança ou Pacote
              </h2>
              <p className="text-xs text-slate-500">
                Separação clara entre valor previsto, desconto e recebimento.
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

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label
                htmlFor="charge-patient"
                className="block text-xs font-semibold text-slate-700"
              >
                Paciente *
              </label>
              <select
                id="charge-patient"
                value={patientId}
                onChange={(e) => {
                  setPatientId(e.target.value);
                  setAppointmentId('');
                }}
                required
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20"
              >
                <option value="">Selecione...</option>
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="charge-professional"
                className="block text-xs font-semibold text-slate-700"
              >
                Profissional responsável
              </label>
              <select
                id="charge-professional"
                value={professionalId}
                onChange={(e) => setProfessionalId(e.target.value)}
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20"
              >
                <option value="">Não vinculado</option>
                {professionals.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {patientAppointments.length > 0 && (
            <div>
              <label
                htmlFor="charge-appt"
                className="block text-xs font-semibold text-slate-700"
              >
                Vincular a sessão da agenda (opcional)
              </label>
              <select
                id="charge-appt"
                value={appointmentId}
                onChange={(e) => handleSelectAppointment(e.target.value)}
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20"
              >
                <option value="">Cobrança avulsa / sem vínculo</option>
                {patientAppointments.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.starts_at.slice(0, 16).replace('T', ' ')} ·{' '}
                    {a.professional_name} ({a.status})
                  </option>
                ))}
              </select>
            </div>
          )}

          {activeServices.length > 0 && (
            <div>
              <label
                htmlFor="charge-service-type"
                className="block text-xs font-semibold text-slate-700"
              >
                Tipo de Atendimento (Configurações)
              </label>
              <select
                id="charge-service-type"
                value={serviceId}
                onChange={(e) => handleSelectService(e.target.value)}
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20"
              >
                <option value="">Selecionar tipo configurado (opcional)</option>
                {activeServices.map((svc) => {
                  const basePrice = activePrices.find(
                    (p) => p.service_id === svc.id
                  );
                  return (
                    <option key={svc.id} value={svc.id}>
                      {svc.name} ({svc.duration_minutes} min)
                      {basePrice
                        ? ` — ${formatBrlFromCents(basePrice.nominal_amount_cents)}`
                        : ''}
                    </option>
                  );
                })}
              </select>
            </div>
          )}

          <div>
            <span className="block text-xs font-semibold text-slate-700">
              Tipo de origem de pagamento *
            </span>
            <div className="mt-1.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
              {(
                [
                  'particular_single',
                  'particular_package',
                  'insurance',
                ] as BillingOrigin[]
              ).map((origin) => {
                const selected = billingOrigin === origin;
                return (
                  <button
                    key={origin}
                    type="button"
                    onClick={() => handleSelectOrigin(origin)}
                    className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                      selected
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {origin === 'particular_package' && (
                      <Package className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span className="truncate">
                      {BILLING_ORIGIN_META[origin].shortLabel}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {originPrices.length > 0 && (
            <div>
              <label
                htmlFor="charge-price-preset"
                className="block text-xs font-semibold text-slate-700"
              >
                Puxar da Tabela de Valores (opcional)
              </label>
              <select
                id="charge-price-preset"
                value={priceItemId}
                onChange={(e) => handleSelectPriceItem(e.target.value)}
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20"
              >
                <option value="">Preencher manualmente</option>
                {originPrices.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} — {formatBrlFromCents(item.nominal_amount_cents)}
                    {item.insurance_name ? ` (${item.insurance_name})` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          {selectedPriceItem?.method_prices_cents &&
            Object.keys(selectedPriceItem.method_prices_cents).length > 0 && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
                <span className="font-semibold text-slate-800">
                  Valores configurados por modalidade na baixa:
                </span>{' '}
                <span className="font-mono tabular-nums">
                  {(
                    Object.entries(selectedPriceItem.method_prices_cents) as [
                      PaymentMethod,
                      number,
                    ][]
                  )
                    .map(
                      ([method, cents]) =>
                        `${PAYMENT_METHOD_META[method].shortLabel} ${formatBrlFromCents(cents)}`
                    )
                    .join(' · ')}
                </span>
              </div>
            )}

          {billingOrigin === 'insurance' && (
            <div className="grid grid-cols-1 gap-3.5 rounded-lg border border-slate-200 bg-slate-50 p-3.5 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="charge-insurance"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Convênio / Operadora
                </label>
                <select
                  id="charge-insurance"
                  value={insuranceId}
                  onChange={(e) => handleSelectInsurance(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-900 outline-none focus:border-emerald-600"
                >
                  <option value="">Selecione...</option>
                  {activeInsurances.map((ins) => (
                    <option key={ins.id} value={ins.id}>
                      {ins.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="charge-guide"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Nº da Guia
                </label>
                <input
                  id="charge-guide"
                  type="text"
                  value={insuranceGuideCode}
                  onChange={(e) => setInsuranceGuideCode(e.target.value)}
                  placeholder="Ex.: GUIA-98421"
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-sm text-slate-900 outline-none focus:border-emerald-600"
                />
              </div>
              <div>
                <label
                  htmlFor="charge-copay"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Copagamento (R$)
                </label>
                <input
                  id="charge-copay"
                  type="text"
                  value={copayText}
                  onChange={(e) => setCopayText(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-sm tabular-nums text-slate-900 outline-none focus:border-emerald-600"
                />
              </div>
            </div>
          )}

          {billingOrigin === 'particular_package' && (
            <div className="grid grid-cols-1 gap-3.5 rounded-lg border border-slate-200 bg-slate-50 p-3.5 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="charge-pkg-sessions"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Quantidade de sessões do pacote (N)
                </label>
                <input
                  id="charge-pkg-sessions"
                  type="number"
                  min={1}
                  max={200}
                  value={packageSessionsCount}
                  onChange={(e) =>
                    setPackageSessionsCount(
                      Math.max(1, Math.min(200, Number(e.target.value) || 1))
                    )
                  }
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm tabular-nums text-slate-900 outline-none focus:border-emerald-600"
                />
              </div>
              <div className="flex items-end pb-1 text-xs text-slate-600">
                Valor médio por sessão:{' '}
                <span className="ml-1.5 font-mono font-semibold text-slate-900 tabular-nums">
                  {formatBrlFromCents(
                    Math.round(expectedCents / Math.max(packageSessionsCount, 1))
                  )}
                </span>
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="charge-desc"
              className="block text-xs font-semibold text-slate-700"
            >
              Descrição *
            </label>
            <input
              id="charge-desc"
              type="text"
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={200}
              placeholder="Ex.: Sessão de Fisioterapia Ortopédica"
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20"
            />
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-4">
            <div>
              <label
                htmlFor="charge-nominal"
                className="block text-xs font-semibold text-slate-700"
              >
                Valor Previsto (R$) *
              </label>
              <input
                id="charge-nominal"
                type="text"
                required
                value={nominalText}
                onChange={(e) => setNominalText(e.target.value)}
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm font-semibold tabular-nums text-slate-900 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20"
              />
            </div>

            <div>
              <label
                htmlFor="charge-discount"
                className="block text-xs font-semibold text-slate-700"
              >
                Desconto (R$)
              </label>
              <input
                id="charge-discount"
                type="text"
                value={discountText}
                onChange={(e) => setDiscountText(e.target.value)}
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm tabular-nums text-slate-900 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20"
              />
            </div>

            <div>
              <label
                htmlFor="charge-service-date"
                className="block text-xs font-semibold text-slate-700"
              >
                Data referência
              </label>
              <input
                id="charge-service-date"
                type="date"
                value={serviceDate}
                onChange={(e) => setServiceDate(e.target.value)}
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-xs tabular-nums text-slate-900 outline-none focus:border-emerald-600"
              />
            </div>

            <div>
              <label
                htmlFor="charge-due-date"
                className="block text-xs font-semibold text-slate-700"
              >
                Vencimento
              </label>
              <input
                id="charge-due-date"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-xs tabular-nums text-slate-900 outline-none focus:border-emerald-600"
              />
            </div>
          </div>

          {discountCents > 0 && (
            <div>
              <label
                htmlFor="charge-discount-reason"
                className="block text-xs font-semibold text-slate-700"
              >
                Justificativa do desconto *
              </label>
              <input
                id="charge-discount-reason"
                type="text"
                required
                value={discountReason}
                onChange={(e) => setDiscountReason(e.target.value)}
                placeholder="Ex.: Desconto combinado para pagamento antecipado"
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-600"
              />
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
            <label className="flex cursor-pointer items-start gap-2.5">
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
                  Cria automaticamente um lembrete na lista de tarefas (Todo) para emissão da nota fiscal.
                </span>
              </span>
            </label>

            <div className="text-right">
              <span className="block text-[11px] font-medium uppercase tracking-wider text-slate-500">
                Líquido previsto
              </span>
              <span className="font-mono text-lg font-bold text-slate-900 tabular-nums">
                {formatBrlFromCents(expectedCents)}
              </span>
            </div>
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
              className="h-10 cursor-pointer rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg bg-emerald-600 px-4 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-60"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {submitting ? 'Salvando...' : 'Registrar cobrança'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
