'use client';

import {
  AlertCircle,
  FileCode2,
  FileJson,
  Lock,
  Printer,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

import {
  OfficialDocumentFooter,
  OfficialDocumentHeader,
} from '@/components/clinical/official-document-header';
import { APPOINTMENT_STATUS_META } from '@/lib/agenda/constants';
import {
  buildFileSlug,
  buildOfficialDossierHtml,
  formatDocumentDate,
  formatDocumentDateTime,
  formatDocumentUtcShort,
  formatEvaluationAnswerText,
  printWithDocumentTitle,
} from '@/lib/clinical/print-template';
import { ADHERENCE_LABELS } from '@/lib/evolutions/server';
import {
  PATIENT_STATUS_META,
  getRecordSubtypeLabel,
} from '@/lib/patients/constants';
import type { AppointmentStatus } from '@/types/agenda';
import type {
  ClinicalEvolutionRecord,
  OfficialClinicalDossierPayload,
} from '@/types/evolutions';
import type { MedicalRecordEntry } from '@/types/patients';

interface OfficialDossierModalProps {
  patientId: string;
  patientName: string;
  onClose: () => void;
}

export default function OfficialDossierModal({
  patientId,
  patientName,
  onClose,
}: OfficialDossierModalProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dossier, setDossier] = useState<OfficialClinicalDossierPayload | null>(
    null
  );
  const [includeAppointments, setIncludeAppointments] = useState(true);
  const [includeEvaluations, setIncludeEvaluations] = useState(true);
  const [includeEvolutions, setIncludeEvolutions] = useState(true);

  const loadDossier = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/patients/${patientId}/official-export?format=preview_oficial`,
        { cache: 'no-store' }
      );
      const data = await res.json();
      if (!res.ok || !data.dossier) {
        setError(
          data.error ?? 'Não foi possível compilar o prontuário oficial.'
        );
        return;
      }
      setDossier(data.dossier as OfficialClinicalDossierPayload);
    } catch {
      setError('Falha de conexão ao gerar o prontuário oficial.');
    } finally {
      setLoading(false);
    }
  }, [patientId]);

  useEffect(() => {
    void loadDossier();
  }, [loadDossier]);

  async function handleExportJson() {
    if (!dossier) return;
    await fetch(
      `/api/patients/${patientId}/official-export?format=portabilidade_json`,
      { cache: 'no-store' }
    ).catch(() => null);

    const exportObj = {
      ...dossier,
      appointments: includeAppointments ? dossier.appointments : [],
      evaluations: includeEvaluations ? dossier.evaluations : [],
      evolutions: includeEvolutions ? dossier.evolutions : [],
      medicalRecords: dossier.medicalRecords.filter(
        (rec) => includeEvolutions || rec.category !== 'clinical'
      ),
    };
    const blob = new Blob([JSON.stringify(exportObj, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `prontuario-oficial-lgpd-${buildFileSlug(dossier.patient.name)}-${dossier.issuedAtUtc.slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleExportHtml() {
    if (!dossier) return;
    await fetch(
      `/api/patients/${patientId}/official-export?format=documento_html`,
      { cache: 'no-store' }
    ).catch(() => null);

    const html = buildOfficialDossierHtml(dossier, {
      includeAppointments,
      includeEvaluations,
      includeEvolutions,
    });

    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `prontuario-oficial-${buildFileSlug(dossier.patient.name)}-${dossier.issuedAtUtc.slice(0, 10)}.html`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handlePrintPdf() {
    if (!dossier) return;
    await fetch(
      `/api/patients/${patientId}/official-export?format=pdf_impressao`,
      { cache: 'no-store' }
    ).catch(() => null);
    printWithDocumentTitle(
      `Prontuario_Clinico_Oficial_-_${dossier.patient.name}`
    );
  }

  const tz = dossier?.organization.timezone || 'America/Sao_Paulo';
  const standaloneClinicalRecords = dossier
    ? dossier.medicalRecords.filter((r) => r.category === 'clinical')
    : [];
  const attachedDocumentRecords = dossier
    ? dossier.medicalRecords.filter((r) => r.category === 'document')
    : [];
  const totalEvolutionEntriesCount =
    (dossier?.evolutions.length ?? 0) + standaloneClinicalRecords.length;

  const sectionThreeItems: Array<
    | { kind: 'evolution'; sortAt: string; ev: ClinicalEvolutionRecord }
    | { kind: 'record'; sortAt: string; rec: MedicalRecordEntry }
  > = dossier
    ? [
        ...dossier.evolutions.map((ev) => ({
          kind: 'evolution' as const,
          sortAt: ev.appointment_starts_at || ev.finalized_at_utc || ev.created_at,
          ev,
        })),
        ...standaloneClinicalRecords.map((rec) => ({
          kind: 'record' as const,
          sortAt: rec.occurred_at || rec.finalized_at || rec.created_at,
          rec,
        })),
      ].sort((a, b) => Date.parse(b.sortAt) - Date.parse(a.sortAt))
    : [];

  const patientIdentifier = dossier
    ? dossier.patient.cpf ||
      (dossier.patient.alt_identifier_value
        ? `${dossier.patient.alt_identifier_type || 'Doc'}: ${dossier.patient.alt_identifier_value}`
        : 'Não informado')
    : '—';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 print:static print:block print:bg-white print:p-0"
      role="dialog"
      aria-modal="true"
      aria-labelledby="official-dossier-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white print:max-h-none print:overflow-visible print:rounded-none print:border-0">
        {/* Modal Action Bar (hidden on print) */}
        <div className="flex flex-col gap-3 border-b border-slate-200 bg-slate-50 px-6 py-4 sm:flex-row sm:items-center sm:justify-between print:hidden">
          <div>
            <h2
              id="official-dossier-title"
              className="text-base font-bold text-slate-900"
            >
              Exportação Oficial de Prontuário — {patientName}
            </h2>
            <p className="text-xs text-slate-600">
              Documento institucional normatizado (COFFITO Res. 414/2012 · CBDF · LGPD) com trilha de auditoria.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!dossier}
              onClick={() => void handleExportJson()}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
            >
              <FileJson className="h-3.5 w-3.5" />
              Portabilidade (.json)
            </button>
            <button
              type="button"
              disabled={!dossier}
              onClick={() => void handleExportHtml()}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
            >
              <FileCode2 className="h-3.5 w-3.5" />
              Documento Oficial (.html)
            </button>
            <button
              type="button"
              disabled={!dossier}
              onClick={() => void handlePrintPdf()}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <Printer className="h-3.5 w-3.5" />
              Imprimir / Salvar PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              className="cursor-pointer rounded-lg p-1.5 text-slate-500 hover:bg-slate-200"
              aria-label="Fechar exportação oficial"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Scope checkboxes (hidden on print) */}
        <div className="flex flex-wrap items-center gap-4 border-b border-slate-200 bg-white px-6 py-2.5 text-xs text-slate-700 print:hidden">
          <span className="font-semibold text-slate-900">Escopo do documento:</span>
          <label className="inline-flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={includeAppointments}
              onChange={(e) => setIncludeAppointments(e.target.checked)}
              className="rounded border-slate-300 text-emerald-600"
            />
            Atendimentos ({dossier?.appointments.length ?? 0})
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={includeEvaluations}
              onChange={(e) => setIncludeEvaluations(e.target.checked)}
              className="rounded border-slate-300 text-emerald-600"
            />
            Avaliações &amp; CBDF ({dossier?.evaluations.length ?? 0})
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={includeEvolutions}
              onChange={(e) => setIncludeEvolutions(e.target.checked)}
              className="rounded border-slate-300 text-emerald-600"
            />
            Evoluções &amp; Retificações ({totalEvolutionEntriesCount})
          </label>
        </div>

        {/* Printable Official Document Body (Paper Desk Preview on Screen -> Crisp A4 Sheet on Print) */}
        <div className="flex-1 overflow-y-auto bg-slate-100/80 p-5 sm:p-8 print:overflow-visible print:bg-white print:p-0">
          {loading ? (
            <div className="mx-auto max-w-[820px] space-y-4 bg-white p-8 shadow-sm ring-1 ring-slate-200">
              <div className="h-24 animate-pulse rounded bg-slate-100" />
              <div className="h-48 animate-pulse rounded bg-slate-100" />
            </div>
          ) : error ? (
            <div className="mx-auto flex max-w-[820px] items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          ) : dossier ? (
            <article className="mx-auto max-w-[820px] space-y-6 bg-white px-7 py-8 text-slate-950 shadow-sm ring-1 ring-slate-200/90 sm:px-10 sm:py-10 print:max-w-none print:px-0 print:py-0 print:shadow-none print:ring-0">
              {/* Official Institutional Letterhead */}
              <OfficialDocumentHeader
                eyebrow="Prontuário Clínico Oficial · Registro Normatizado"
                organizationName={dossier.organization.name}
                organizationLogoUrl={dossier.organization.logo_url}
                fallbackLogoUrl={dossier.issuedBy.logoUrl}
                normativeBasis={dossier.normativeBasis}
                stampTitle={`VERIFICADOR ${dossier.verificationCode}`}
                stampDetails={[
                  `Emissão: ${formatDocumentDateTime(dossier.issuedAtUtc, tz)}`,
                  `UTC: ${formatDocumentUtcShort(dossier.issuedAtUtc)}`,
                  `Origem IP: ${dossier.issuedBy.sourceIp}`,
                ]}
              />

              {/* Structured Patient & Issuer Identification Ledger */}
              <section className="border-y border-slate-300 bg-slate-50/70 print-avoid-break">
                <div className="border-b border-slate-200 px-3 py-1.5 text-[9.5px] font-bold uppercase tracking-[0.09em] text-slate-600">
                  Identificação do Paciente e Registro de Emissão
                </div>
                <div className="grid grid-cols-1 divide-y divide-slate-200 sm:grid-cols-3 sm:divide-y-0">
                  <div className="border-slate-200 px-3 py-2 sm:border-r sm:border-b">
                    <span className="block text-[9px] font-semibold uppercase tracking-wider text-slate-500">
                      Paciente
                    </span>
                    <span className="mt-0.5 block text-xs font-bold text-slate-950">
                      {dossier.patient.name}
                    </span>
                  </div>
                  <div className="border-slate-200 px-3 py-2 sm:border-r sm:border-b">
                    <span className="block text-[9px] font-semibold uppercase tracking-wider text-slate-500">
                      CPF / Identificador
                    </span>
                    <span className="mt-0.5 block font-mono text-xs font-semibold text-slate-900 tabular-nums">
                      {patientIdentifier}
                    </span>
                  </div>
                  <div className="border-slate-200 px-3 py-2 sm:border-b">
                    <span className="block text-[9px] font-semibold uppercase tracking-wider text-slate-500">
                      Situação Cadastral
                    </span>
                    <span className="mt-0.5 block text-xs font-semibold text-slate-900">
                      {PATIENT_STATUS_META[dossier.patient.status]?.label ??
                        dossier.patient.status}
                    </span>
                  </div>
                  <div className="border-slate-200 px-3 py-2 sm:border-r">
                    <span className="block text-[9px] font-semibold uppercase tracking-wider text-slate-500">
                      Data de Nascimento
                    </span>
                    <span className="mt-0.5 block font-mono text-xs font-medium text-slate-900 tabular-nums">
                      {formatDocumentDate(dossier.patient.birth_date, tz)}
                    </span>
                  </div>
                  <div className="border-slate-200 px-3 py-2 sm:border-r">
                    <span className="block text-[9px] font-semibold uppercase tracking-wider text-slate-500">
                      Contato
                    </span>
                    <span className="mt-0.5 block text-xs font-medium text-slate-900">
                      {dossier.patient.phone || dossier.patient.email || '—'}
                    </span>
                  </div>
                  <div className="px-3 py-2">
                    <span className="block text-[9px] font-semibold uppercase tracking-wider text-slate-500">
                      Responsável pela Emissão
                    </span>
                    <span className="mt-0.5 block text-xs font-semibold text-slate-900">
                      {dossier.issuedBy.name}
                      {dossier.issuedBy.councilNumber ? (
                        <span className="font-mono font-normal text-slate-600">
                          {' '}
                          ({dossier.issuedBy.councilNumber})
                        </span>
                      ) : null}
                    </span>
                  </div>
                </div>
              </section>

              {/* Section I: Appointments Ledger */}
              {includeAppointments && (
                <section className="space-y-2.5">
                  <div className="flex items-baseline justify-between border-b-[1.5px] border-slate-900 pb-1">
                    <h2 className="text-xs font-bold uppercase tracking-[0.06em] text-slate-950">
                      I. Registro Cronológico de Atendimentos
                    </h2>
                    <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                      {dossier.appointments.length} registro(s)
                    </span>
                  </div>
                  {dossier.appointments.length === 0 ? (
                    <p className="py-1 text-xs text-slate-500">
                      Nenhum atendimento registrado para este paciente.
                    </p>
                  ) : (
                    <table className="w-full border-collapse text-left text-[11.5px]">
                      <thead>
                        <tr className="border-y border-slate-400 bg-slate-50 text-[9.5px] font-bold uppercase tracking-wider text-slate-700">
                          <th className="px-2.5 py-2">Data / Hora</th>
                          <th className="px-2.5 py-2">Serviço / Especialidade</th>
                          <th className="px-2.5 py-2">Profissional</th>
                          <th className="px-2.5 py-2">Unidade</th>
                          <th className="px-2.5 py-2">Situação</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 border-b border-slate-300">
                        {dossier.appointments.map((appt) => (
                          <tr key={appt.id} className="break-inside-avoid">
                            <td className="px-2.5 py-2 font-mono text-[11px] font-medium text-slate-900 tabular-nums whitespace-nowrap">
                              {formatDocumentDateTime(appt.starts_at, tz)}
                            </td>
                            <td className="px-2.5 py-2 font-medium text-slate-900">
                              {appt.service_name ||
                                appt.specialty_name ||
                                'Atendimento Clínico'}
                            </td>
                            <td className="px-2.5 py-2 text-slate-800">
                              <div>{appt.professional_name}</div>
                              {appt.professional_council && (
                                <div className="font-mono text-[10px] text-slate-500">
                                  {appt.professional_council}
                                </div>
                              )}
                            </td>
                            <td className="px-2.5 py-2 text-slate-700">
                              {appt.unit_name || 'Unidade Principal'}
                            </td>
                            <td className="px-2.5 py-2">
                              <span className="font-semibold text-slate-900">
                                {APPOINTMENT_STATUS_META[
                                  appt.status as AppointmentStatus
                                ]?.label ?? appt.status}
                              </span>
                              {appt.has_finalized_evolution && (
                                <span className="block text-[10px] font-medium text-emerald-800">
                                  Evolução assinada
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </section>
              )}

              {/* Section II: Structured Evaluations & CBDF */}
              {includeEvaluations && (
                <section className="space-y-4">
                  <div className="flex items-baseline justify-between border-b-[1.5px] border-slate-900 pb-1">
                    <h2 className="text-xs font-bold uppercase tracking-[0.06em] text-slate-950">
                      II. Avaliações Clínicas Estruturadas e Diagnóstico CBDF
                    </h2>
                    <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                      {dossier.evaluations.length} avaliação(ões)
                    </span>
                  </div>
                  {dossier.evaluations.length === 0 ? (
                    <p className="py-1 text-xs text-slate-500">
                      Nenhuma avaliação estruturada concluída.
                    </p>
                  ) : (
                    dossier.evaluations.map(({ evaluation, templateVersion }) => {
                      const orderedSections = [
                        ...(templateVersion?.schema_json.sections ?? []),
                      ].sort((a, b) => a.order - b.order);

                      return (
                        <div
                          key={evaluation.id}
                          className="border-y border-slate-300 py-3.5 text-xs space-y-3"
                        >
                          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 pb-2 print-avoid-break">
                            <h3 className="text-[13px] font-bold text-slate-950">
                              {evaluation.template_name}{' '}
                              <span className="font-mono text-[11px] font-medium text-slate-500">
                                · v{evaluation.template_version_number}
                              </span>
                            </h3>
                            <span className="font-mono text-[10px] text-slate-600 tabular-nums">
                              Concluída em{' '}
                              {formatDocumentUtcShort(evaluation.finalized_at_utc)}
                            </span>
                          </div>

                          {/* Diagnosis & CBDF Strip */}
                          <div className="grid gap-3 border-y border-slate-200 bg-slate-50/70 px-3 py-2.5 sm:grid-cols-2 print-avoid-break">
                            <div>
                              <span className="block text-[9px] font-bold uppercase tracking-wider text-emerald-800">
                                Diagnóstico Fisioterapêutico
                              </span>
                              <p className="mt-0.5 whitespace-pre-line text-xs text-slate-950">
                                {evaluation.functional_diagnosis || 'Não informado'}
                              </p>
                            </div>
                            <div>
                              <span className="block text-[9px] font-bold uppercase tracking-wider text-emerald-800">
                                Classificação CBDF (COFFITO)
                              </span>
                              <p className="mt-0.5 text-xs text-slate-950">
                                <span className="font-mono font-bold">
                                  {evaluation.cbdf_code || '—'}
                                </span>
                                {evaluation.cbdf_description
                                  ? ` — ${evaluation.cbdf_description}`
                                  : ''}
                              </p>
                            </div>
                          </div>

                          {evaluation.shared_summary && (
                            <div className="print-avoid-break">
                              <p className="text-[9.5px] font-bold uppercase tracking-wider text-slate-500">
                                Síntese Multiprofissional
                              </p>
                              <p className="mt-0.5 whitespace-pre-line text-xs text-slate-800">
                                {evaluation.shared_summary}
                              </p>
                            </div>
                          )}

                          {/* Structured Sections Table */}
                          <div className="space-y-2.5">
                            {orderedSections.map((sec) => {
                              if (
                                sec.is_restricted_to_author &&
                                !evaluation.viewerIsAuthor
                              ) {
                                return (
                                  <div
                                    key={sec.id}
                                    className="flex items-center gap-1.5 border border-dashed border-slate-300 bg-slate-50/70 px-3 py-2 text-[11px] text-slate-600 print-avoid-break"
                                  >
                                    <Lock className="h-3 w-3 shrink-0 text-slate-500" />
                                    <span>
                                      <strong className="text-slate-800">
                                        {sec.title}:
                                      </strong>{' '}
                                      Conteúdo confidencial reservado ao autor (LGPD Art. 11).
                                    </span>
                                  </div>
                                );
                              }

                              const filledFields = sec.fields.filter((f) => {
                                const v = evaluation.answers?.[f.id];
                                return (
                                  v !== undefined && v !== null && v !== ''
                                );
                              });
                              if (filledFields.length === 0) return null;

                              return (
                                <div key={sec.id} className="print-avoid-break">
                                  <div className="border-y border-slate-200 bg-slate-50 px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-wide text-slate-900">
                                    {sec.title}
                                  </div>
                                  <table className="w-full border-collapse text-[11.5px]">
                                    <tbody className="divide-y divide-slate-100">
                                      {filledFields.map((f) => {
                                        const fmt = formatEvaluationAnswerText(
                                          f,
                                          evaluation.answers?.[f.id]
                                        );
                                        return (
                                          <tr key={f.id}>
                                            <td className="w-[42%] px-2.5 py-1.5 align-top font-medium text-slate-600">
                                              {f.label}
                                            </td>
                                            <td className="px-2.5 py-1.5 align-top whitespace-pre-line text-slate-950">
                                              {fmt}
                                            </td>
                                          </tr>
                                        );
                                      })}
                                    </tbody>
                                  </table>
                                </div>
                              );
                            })}
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-slate-300 pt-2 font-mono text-[10px] text-slate-600">
                            <span>
                              Autoria Inalterável: {evaluation.author_name}
                            </span>
                            <span>
                              Registro:{' '}
                              {evaluation.author_council_number ||
                                'Não informado'}
                            </span>
                          </div>
                        </div>
                      );
                    })
                  )}
                </section>
              )}

              {/* Section III: Daily Evolutions, Prontuário Clinical Records & Rectifications */}
              {includeEvolutions && (
                <section className="space-y-4">
                  <div className="flex items-baseline justify-between border-b-[1.5px] border-slate-900 pb-1">
                    <h2 className="text-xs font-bold uppercase tracking-[0.06em] text-slate-950">
                      III. Evoluções Clínicas Diárias e Registros de Prontuário
                    </h2>
                    <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                      {totalEvolutionEntriesCount} registro(s)
                    </span>
                  </div>
                  {sectionThreeItems.length === 0 ? (
                    <p className="py-1 text-xs text-slate-500">
                      Nenhuma evolução ou registro clínico concluído.
                    </p>
                  ) : (
                    sectionThreeItems.map((item) => {
                      if (item.kind === 'evolution') {
                        const ev = item.ev;
                        return (
                          <div
                            key={`evol-${ev.id}`}
                            className="space-y-2.5 border-y border-slate-300 py-3.5 text-xs"
                          >
                            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 pb-2 print-avoid-break">
                              <h3 className="text-[13px] font-bold text-slate-950">
                                Sessão de{' '}
                                <span className="font-mono tabular-nums">
                                  {formatDocumentDateTime(
                                    ev.appointment_starts_at || ev.created_at,
                                    tz
                                  )}
                                </span>
                                {ev.service_name ? ` · ${ev.service_name}` : ''}
                              </h3>
                              <span className="font-mono text-[10px] text-slate-600 tabular-nums">
                                Assinada em{' '}
                                {formatDocumentUtcShort(
                                  ev.finalized_at_utc || ev.created_at
                                )}
                              </span>
                            </div>

                            <div>
                              <p className="text-[9.5px] font-bold uppercase tracking-wider text-slate-500">
                                Evolução Clínica Compartilhada (SharedClinicalNote)
                              </p>
                              <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-slate-950">
                                {ev.shared_clinical_note}
                              </p>
                            </div>

                            {(ev.procedures_performed ||
                              ev.patient_response ||
                              ev.eva_before !== null ||
                              ev.eva_after !== null ||
                              ev.adherence_level) && (
                              <table className="w-full border-collapse border-t border-slate-200 text-[11.5px] print-avoid-break">
                                <tbody className="divide-y divide-slate-100">
                                  {ev.procedures_performed && (
                                    <tr>
                                      <td className="w-[38%] py-1.5 pr-3 align-top font-medium text-slate-600">
                                        Condutas e Recursos Aplicados
                                      </td>
                                      <td className="py-1.5 align-top whitespace-pre-line text-slate-950">
                                        {ev.procedures_performed}
                                      </td>
                                    </tr>
                                  )}
                                  {ev.patient_response && (
                                    <tr>
                                      <td className="w-[38%] py-1.5 pr-3 align-top font-medium text-slate-600">
                                        Resposta Clínica
                                      </td>
                                      <td className="py-1.5 align-top whitespace-pre-line text-slate-950">
                                        {ev.patient_response}
                                      </td>
                                    </tr>
                                  )}
                                  {(ev.eva_before !== null ||
                                    ev.eva_after !== null ||
                                    ev.adherence_level) && (
                                    <tr>
                                      <td className="w-[38%] py-1.5 pr-3 align-top font-medium text-slate-600">
                                        Parâmetros Objetivos
                                      </td>
                                      <td className="py-1.5 align-top font-mono text-[11px] text-slate-900 tabular-nums">
                                        EVA Pré: {ev.eva_before ?? '—'}/10 · EVA Pós:{' '}
                                        {ev.eva_after ?? '—'}/10
                                        {ev.adherence_level
                                          ? ` · Adesão: ${ADHERENCE_LABELS[ev.adherence_level]}`
                                          : ''}
                                      </td>
                                    </tr>
                                  )}
                                </tbody>
                              </table>
                            )}

                            {ev.restricted_clinical_record ? (
                              <div className="border border-dashed border-slate-300 bg-slate-50/70 px-3 py-2 text-[11.5px] print-avoid-break">
                                <p className="text-[9.5px] font-bold uppercase tracking-wider text-slate-700">
                                  Registro Restrito ({ev.restricted_category || 'Autor'})
                                </p>
                                <p className="mt-1 whitespace-pre-line text-slate-900">
                                  {ev.restricted_clinical_record}
                                </p>
                              </div>
                            ) : ev.restrictedRecordHidden ? (
                              <div className="flex items-center gap-1.5 border border-dashed border-slate-300 bg-slate-50/70 px-3 py-2 text-[11px] text-slate-600 print-avoid-break">
                                <Lock className="h-3 w-3 shrink-0" />
                                <span>
                                  Registro Restrito (RestrictedClinicalRecord) preservado ao autor responsável (LGPD Art. 11).
                                </span>
                              </div>
                            ) : null}

                            {(ev.rectifications ?? []).length > 0 && (
                              <div className="space-y-1.5 pt-1">
                                {(ev.rectifications ?? []).map((rect) => (
                                  <div
                                    key={rect.id}
                                    className="border-y border-amber-300 bg-amber-50/60 px-3 py-2 text-[11px] print-avoid-break"
                                  >
                                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                                      <span className="font-bold text-amber-950">
                                        Nota de Retificação ·{' '}
                                        <span className="font-mono tabular-nums">
                                          {formatDocumentUtcShort(rect.created_at_utc)}
                                        </span>
                                      </span>
                                      <span className="font-mono text-[10px] text-amber-900">
                                        {rect.author_name} ·{' '}
                                        {rect.author_council_number || '—'} · IP:{' '}
                                        {rect.source_ip}
                                      </span>
                                    </div>
                                    <p className="mt-1 text-amber-950">
                                      <strong>Justificativa:</strong>{' '}
                                      {rect.justification}
                                    </p>
                                    <p className="mt-0.5 whitespace-pre-line text-amber-950">
                                      {rect.rectified_content}
                                    </p>
                                  </div>
                                ))}
                              </div>
                            )}

                            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-slate-300 pt-2 font-mono text-[10px] text-slate-600">
                              <span>
                                Autoria Inalterável: {ev.author_name} ·{' '}
                                {ev.author_council_number || 'Registro não informado'}
                              </span>
                              <span>IP: {ev.source_ip}</span>
                            </div>
                          </div>
                        );
                      }

                      const rec = item.rec;
                      const subtypeLabel = getRecordSubtypeLabel(
                        rec.category,
                        rec.record_type
                      );

                      return (
                        <div
                          key={`rec-${rec.id}`}
                          className="space-y-2.5 border-y border-slate-300 py-3.5 text-xs"
                        >
                          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 pb-2 print-avoid-break">
                            <div>
                              <span className="block text-[9px] font-bold uppercase tracking-wider text-emerald-800">
                                {subtypeLabel}
                              </span>
                              <h3 className="text-[13px] font-bold text-slate-950">
                                {rec.title}
                              </h3>
                            </div>
                            <span className="font-mono text-[10px] text-slate-600 tabular-nums">
                              Ocorrência:{' '}
                              {formatDocumentDateTime(rec.occurred_at, tz)} ·{' '}
                              {formatDocumentUtcShort(
                                rec.finalized_at || rec.created_at
                              )}
                            </span>
                          </div>

                          <p className="whitespace-pre-line text-xs leading-relaxed text-slate-950">
                            {rec.content}
                          </p>

                          {(rec.addenda ?? []).length > 0 && (
                            <div className="space-y-1.5 pt-1">
                              {rec.addenda.map((ad) => (
                                <div
                                  key={ad.id}
                                  className="border-y border-amber-300 bg-amber-50/60 px-3 py-2 text-[11px] print-avoid-break"
                                >
                                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                                    <span className="font-bold text-amber-950">
                                      Nota Corretiva ·{' '}
                                      <span className="font-mono tabular-nums">
                                        {formatDocumentUtcShort(ad.created_at)}
                                      </span>
                                    </span>
                                    <span className="font-mono text-[10px] text-amber-900">
                                      {ad.author_name}
                                      {ad.author_email ? ` · ${ad.author_email}` : ''}
                                    </span>
                                  </div>
                                  <p className="mt-1 text-amber-950">
                                    <strong>Justificativa:</strong> {ad.justification}
                                  </p>
                                  <p className="mt-0.5 whitespace-pre-line text-amber-950">
                                    {ad.content}
                                  </p>
                                </div>
                              ))}
                            </div>
                          )}

                          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-slate-300 pt-2 font-mono text-[10px] text-slate-600">
                            <span>
                              Autoria Inalterável: {rec.author_name}
                              {rec.author_email ? ` · ${rec.author_email}` : ''}
                            </span>
                            <span>Registro de Prontuário Imutável</span>
                          </div>
                        </div>
                      );
                    })
                  )}
                </section>
              )}

              {/* Section IV: Attached Clinical Documents (if any) */}
              {attachedDocumentRecords.length > 0 && (
                <section className="space-y-2.5">
                  <div className="flex items-baseline justify-between border-b-[1.5px] border-slate-900 pb-1">
                    <h2 className="text-xs font-bold uppercase tracking-[0.06em] text-slate-950">
                      IV. Documentos Clínicos Anexados
                    </h2>
                    <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                      {attachedDocumentRecords.length} documento(s)
                    </span>
                  </div>
                  <table className="w-full border-collapse text-left text-[11.5px]">
                    <thead>
                      <tr className="border-y border-slate-400 bg-slate-50 text-[9.5px] font-bold uppercase tracking-wider text-slate-700">
                        <th className="px-2.5 py-2">Data</th>
                        <th className="px-2.5 py-2">Tipo</th>
                        <th className="px-2.5 py-2">Título / Arquivo</th>
                        <th className="px-2.5 py-2">Responsável</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 border-b border-slate-300">
                      {attachedDocumentRecords.map((doc) => (
                        <tr key={doc.id} className="break-inside-avoid">
                          <td className="px-2.5 py-2 font-mono text-[11px] text-slate-900 tabular-nums whitespace-nowrap">
                            {formatDocumentDateTime(doc.occurred_at, tz)}
                          </td>
                          <td className="px-2.5 py-2 text-slate-700">
                            {getRecordSubtypeLabel('document', doc.record_type)}
                          </td>
                          <td className="px-2.5 py-2 text-slate-900">
                            <div className="font-semibold">{doc.title}</div>
                            {doc.document_name && (
                              <div className="font-mono text-[10px] text-slate-500">
                                Anexo: {doc.document_name}
                              </div>
                            )}
                          </td>
                          <td className="px-2.5 py-2 text-slate-700">
                            {doc.author_name}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              )}

              {/* Formal Signature & Normative Footer */}
              <OfficialDocumentFooter
                notice={dossier.lgpdNotice}
                signerName={dossier.issuedBy.name}
                signerCouncil={dossier.issuedBy.councilNumber}
                signerStamp={`COD ${dossier.verificationCode}`}
              />
            </article>
          ) : null}
        </div>
      </div>
    </div>
  );
}
