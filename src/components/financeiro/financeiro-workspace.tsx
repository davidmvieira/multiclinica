'use client';

import {
  AlertCircle,
  Archive,
  Banknote,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  CreditCard,
  Database,
  FileText,
  History,
  ListTodo,
  Package,
  Plus,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  XCircle,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';

import AgendaSqlSetup from '@/components/agenda/agenda-sql-setup';
import ChargeModal from '@/components/financeiro/charge-modal';
import PaymentModal, {
  type PaymentModalMode,
} from '@/components/financeiro/payment-modal';
import {
  ALL_PAYMENT_METHODS,
  BILLING_ORIGIN_META,
  FINANCIAL_AUDIT_ACTION_LABELS,
  PAYMENT_METHOD_META,
  formatBrlFromCents,
  parseCurrencyToCents,
} from '@/lib/financeiro/server';
import type {
  BillingOrigin,
  ChargeStatus,
  FinancialChargeRecord,
  FinancialPeriodFilter,
  FinanceiroWorkspacePayload,
  PaymentMethod,
} from '@/types/financeiro';

type WorkspaceTab = 'pendencies' | 'charges' | 'catalog' | 'audit';

const CHARGE_STATUS_BADGE: Record<
  ChargeStatus,
  { label: string; className: string }
> = {
  pending: {
    label: 'Pendente',
    className: 'border-amber-200 bg-amber-50 text-amber-800',
  },
  partial: {
    label: 'Parcial',
    className: 'border-sky-200 bg-sky-50 text-sky-800',
  },
  paid: {
    label: 'Pago',
    className: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  },
  canceled: {
    label: 'Cancelado',
    className: 'border-slate-200 bg-slate-100 text-slate-600',
  },
};

function formatDateBr(ymd: string | null | undefined): string {
  if (!ymd) return '—';
  if (/^\d{4}-\d{2}-\d{2}$/.test(ymd)) {
    return `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}`;
  }
  return ymd;
}

function formatDateTimeUtcBr(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export default function FinanceiroWorkspace() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [tableNotFound, setTableNotFound] = useState(false);
  const [payload, setPayload] = useState<FinanceiroWorkspacePayload | null>(
    null
  );
  const [period, setPeriod] = useState<FinancialPeriodFilter>('month');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedSql, setCopiedSql] = useState(false);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('pendencies');
  const [expandedChargeIds, setExpandedChargeIds] = useState<Set<string>>(
    () => new Set()
  );

  // Filters
  const [search, setSearch] = useState('');
  const [patientFilter, setPatientFilter] = useState('all');
  const [professionalFilter, setProfessionalFilter] = useState('all');
  const [originFilter, setOriginFilter] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ChargeStatus>('all');

  // Modals
  const [chargeModalOpen, setChargeModalOpen] = useState(false);
  const [paymentModal, setPaymentModal] = useState<PaymentModalMode | null>(
    null
  );
  const [busyChargeId, setBusyChargeId] = useState<string | null>(null);
  const [methodPricesMigrationPending, setMethodPricesMigrationPending] =
    useState(false);
  const [copiedSql11, setCopiedSql11] = useState(false);

  // Catalog form states
  const [acceptedMethodsDraft, setAcceptedMethodsDraft] = useState<
    PaymentMethod[]
  >([...ALL_PAYMENT_METHODS]);
  const [defaultEmitInvoiceDraft, setDefaultEmitInvoiceDraft] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  const [insName, setInsName] = useState('');
  const [insAns, setInsAns] = useState('');
  const [insGuideText, setInsGuideText] = useState('90,00');
  const [insCopayText, setInsCopayText] = useState('0,00');
  const [savingIns, setSavingIns] = useState(false);

  // Service-linked price editor state
  const [editingServiceKey, setEditingServiceKey] = useState<string | null>(
    null
  );
  const [editPriceItemId, setEditPriceItemId] = useState<string | null>(null);
  const [editPriceOrigin, setEditPriceOrigin] =
    useState<BillingOrigin>('particular_single');
  const [editPriceInsuranceId, setEditPriceInsuranceId] = useState('');
  const [editPriceSessionsCount, setEditPriceSessionsCount] = useState(10);
  const [editPriceNominalText, setEditPriceNominalText] = useState('50,00');
  const [editPriceCopayText, setEditPriceCopayText] = useState('0,00');
  const [editMethodPricesText, setEditMethodPricesText] = useState<
    Partial<Record<PaymentMethod, string>>
  >({});
  const [editCreateVariation, setEditCreateVariation] = useState(false);
  const [savingPrice, setSavingPrice] = useState(false);

  const loadWorkspace = useCallback(
    async (targetPeriod: FinancialPeriodFilter = period) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/financeiro?period=${encodeURIComponent(targetPeriod)}`,
          { cache: 'no-store' }
        );
        if (res.status === 401) {
          router.replace('/login');
          return;
        }
        const data = await res.json();
        if (res.status === 404 && data.code === 'TABLE_NOT_FOUND') {
          setTableNotFound(true);
          setPayload(null);
          return;
        }
        if (!res.ok) {
          setError(
            data.error ?? 'Não foi possível carregar o módulo financeiro.'
          );
          return;
        }
        const typed = data as FinanceiroWorkspacePayload;
        setTableNotFound(false);
        setPayload(typed);
        setAcceptedMethodsDraft(typed.paymentSettings.accepted_methods);
        setDefaultEmitInvoiceDraft(typed.paymentSettings.default_emit_invoice);
      } catch {
        setError('Falha de conexão ao carregar o financeiro da clínica.');
      } finally {
        setLoading(false);
      }
    },
    [period, router]
  );

  useEffect(() => {
    void loadWorkspace(period);
    const handleOrgChanged = () => {
      setChargeModalOpen(false);
      setPaymentModal(null);
      void loadWorkspace(period);
    };
    window.addEventListener('iatris:org-changed', handleOrgChanged);
    return () => {
      window.removeEventListener('iatris:org-changed', handleOrgChanged);
    };
  }, [loadWorkspace, period]);

  async function handleCopySection10Sql() {
    try {
      const res = await fetch('/api/settings/sql?section=10');
      const data = await res.json();
      if (data.sql) {
        await navigator.clipboard.writeText(data.sql);
        setCopiedSql(true);
        setTimeout(() => setCopiedSql(false), 3000);
      }
    } catch {
      setError('Não foi possível copiar o script de atualização automaticamente.');
    }
  }

  async function handleCopySection11Sql() {
    try {
      const res = await fetch('/api/settings/sql?section=11');
      const data = await res.json();
      if (data.sql) {
        await navigator.clipboard.writeText(data.sql);
        setCopiedSql11(true);
        setTimeout(() => setCopiedSql11(false), 3000);
      }
    } catch {
      setError('Não foi possível copiar o script de atualização automaticamente.');
    }
  }

  function toggleExpanded(id: string) {
    setExpandedChargeIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleToggleEmitInvoice(charge: FinancialChargeRecord) {
    setBusyChargeId(charge.id);
    setError(null);
    try {
      const nextVal = !charge.emit_invoice;
      const res = await fetch(`/api/financeiro/charges/${charge.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'toggle_emit_invoice',
          emitInvoice: nextVal,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Erro ao sinalizar emissão de nota.');
        return;
      }
      if (nextVal && data.invoiceTodoId) {
        setNotice(
          `Nota sinalizada para ${charge.patient_name}. Tarefa adicionada automaticamente à lista de afazeres (Todo).`
        );
      }
      await loadWorkspace(period);
    } catch {
      setError('Falha de conexão ao atualizar nota fiscal.');
    } finally {
      setBusyChargeId(null);
    }
  }

  async function handleMarkInvoiceIssued(charge: FinancialChargeRecord) {
    setBusyChargeId(charge.id);
    setError(null);
    try {
      const nextVal = !charge.invoice_issued;
      const res = await fetch(`/api/financeiro/charges/${charge.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'mark_invoice_issued',
          invoiceIssued: nextVal,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Erro ao atualizar status da nota.');
        return;
      }
      setNotice(
        nextVal
          ? `Nota fiscal de ${charge.patient_name} marcada como emitida.`
          : `Nota fiscal reaberta como pendente.`
      );
      await loadWorkspace(period);
    } catch {
      setError('Falha de conexão ao atualizar status da nota.');
    } finally {
      setBusyChargeId(null);
    }
  }

  async function handleSavePaymentSettings(e: React.FormEvent) {
    e.preventDefault();
    if (acceptedMethodsDraft.length === 0) {
      setError('Selecione ao menos uma forma de pagamento.');
      return;
    }
    setSavingSettings(true);
    setError(null);
    try {
      const res = await fetch('/api/financeiro/catalog', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'payment_settings',
          acceptedMethods: acceptedMethodsDraft,
          defaultEmitInvoice: defaultEmitInvoiceDraft,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Erro ao salvar formas de pagamento.');
        return;
      }
      setNotice('Formas de pagamento aceitas atualizadas.');
      await loadWorkspace(period);
    } catch {
      setError('Falha de conexão ao salvar formas de pagamento.');
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleCreateInsurance(e: React.FormEvent) {
    e.preventDefault();
    const guideCents = parseCurrencyToCents(insGuideText) ?? 0;
    const copayCents = parseCurrencyToCents(insCopayText) ?? 0;
    setSavingIns(true);
    setError(null);
    try {
      const res = await fetch('/api/financeiro/catalog', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'insurance',
          name: insName.trim(),
          ansCode: insAns.trim() || null,
          defaultGuideAmountCents: guideCents,
          defaultCopayAmountCents: copayCents,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Não foi possível cadastrar o convênio.');
        return;
      }
      setInsName('');
      setInsAns('');
      setNotice('Convênio cadastrado com sucesso.');
      await loadWorkspace(period);
    } catch {
      setError('Falha de conexão ao cadastrar convênio.');
    } finally {
      setSavingIns(false);
    }
  }

  function openServicePriceEditor(
    serviceId: string,
    existingItem?: (typeof activePrices)[number] | null,
    createVariation = false
  ) {
    const svc = payload?.services.find((s) => s.id === serviceId);
    setEditingServiceKey(serviceId);
    setEditCreateVariation(createVariation);
    setEditPriceItemId(createVariation ? null : existingItem?.id ?? null);
    setEditPriceOrigin(
      existingItem?.billing_origin ?? svc?.billing_origin ?? 'particular_single'
    );
    setEditPriceInsuranceId(existingItem?.insurance_id ?? '');
    setEditPriceSessionsCount(
      existingItem?.package_sessions_count ?? svc?.package_sessions_count ?? 10
    );
    setEditPriceNominalText(
      existingItem
        ? (existingItem.nominal_amount_cents / 100).toFixed(2).replace('.', ',')
        : '50,00'
    );
    setEditPriceCopayText(
      existingItem
        ? (existingItem.copay_amount_cents / 100).toFixed(2).replace('.', ',')
        : '0,00'
    );
    const nextMethods: Partial<Record<PaymentMethod, string>> = {};
    if (!createVariation && existingItem?.method_prices_cents) {
      for (const [mKey, cents] of Object.entries(
        existingItem.method_prices_cents
      )) {
        if (typeof cents === 'number') {
          nextMethods[mKey as PaymentMethod] = (cents / 100)
            .toFixed(2)
            .replace('.', ',');
        }
      }
    }
    setEditMethodPricesText(nextMethods);
  }

  async function handleSaveServicePrice(e: React.FormEvent, serviceId: string) {
    e.preventDefault();
    const nominalCents = parseCurrencyToCents(editPriceNominalText);
    const copayCents = parseCurrencyToCents(editPriceCopayText) ?? 0;
    if (nominalCents === null) {
      setError('Informe um valor base válido para a consulta.');
      return;
    }

    const methodPricesCents: Partial<Record<PaymentMethod, number>> = {};
    for (const method of acceptedMethodsDraft) {
      const raw = (editMethodPricesText[method] ?? '').trim();
      if (!raw) continue;
      const parsed = parseCurrencyToCents(raw);
      if (parsed === null) {
        setError(
          `Informe um valor válido para ${PAYMENT_METHOD_META[method].shortLabel}.`
        );
        return;
      }
      methodPricesCents[method] = parsed;
    }

    setSavingPrice(true);
    setError(null);
    try {
      const res = await fetch('/api/financeiro/catalog', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'upsert_service_price',
          id: editPriceItemId,
          serviceId,
          createVariation: editCreateVariation,
          billingOrigin: editPriceOrigin,
          insuranceId:
            editPriceOrigin === 'insurance' ? editPriceInsuranceId || null : null,
          packageSessionsCount:
            editPriceOrigin === 'particular_package'
              ? editPriceSessionsCount
              : 1,
          nominalAmountCents: nominalCents,
          copayAmountCents: editPriceOrigin === 'insurance' ? copayCents : 0,
          methodPricesCents,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Erro ao salvar valores da consulta.');
        return;
      }
      if (data.methodPricesMigrationPending) {
        setMethodPricesMigrationPending(true);
      }
      setEditingServiceKey(null);
      setEditPriceItemId(null);
      setNotice('Valores da consulta atualizados com sucesso.');
      await loadWorkspace(period);
    } catch {
      setError('Falha de conexão ao salvar valores da consulta.');
    } finally {
      setSavingPrice(false);
    }
  }

  async function handleArchiveCatalogItem(
    kind: 'insurance' | 'price_item',
    id: string
  ) {
    setError(null);
    try {
      const res = await fetch(
        `/api/financeiro/catalog?kind=${kind}&id=${encodeURIComponent(id)}`,
        { method: 'DELETE' }
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Não foi possível arquivar o registro.');
        return;
      }
      setNotice('Item arquivado com preservação do histórico.');
      await loadWorkspace(period);
    } catch {
      setError('Falha de conexão ao arquivar item.');
    }
  }

  const filteredCharges = useMemo(() => {
    const list = payload?.charges ?? [];
    const q = search.trim().toLowerCase();

    return list.filter((c) => {
      if (patientFilter !== 'all' && c.patient_id !== patientFilter) {
        return false;
      }
      if (
        professionalFilter !== 'all' &&
        c.professional_id !== professionalFilter
      ) {
        return false;
      }
      if (originFilter !== 'all') {
        if (originFilter.startsWith('ins:')) {
          const insId = originFilter.slice(4);
          if (c.billing_origin !== 'insurance' || c.insurance_id !== insId) {
            return false;
          }
        } else if (c.billing_origin !== originFilter) {
          return false;
        }
      }
      if (dateFrom && c.service_date < dateFrom) return false;
      if (dateTo && c.service_date > dateTo) return false;
      if (q) {
        const hay = [
          c.patient_name,
          c.description,
          c.insurance_name_snapshot ?? '',
          c.insurance_guide_code ?? '',
          c.professional_name ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    payload?.charges,
    search,
    patientFilter,
    professionalFilter,
    originFilter,
    dateFrom,
    dateTo,
  ]);

  const pendingQueueCharges = useMemo(() => {
    const open = filteredCharges.filter(
      (c) => c.status === 'pending' || c.status === 'partial'
    );
    // Prioritize completed sessions awaiting payment at the top
    return [...open].sort((a, b) => {
      const aCompleted = a.appointment_status === 'completed' ? 0 : 1;
      const bCompleted = b.appointment_status === 'completed' ? 0 : 1;
      if (aCompleted !== bCompleted) return aCompleted - bCompleted;
      return b.service_date.localeCompare(a.service_date);
    });
  }, [filteredCharges]);

  const tabCharges = useMemo(() => {
    if (statusFilter === 'all') return filteredCharges;
    return filteredCharges.filter((c) => c.status === statusFilter);
  }, [filteredCharges, statusFilter]);

  if (tableNotFound) {
    return (
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <AgendaSqlSetup
          mode="table_not_found"
          planLimits={{
            planName: 'Free',
            maxProfessionals: 1,
            maxPatients: 5,
          }}
          onReload={() => loadWorkspace(period)}
        />
      </main>
    );
  }

  if (loading && !payload) {
    return (
      <main className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
        <div className="h-10 w-64 animate-pulse rounded-lg bg-slate-200" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-28 animate-pulse rounded-xl border border-slate-200 bg-white"
            />
          ))}
        </div>
        <div className="h-80 animate-pulse rounded-xl border border-slate-200 bg-white" />
      </main>
    );
  }

  if (payload?.needsBootstrap) {
    return (
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <AgendaSqlSetup
          mode="needs_bootstrap"
          planLimits={payload.planLimits}
          onReload={() => loadWorkspace(period)}
        />
      </main>
    );
  }

  if (!payload) {
    return (
      <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-800"
        >
          {error ?? 'Não foi possível carregar o módulo financeiro.'}
        </div>
      </main>
    );
  }

  const activeInsurances = payload.insurances.filter((i) => i.is_active);
  const activePrices = payload.priceItems.filter((p) => p.is_active);
  const activeServices = payload.services.filter((s) => s.is_active !== false);
  const canEditPrices = Boolean(
    payload.canManagePrices ?? payload.canManageCatalog
  );

  function renderChargeRows(items: FinancialChargeRecord[]) {
    if (items.length === 0) {
      return (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
          <Receipt
            className="mx-auto h-8 w-8 text-slate-400"
            aria-hidden="true"
          />
          <p className="mt-2.5 text-sm font-semibold text-slate-800">
            Nenhum lançamento encontrado para os filtros atuais
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Sessões marcadas como &ldquo;Realizado&rdquo; na agenda aparecem aqui automaticamente para baixa rápida.
          </p>
        </div>
      );
    }

    return (
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <th className="px-4 py-3">Paciente &amp; Sessão</th>
                <th className="px-3 py-3">Origem</th>
                <th className="px-3 py-3 text-right">Previsto</th>
                <th className="px-3 py-3 text-right">Desconto</th>
                <th className="px-3 py-3 text-right">Recebido</th>
                <th className="px-3 py-3 text-right">Saldo Aberto</th>
                <th className="px-3 py-3 text-right">Estorno</th>
                <th className="px-3 py-3">Nota Fiscal</th>
                <th className="px-4 py-3 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {items.map((charge) => {
                const badge = CHARGE_STATUS_BADGE[charge.status];
                const isExpanded = expandedChargeIds.has(charge.id);
                const isRealizedPending =
                  charge.appointment_status === 'completed' &&
                  (charge.status === 'pending' || charge.status === 'partial');
                const isBusy = busyChargeId === charge.id;

                return (
                  <Fragment key={charge.id}>
                    <tr
                      className="transition hover:bg-slate-50/70"
                    >
                      <td className="px-4 py-3 align-top">
                        <div className="flex items-start gap-2">
                          <button
                            type="button"
                            onClick={() => toggleExpanded(charge.id)}
                            aria-label="Expandir histórico de pagamentos"
                            className="mt-0.5 flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded border border-slate-200 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                          >
                            {isExpanded ? (
                              <ChevronUp className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5" />
                            )}
                          </button>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-semibold text-slate-900">
                                {charge.patient_name}
                              </span>
                              <span
                                className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[11px] font-semibold ${badge.className}`}
                              >
                                {badge.label}
                              </span>
                              {isRealizedPending && (
                                <span className="inline-flex items-center rounded-md border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                                  Sessão realizada
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 text-xs text-slate-600">
                              {charge.description}
                            </p>
                            <p className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                              Ref.: {formatDateBr(charge.service_date)}
                              {charge.professional_name
                                ? ` · ${charge.professional_name}`
                                : ''}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="px-3 py-3 align-top">
                        <span className="inline-block rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-700">
                          {BILLING_ORIGIN_META[charge.billing_origin].shortLabel}
                        </span>
                        {charge.insurance_name_snapshot && (
                          <span className="mt-1 block text-xs font-semibold text-slate-800">
                            {charge.insurance_name_snapshot}
                          </span>
                        )}
                        {charge.insurance_guide_code && (
                          <span className="block font-mono text-[11px] text-slate-500">
                            Guia: {charge.insurance_guide_code}
                          </span>
                        )}
                        {charge.copay_amount_cents > 0 && (
                          <span className="block font-mono text-[11px] text-slate-600 tabular-nums">
                            Copag.:{' '}
                            {formatBrlFromCents(charge.copay_amount_cents)}
                          </span>
                        )}
                      </td>

                      <td className="px-3 py-3 text-right align-top font-mono text-xs font-semibold text-slate-800 tabular-nums">
                        {formatBrlFromCents(charge.nominal_amount_cents)}
                      </td>

                      <td className="px-3 py-3 text-right align-top font-mono text-xs text-slate-600 tabular-nums">
                        {charge.discount_amount_cents > 0
                          ? `-${formatBrlFromCents(charge.discount_amount_cents)}`
                          : '—'}
                      </td>

                      <td className="px-3 py-3 text-right align-top font-mono text-xs font-semibold text-emerald-700 tabular-nums">
                        {formatBrlFromCents(charge.paid_amount_cents)}
                      </td>

                      <td className="px-3 py-3 text-right align-top font-mono text-xs font-bold tabular-nums text-amber-700">
                        {formatBrlFromCents(charge.open_balance_cents)}
                      </td>

                      <td className="px-3 py-3 text-right align-top font-mono text-xs text-red-700 tabular-nums">
                        {charge.refunded_amount_cents > 0
                          ? formatBrlFromCents(charge.refunded_amount_cents)
                          : '—'}
                      </td>

                      <td className="px-3 py-3 align-top">
                        <div className="flex flex-col items-start gap-1">
                          <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-slate-700">
                            <input
                              type="checkbox"
                              checked={charge.emit_invoice}
                              disabled={isBusy || charge.status === 'canceled'}
                              onChange={() => handleToggleEmitInvoice(charge)}
                              className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                            />
                            Emitir Nota
                          </label>
                          {charge.emit_invoice && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleMarkInvoiceIssued(charge)}
                                className={`cursor-pointer rounded border px-1.5 py-0.5 text-[11px] font-semibold transition ${
                                  charge.invoice_issued
                                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                    : 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                                }`}
                              >
                                {charge.invoice_issued
                                  ? 'Nota emitida'
                                  : 'Marcar emitida'}
                              </button>
                              {charge.invoice_todo_id && (
                                <Link
                                  href="/dashboard"
                                  title="Ver lembrete de nota fiscal no painel inicial"
                                  className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 underline hover:text-emerald-700"
                                >
                                  <ListTodo className="h-3 w-3" />
                                  Ver lembrete no painel
                                </Link>
                              )}
                            </div>
                          )}
                        </div>
                      </td>

                      <td className="px-4 py-3 text-right align-top">
                        <div className="flex items-center justify-end gap-1.5">
                          {charge.status !== 'canceled' &&
                            (charge.open_balance_cents > 0 ||
                              charge.nominal_amount_cents === 0) && (
                              <button
                                type="button"
                                onClick={() =>
                                  setPaymentModal({ type: 'settle', charge })
                                }
                                className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white transition hover:bg-emerald-700"
                              >
                                <Banknote className="h-3.5 w-3.5" />
                                Dar baixa
                              </button>
                            )}
                          {charge.status !== 'canceled' && (
                            <button
                              type="button"
                              onClick={() =>
                                setPaymentModal({
                                  type: 'edit_charge',
                                  charge,
                                })
                              }
                              title="Ajustar valor previsto ou desconto"
                              className="inline-flex h-8 cursor-pointer items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                            >
                              <SlidersHorizontal className="h-3.5 w-3.5" />
                              Ajustar
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>

                    {isExpanded && (
                      <tr key={`${charge.id}-details`} className="bg-slate-50/70">
                        <td colSpan={9} className="px-6 py-4">
                          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5">
                            <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
                              Histórico de recebimentos e ações da cobrança
                            </span>
                            {charge.status !== 'canceled' &&
                              charge.paid_amount_cents === 0 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPaymentModal({
                                      type: 'cancel_charge',
                                      charge,
                                    })
                                  }
                                  className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-red-700 hover:underline"
                                >
                                  <XCircle className="h-3.5 w-3.5" />
                                  Cancelar cobrança
                                </button>
                              )}
                          </div>

                          {charge.discount_reason && (
                            <p className="mb-2.5 text-xs text-slate-600">
                              <span className="font-semibold">
                                Motivo do desconto:
                              </span>{' '}
                              {charge.discount_reason}
                            </p>
                          )}

                          {charge.payments.length === 0 ? (
                            <p className="text-xs text-slate-500">
                              Nenhum recebimento registrado nesta cobrança até o momento.
                            </p>
                          ) : (
                            <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
                              {charge.payments.map((pay) => (
                                <div
                                  key={pay.id}
                                  className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                                >
                                  <div className="space-y-0.5">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="font-mono font-bold text-slate-900 tabular-nums">
                                        {formatBrlFromCents(pay.amount_cents)}
                                      </span>
                                      <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-medium text-slate-700">
                                        {
                                          PAYMENT_METHOD_META[
                                            pay.payment_method
                                          ].label
                                        }
                                      </span>
                                      <span
                                        className={`rounded border px-1.5 py-0.5 font-semibold ${
                                          pay.status === 'confirmed'
                                            ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                            : 'border-red-200 bg-red-50 text-red-800'
                                        }`}
                                      >
                                        {pay.status === 'confirmed'
                                          ? 'Confirmado'
                                          : 'Estornado'}
                                      </span>
                                    </div>
                                    <p className="text-slate-500">
                                      Pago em{' '}
                                      <span className="font-mono tabular-nums">
                                        {formatDateBr(pay.paid_at)}
                                      </span>{' '}
                                      · Responsável: {pay.responsible_name} · IP:{' '}
                                      <span className="font-mono">
                                        {pay.source_ip}
                                      </span>
                                    </p>
                                    {pay.notes && (
                                      <p className="text-slate-600">
                                        Obs.: {pay.notes}
                                      </p>
                                    )}
                                    {pay.status === 'refunded' &&
                                      pay.refund_reason && (
                                        <p className="text-red-700">
                                          Motivo do estorno: {pay.refund_reason}{' '}
                                          ({pay.refunded_by_name})
                                        </p>
                                      )}
                                  </div>

                                  {pay.status === 'confirmed' && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setPaymentModal({
                                          type: 'refund',
                                          charge,
                                          payment: pay,
                                        })
                                      }
                                      className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-2.5 text-xs font-semibold text-red-700 transition hover:bg-red-100"
                                    >
                                      <RotateCcw className="h-3.5 w-3.5" />
                                      Estornar
                                    </button>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      {/* Migration banner when financial tables aren't initialized yet */}
      {payload.migrationPending && (
        <section className="rounded-xl border border-amber-200 bg-amber-50 p-5 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <Database className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
              <div>
                <h2 className="text-sm font-bold text-amber-950">
                  Módulo Financeiro aguardando ativação no banco de dados
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-amber-900">
                  Para registrar cobranças, baixas, pacotes, convênios e garantir o sigilo financeiro/clínico, o administrador técnico deve aplicar o script de ativação do módulo.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => loadWorkspace(period)}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg bg-amber-700 px-3 text-xs font-semibold text-white hover:bg-amber-800"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Verificar novamente
            </button>
          </div>
          <div className="rounded-lg border border-amber-200 bg-white/90 px-3.5 py-2.5 text-xs text-amber-950">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                <strong className="font-semibold">Seção 10 do sql.md:</strong>{' '}
                Copie e execute o script de criação das tabelas financeiras no
                SQL Editor do Supabase.
              </span>
              <button
                type="button"
                onClick={handleCopySection10Sql}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-amber-300 bg-white px-3 text-xs font-semibold text-amber-900 hover:bg-amber-100"
              >
                {copiedSql ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    SQL da Seção 10 copiado
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copiar SQL (Seção 10)
                  </>
                )}
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Header */}
      <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Financeiro Operacional
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Recebimentos, sessões realizadas em aberto, pacotes e convênios — 100% isolado da assinatura do SaaS e sem bloquear atendimentos clínicos.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1">
            {(
              [
                { id: 'day', label: 'Hoje' },
                { id: 'week', label: 'Semana' },
                { id: 'month', label: 'Mês' },
                { id: 'all', label: 'Tudo' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setPeriod(opt.id);
                  void loadWorkspace(opt.id);
                }}
                className={`h-8 cursor-pointer whitespace-nowrap rounded-md px-3 text-xs font-semibold transition ${
                  period === opt.id
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={payload.migrationPending}
            onClick={() => setChargeModalOpen(true)}
            className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg bg-emerald-600 px-4 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Nova cobrança / pacote
          </button>
        </div>
      </header>

      {/* Alerts */}
      {error && (
        <div
          role="alert"
          className="flex items-center gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="flex items-center justify-between gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
            {notice}
          </span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="cursor-pointer text-xs font-semibold text-emerald-800 underline"
          >
            Fechar
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Recebido no período
            </span>
            <Banknote className="h-4 w-4 text-emerald-600" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {formatBrlFromCents(payload.summary.receivedInPeriodCents)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Pagamentos confirmados no recorte selecionado
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Saldo a receber
            </span>
            <CreditCard className="h-4 w-4 text-amber-600" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-amber-700 tabular-nums">
            {formatBrlFromCents(payload.summary.openBalanceTotalCents)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Valor líquido previsto menos recebimentos parciais
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Previsão Particular vs. Convênio
            </span>
            <Building2 className="h-4 w-4 text-slate-500" aria-hidden="true" />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <div>
              <span className="block text-[11px] text-slate-500">
                Particular
              </span>
              <span className="font-mono text-lg font-bold text-slate-900 tabular-nums">
                {formatBrlFromCents(payload.summary.forecastParticularCents)}
              </span>
            </div>
            <div className="text-right">
              <span className="block text-[11px] text-slate-500">Convênio</span>
              <span className="font-mono text-lg font-bold text-slate-700 tabular-nums">
                {formatBrlFromCents(payload.summary.forecastInsuranceCents)}
              </span>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Realizadas não pagas
            </span>
            <FileText className="h-4 w-4 text-slate-500" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {payload.summary.pendingRealizedCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            <span className="font-mono font-semibold text-slate-700 tabular-nums">
              {payload.summary.emitInvoicePendingCount}
            </span>{' '}
            {payload.summary.emitInvoicePendingCount === 1
              ? 'nota fiscal aguardando emissão'
              : 'notas fiscais aguardando emissão'}
          </p>
        </div>
      </section>

      {/* Tabs */}
      <nav
        aria-label="Seções do módulo financeiro"
        className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3"
      >
        {(
          [
            {
              id: 'pendencies',
              label: `Pendências e Realizadas (${pendingQueueCharges.length})`,
              icon: Calendar,
            },
            {
              id: 'charges',
              label: `Cobranças e Pacotes (${payload.charges.length})`,
              icon: Receipt,
            },
            {
              id: 'catalog',
              label: 'Tabelas, Convênios e Pagamentos',
              icon: Package,
            },
            {
              id: 'audit',
              label: 'Auditoria Financeira',
              icon: ShieldCheck,
            },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex h-9 cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg px-3.5 text-xs font-semibold transition ${
                active
                  ? 'bg-slate-900 text-white'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {tab.label}
            </button>
          );
        })}
      </nav>

      {/* Filters for Pendencies & Charges */}
      {(activeTab === 'pendencies' || activeTab === 'charges') && (
        <section className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-6">
          <div className="relative lg:col-span-2">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar paciente, guia ou descrição..."
              className="h-9 w-full rounded-lg border border-slate-300 bg-white pr-3 pl-9 text-xs text-slate-900 outline-none focus:border-emerald-600"
            />
          </div>

          <select
            value={patientFilter}
            onChange={(e) => setPatientFilter(e.target.value)}
            aria-label="Filtrar por paciente"
            className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-800 outline-none focus:border-emerald-600"
          >
            <option value="all">Todos os pacientes</option>
            {payload.patients.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <select
            value={professionalFilter}
            onChange={(e) => setProfessionalFilter(e.target.value)}
            aria-label="Filtrar por profissional"
            className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-800 outline-none focus:border-emerald-600"
          >
            <option value="all">Todos os profissionais</option>
            {payload.professionals.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <select
            value={originFilter}
            onChange={(e) => setOriginFilter(e.target.value)}
            aria-label="Filtrar por origem ou convênio"
            className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-800 outline-none focus:border-emerald-600"
          >
            <option value="all">Todas as origens</option>
            <option value="particular_single">Particular (Avulsa)</option>
            <option value="particular_package">Particular (Pacote)</option>
            <option value="insurance">Convênios (Todos)</option>
            {activeInsurances.map((ins) => (
              <option key={ins.id} value={`ins:${ins.id}`}>
                Convênio: {ins.name}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1.5">
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              aria-label="Data inicial"
              className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2 font-mono text-[11px] tabular-nums text-slate-800 outline-none focus:border-emerald-600"
            />
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              aria-label="Data final"
              className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2 font-mono text-[11px] tabular-nums text-slate-800 outline-none focus:border-emerald-600"
            />
          </div>
        </section>
      )}

      {/* Tab 1: Pendências e Realizadas */}
      {activeTab === 'pendencies' && (
        <section className="space-y-4">
          {renderChargeRows(pendingQueueCharges)}
        </section>
      )}

      {/* Tab 2: Cobranças & Pacotes */}
      {activeTab === 'charges' && (
        <section className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'all', label: 'Todas' },
                { id: 'pending', label: 'Pendentes' },
                { id: 'partial', label: 'Parciais' },
                { id: 'paid', label: 'Pagas' },
                { id: 'canceled', label: 'Canceladas' },
              ] as const
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setStatusFilter(s.id)}
                className={`h-8 cursor-pointer rounded-md border px-3 text-xs font-semibold transition ${
                  statusFilter === s.id
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          {renderChargeRows(tabCharges)}

          {payload.packages.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="text-sm font-bold text-slate-900">
                Pacotes de Sessões Contratados
              </h2>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {payload.packages.map((pkg) => (
                  <div
                    key={pkg.id}
                    className="rounded-lg border border-slate-200 bg-slate-50 p-3.5"
                  >
                    <p className="text-sm font-semibold text-slate-900">
                      {pkg.patient_name}
                    </p>
                    <p className="text-xs text-slate-600">{pkg.title}</p>
                    <div className="mt-2 flex items-center justify-between font-mono text-xs tabular-nums">
                      <span className="text-slate-600">
                        {pkg.used_sessions}/{pkg.total_sessions} sessões
                      </span>
                      <span className="font-bold text-slate-900">
                        {formatBrlFromCents(pkg.total_amount_cents)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Tab 3: Tabelas, Convênios e Formas de Pagamento */}
      {activeTab === 'catalog' && (
        <section className="space-y-6">
          {methodPricesMigrationPending && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-950">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span>
                  <strong className="font-semibold">Seção 11 do sql.md:</strong>{' '}
                  Para salvar preços diferenciados por forma de pagamento (Pix,
                  Débito, Crédito), execute a <strong>Seção 11 do sql.md</strong>{' '}
                  no SQL Editor do Supabase.
                </span>
                <button
                  type="button"
                  onClick={handleCopySection11Sql}
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 text-xs font-semibold text-amber-900 hover:bg-amber-100 whitespace-nowrap shrink-0"
                >
                  {copiedSql11 ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      SQL da Seção 11 copiado
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copiar SQL (Seção 11)
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {!payload.canManageCatalog && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700">
              {canEditPrices
                ? 'Você pode adequar os valores de consulta por Tipo de Atendimento e modalidade de pagamento abaixo. Convênios e formas de pagamento globais são gerenciados pela administração.'
                : 'Visualização somente leitura. Apenas Administrador, Gestor de Unidade ou Financeiro podem editar convênios e formas de pagamento.'}
            </div>
          )}

          {/* Accepted payment methods */}
          <form
            onSubmit={handleSavePaymentSettings}
            className="rounded-xl border border-slate-200 bg-white p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Formas de Pagamento Aceitas pela Clínica
                </h2>
                <p className="text-xs text-slate-500">
                  Controla quais modalidades aparecem disponíveis ao dar baixa em recebimentos.
                </p>
              </div>
              {payload.canManageCatalog && (
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="h-9 cursor-pointer whitespace-nowrap rounded-lg bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  {savingSettings ? 'Salvando...' : 'Salvar configurações'}
                </button>
              )}
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
              {ALL_PAYMENT_METHODS.map((method) => {
                const checked = acceptedMethodsDraft.includes(method);
                return (
                  <label
                    key={method}
                    className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2.5 text-xs font-semibold transition ${
                      checked
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                        : 'border-slate-200 bg-white text-slate-600'
                    }`}
                  >
                    <input
                      type="checkbox"
                      disabled={!payload.canManageCatalog}
                      checked={checked}
                      onChange={(e) => {
                        setAcceptedMethodsDraft((prev) =>
                          e.target.checked
                            ? [...prev, method]
                            : prev.filter((m) => m !== method)
                        );
                      }}
                      className="h-4 w-4 rounded border-slate-300 text-emerald-600"
                    />
                    <span className="truncate">
                      {PAYMENT_METHOD_META[method].shortLabel}
                    </span>
                  </label>
                );
              })}
            </div>

            <label className="mt-4 flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                disabled={!payload.canManageCatalog}
                checked={defaultEmitInvoiceDraft}
                onChange={(e) => setDefaultEmitInvoiceDraft(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-emerald-600"
              />
              Marcar &ldquo;Emitir Nota&rdquo; por padrão em novos lançamentos e baixas
            </label>
          </form>

          {/* Insurances */}
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-base font-bold text-slate-900">
              Convênios / Planos de Saúde
            </h2>
            <p className="text-xs text-slate-500">
              Cadastre operadoras atendidas, valor padrão de guia e copagamento do paciente.
            </p>

            {payload.canManageCatalog && (
              <form
                onSubmit={handleCreateInsurance}
                className="mt-4 grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5 sm:grid-cols-5"
              >
                <input
                  type="text"
                  required
                  value={insName}
                  onChange={(e) => setInsName(e.target.value)}
                  placeholder="Nome do convênio *"
                  className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 outline-none focus:border-emerald-600 sm:col-span-2"
                />
                <input
                  type="text"
                  value={insAns}
                  onChange={(e) => setInsAns(e.target.value)}
                  placeholder="Código ANS (opcional)"
                  className="h-9 rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 outline-none focus:border-emerald-600"
                />
                <input
                  type="text"
                  value={insGuideText}
                  onChange={(e) => setInsGuideText(e.target.value)}
                  placeholder="Guia padrão (R$)"
                  className="h-9 rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs tabular-nums text-slate-900 outline-none focus:border-emerald-600"
                />
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={insCopayText}
                    onChange={(e) => setInsCopayText(e.target.value)}
                    placeholder="Copag. (R$)"
                    className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-xs tabular-nums text-slate-900 outline-none focus:border-emerald-600"
                  />
                  <button
                    type="submit"
                    disabled={savingIns}
                    className="h-9 shrink-0 cursor-pointer rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                  >
                    Adicionar
                  </button>
                </div>
              </form>
            )}

            <div className="mt-4 divide-y divide-slate-200 rounded-lg border border-slate-200">
              {activeInsurances.length === 0 ? (
                <p className="px-4 py-6 text-center text-xs text-slate-500">
                  Nenhum convênio cadastrado nesta organização.
                </p>
              ) : (
                activeInsurances.map((ins) => (
                  <div
                    key={ins.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                  >
                    <div>
                      <span className="font-semibold text-slate-900">
                        {ins.name}
                      </span>
                      {ins.ans_code && (
                        <span className="ml-2 font-mono text-slate-500">
                          ANS {ins.ans_code}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-4">
                      <span className="font-mono text-slate-700 tabular-nums">
                        Guia:{' '}
                        <strong>
                          {formatBrlFromCents(ins.default_guide_amount_cents)}
                        </strong>
                      </span>
                      <span className="font-mono text-slate-700 tabular-nums">
                        Copag.:{' '}
                        <strong>
                          {formatBrlFromCents(ins.default_copay_amount_cents)}
                        </strong>
                      </span>
                      {payload.canManageCatalog && (
                        <button
                          type="button"
                          onClick={() =>
                            handleArchiveCatalogItem('insurance', ins.id)
                          }
                          title="Arquivar convênio"
                          className="cursor-pointer text-slate-400 hover:text-red-600"
                        >
                          <Archive className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Service-linked Price Table */}
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Valores por Tipo de Atendimento
                </h2>
                <p className="text-xs text-slate-500">
                  Lista automaticamente os Tipos de Atendimento configurados em Configurações. Defina o valor base e valores específicos por modalidade de pagamento (ex.: Pix, Débito, Crédito).
                </p>
              </div>
              <Link
                href="/configuracoes"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                Gerenciar tipos em Configurações
              </Link>
            </div>

            {activeServices.length === 0 ? (
              <div className="mt-4 rounded-lg border border-dashed border-slate-300 bg-slate-50/70 px-6 py-8 text-center">
                <p className="text-sm font-semibold text-slate-800">
                  Nenhum Tipo de Atendimento configurado ainda
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Cadastre seus tipos de atendimento em Configurações (após cadastrar um profissional com agenda) para definir os valores aqui no Financeiro.
                </p>
                <Link
                  href="/configuracoes"
                  className="mt-3 inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  Ir para Configurações
                </Link>
              </div>
            ) : (
              <div className="mt-4 divide-y divide-slate-200 rounded-lg border border-slate-200">
                {activeServices.map((svc) => {
                  const linkedPrices = activePrices.filter(
                    (p) => p.service_id === svc.id
                  );
                  const isEditingThis = editingServiceKey === svc.id;
                  const metaParts = [
                    `${svc.duration_minutes} min`,
                    svc.specialty_name || null,
                    svc.unit_name || null,
                    svc.professional_name || null,
                  ].filter(Boolean);

                  return (
                    <div key={svc.id} className="px-4 py-3.5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-slate-900">
                              {svc.name}
                            </span>
                            <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] font-medium text-slate-700 tabular-nums">
                              {metaParts.join(' · ')}
                            </span>
                          </div>

                          {linkedPrices.length === 0 ? (
                            <p className="text-xs text-amber-700">
                              Sem valor configurado ainda — defina o valor padrão e por modalidade.
                            </p>
                          ) : (
                            <div className="space-y-1.5 pt-1">
                              {linkedPrices.map((item) => {
                                const methodEntries = (
                                  Object.entries(
                                    item.method_prices_cents ?? {}
                                  ) as [PaymentMethod, number][]
                                ).filter(([, c]) => typeof c === 'number');

                                return (
                                  <div
                                    key={item.id}
                                    className="flex flex-wrap items-center gap-2 text-xs text-slate-700"
                                  >
                                    <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-medium text-slate-700">
                                      {
                                        BILLING_ORIGIN_META[item.billing_origin]
                                          .shortLabel
                                      }
                                      {item.billing_origin ===
                                        'particular_package' &&
                                      item.package_sessions_count
                                        ? ` (${item.package_sessions_count}x)`
                                        : ''}
                                      {item.insurance_name
                                        ? ` · ${item.insurance_name}`
                                        : ''}
                                    </span>

                                    <span className="font-mono font-bold text-slate-900 tabular-nums">
                                      Padrão:{' '}
                                      {formatBrlFromCents(
                                        item.nominal_amount_cents
                                      )}
                                    </span>

                                    {methodEntries.length > 0 && (
                                      <span className="font-mono text-[11px] text-emerald-800 tabular-nums">
                                        ·{' '}
                                        {methodEntries
                                          .map(
                                            ([m, cents]) =>
                                              `${PAYMENT_METHOD_META[m].shortLabel} ${formatBrlFromCents(cents)}`
                                          )
                                          .join(' · ')}
                                      </span>
                                    )}

                                    {canEditPrices && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          openServicePriceEditor(
                                            svc.id,
                                            item,
                                            false
                                          )
                                        }
                                        className="cursor-pointer text-[11px] font-semibold text-emerald-700 hover:underline"
                                      >
                                        Editar
                                      </button>
                                    )}
                                    {canEditPrices && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleArchiveCatalogItem(
                                            'price_item',
                                            item.id
                                          )
                                        }
                                        title="Arquivar esta tabela de valor"
                                        className="cursor-pointer text-slate-400 hover:text-red-600"
                                      >
                                        <Archive className="h-3.5 w-3.5" />
                                      </button>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        {canEditPrices && (
                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                if (isEditingThis && !editCreateVariation) {
                                  setEditingServiceKey(null);
                                } else {
                                  openServicePriceEditor(
                                    svc.id,
                                    linkedPrices[0] ?? null,
                                    false
                                  );
                                }
                              }}
                              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                            >
                              {isEditingThis && !editCreateVariation
                                ? 'Fechar'
                                : linkedPrices.length === 0
                                  ? 'Definir valores'
                                  : 'Adequar valores'}
                            </button>
                            {linkedPrices.length > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  openServicePriceEditor(svc.id, null, true)
                                }
                                className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap"
                              >
                                <Plus className="h-3.5 w-3.5" />
                                Variação
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {isEditingThis && canEditPrices && (
                        <form
                          onSubmit={(e) => handleSaveServicePrice(e, svc.id)}
                          className="mt-3.5 space-y-3 rounded-lg border border-emerald-200 bg-emerald-50/40 p-4"
                        >
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-700">
                                Origem de cobrança
                              </label>
                              <select
                                value={editPriceOrigin}
                                onChange={(e) =>
                                  setEditPriceOrigin(
                                    e.target.value as BillingOrigin
                                  )
                                }
                                className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-800 outline-none focus:border-emerald-600"
                              >
                                <option value="particular_single">
                                  Particular Avulsa
                                </option>
                                <option value="particular_package">
                                  Pacote de Sessões
                                </option>
                                <option value="insurance">Convênio</option>
                              </select>
                            </div>

                            {editPriceOrigin === 'particular_package' && (
                              <div>
                                <label className="block text-[11px] font-semibold text-slate-700">
                                  Sessões do pacote
                                </label>
                                <input
                                  type="number"
                                  min={1}
                                  max={200}
                                  value={editPriceSessionsCount}
                                  onChange={(e) =>
                                    setEditPriceSessionsCount(
                                      Math.max(1, Number(e.target.value) || 1)
                                    )
                                  }
                                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-xs tabular-nums text-slate-900 outline-none focus:border-emerald-600"
                                />
                              </div>
                            )}

                            {editPriceOrigin === 'insurance' && (
                              <div>
                                <label className="block text-[11px] font-semibold text-slate-700">
                                  Convênio
                                </label>
                                <select
                                  value={editPriceInsuranceId}
                                  onChange={(e) =>
                                    setEditPriceInsuranceId(e.target.value)
                                  }
                                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-800 outline-none focus:border-emerald-600"
                                >
                                  <option value="">Selecione...</option>
                                  {activeInsurances.map((ins) => (
                                    <option key={ins.id} value={ins.id}>
                                      {ins.name}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            )}

                            <div>
                              <label className="block text-[11px] font-semibold text-slate-700">
                                Valor base padrão (R$) *
                              </label>
                              <input
                                type="text"
                                required
                                value={editPriceNominalText}
                                onChange={(e) =>
                                  setEditPriceNominalText(e.target.value)
                                }
                                placeholder="50,00"
                                className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-xs font-semibold tabular-nums text-slate-900 outline-none focus:border-emerald-600"
                              />
                            </div>

                            {editPriceOrigin === 'insurance' && (
                              <div>
                                <label className="block text-[11px] font-semibold text-slate-700">
                                  Copagamento (R$)
                                </label>
                                <input
                                  type="text"
                                  value={editPriceCopayText}
                                  onChange={(e) =>
                                    setEditPriceCopayText(e.target.value)
                                  }
                                  placeholder="0,00"
                                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-xs tabular-nums text-slate-900 outline-none focus:border-emerald-600"
                                />
                              </div>
                            )}
                          </div>

                          <div>
                            <p className="text-[11px] font-semibold text-slate-700">
                              Valor específico por modalidade de pagamento (opcional — deixe vazio para usar o valor base)
                            </p>
                            <div className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                              {payload.paymentSettings.accepted_methods.map(
                                (method) => (
                                  <div key={method}>
                                    <label className="block text-[11px] text-slate-600">
                                      {PAYMENT_METHOD_META[method].shortLabel}
                                    </label>
                                    <input
                                      type="text"
                                      value={editMethodPricesText[method] ?? ''}
                                      onChange={(e) =>
                                        setEditMethodPricesText((prev) => ({
                                          ...prev,
                                          [method]: e.target.value,
                                        }))
                                      }
                                      placeholder={editPriceNominalText || 'Padrão'}
                                      className="mt-0.5 h-8 w-full rounded-md border border-slate-300 bg-white px-2 font-mono text-xs tabular-nums text-slate-900 outline-none focus:border-emerald-600"
                                    />
                                  </div>
                                )
                              )}
                            </div>
                          </div>

                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingServiceKey(null);
                                setEditPriceItemId(null);
                              }}
                              className="h-8 cursor-pointer rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              Cancelar
                            </button>
                            <button
                              type="submit"
                              disabled={savingPrice}
                              className="h-8 cursor-pointer rounded-lg bg-emerald-600 px-3.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                            >
                              {savingPrice ? 'Salvando...' : 'Salvar valores'}
                            </button>
                          </div>
                        </form>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Tab 4: Auditoria Financeira */}
      {activeTab === 'audit' && (
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-slate-600" />
              <h2 className="text-sm font-bold text-slate-900">
                Trilha de Auditoria Financeira (Imutável)
              </h2>
            </div>
            <span className="text-xs text-slate-500">
              Últimos {payload.auditEvents.length} eventos registrados
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="px-4 py-3">Data/Hora (UTC)</th>
                  <th className="px-3 py-3">Ação Executada</th>
                  <th className="px-3 py-3">Responsável &amp; IP</th>
                  <th className="px-3 py-3">Paciente</th>
                  <th className="px-4 py-3">Detalhes &amp; Justificativa</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {payload.auditEvents.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-4 py-8 text-center text-slate-500"
                    >
                      Nenhum evento de auditoria registrado ainda.
                    </td>
                  </tr>
                ) : (
                  payload.auditEvents.map((ev) => (
                    <tr key={ev.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-mono text-slate-600 tabular-nums">
                        {formatDateTimeUtcBr(ev.timestamp_utc)}
                      </td>
                      <td className="px-3 py-3 font-semibold text-slate-900">
                        {FINANCIAL_AUDIT_ACTION_LABELS[ev.action_executed] ??
                          ev.action_executed}
                      </td>
                      <td className="px-3 py-3">
                        <span className="block font-medium text-slate-800">
                          {ev.user_name || ev.user_email || 'Usuário'}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500">
                          IP: {ev.source_ip}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-slate-700">
                        {ev.patient_name ?? '—'}
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {ev.justification && (
                          <p className="font-medium text-slate-800">
                            {ev.justification}
                          </p>
                        )}
                        {ev.new_value && (
                          <p className="mt-0.5 font-mono text-[11px] text-slate-500 break-all">
                            {JSON.stringify(ev.new_value)}
                          </p>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Modals */}
      {chargeModalOpen && (
        <ChargeModal
          patients={payload.patients}
          professionals={payload.professionals}
          services={payload.services}
          insurances={payload.insurances}
          priceItems={payload.priceItems}
          availableAppointments={payload.availableAppointments}
          paymentSettings={payload.paymentSettings}
          onClose={() => setChargeModalOpen(false)}
          onSaved={async (msg) => {
            setNotice(msg);
            await loadWorkspace(period);
          }}
        />
      )}

      {paymentModal && (
        <PaymentModal
          mode={paymentModal}
          paymentSettings={payload.paymentSettings}
          priceItems={payload.priceItems}
          onClose={() => setPaymentModal(null)}
          onSaved={async (msg) => {
            setNotice(msg);
            await loadWorkspace(period);
          }}
        />
      )}
    </main>
  );
}
