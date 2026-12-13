import { APPOINTMENT_STATUS_META } from '@/lib/agenda/constants';
import { getSafeLogoSrc } from '@/lib/branding/logo';
import { ADHERENCE_LABELS } from '@/lib/evolutions/server';
import {
  PATIENT_STATUS_META,
  getRecordSubtypeLabel,
} from '@/lib/patients/constants';
import type { AppointmentStatus } from '@/types/agenda';
import type {
  EvaluationAnswerValue,
  EvaluationFieldDefinition,
  EvaluationPatientOption,
  EvaluationRecord,
  EvaluationTemplateVersionRecord,
} from '@/types/evaluations';
import type {
  ClinicalEvolutionAdherence,
  ClinicalEvolutionRecord,
  EvolutionRectificationRecord,
  OfficialClinicalDossierPayload,
} from '@/types/evolutions';
import type { MedicalRecordEntry } from '@/types/patients';

export const CLINICAL_NORMATIVE_BASIS = [
  'COFFITO Res. 414/2012',
  'CBDF Res. 555/2022',
  'LGPD Lei 13.709/2018',
] as const;

export const CLINICAL_NORMATIVE_SHORT = [
  'COFFITO Res. 414/2012',
  'CBDF Res. 555/2022',
  'LGPD Lei 13.709/2018',
] as const;

export const DEFAULT_CLINICAL_LGPD_NOTICE =
  'Documento clínico normatizado emitido sob sigilo profissional (LGPD Art. 11 · COFFITO Res. 414/2012). Registros concluídos são imutáveis; eventuais retificações constam em adendos rastreáveis com carimbo temporal UTC e IP.';

export function escapeHtml(raw: unknown): string {
  const str = raw === null || raw === undefined ? '' : String(raw);
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildFileSlug(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export function formatDocumentDateTime(
  iso: string | null | undefined,
  tz = 'America/Sao_Paulo'
): string {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: tz,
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

export function formatDocumentDate(
  iso: string | null | undefined,
  tz = 'America/Sao_Paulo'
): string {
  if (!iso) return 'Não informado';
  try {
    // Handle pure YYYY-MM-DD birth dates without timezone shift
    if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
      const [y, m, d] = iso.split('-');
      return `${d}/${m}/${y}`;
    }
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: tz,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function formatDocumentUtcShort(iso: string | null | undefined): string {
  if (!iso) return 'Em preenchimento';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    const yyyy = d.getUTCFullYear();
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(d.getUTCDate()).padStart(2, '0');
    const hh = String(d.getUTCHours()).padStart(2, '0');
    const min = String(d.getUTCMinutes()).padStart(2, '0');
    const ss = String(d.getUTCSeconds()).padStart(2, '0');
    return `${dd}/${mm}/${yyyy} ${hh}:${min}:${ss} UTC`;
  } catch {
    return iso;
  }
}

export function formatEvaluationAnswerText(
  field: EvaluationFieldDefinition,
  value: EvaluationAnswerValue | undefined
): string {
  if (value === undefined || value === null || value === '') return '';
  if (Array.isArray(value)) {
    return value.join(', ');
  }
  if (typeof value === 'boolean') {
    return value ? 'Sim' : 'Não';
  }
  if (field.type === 'scale_eva' && typeof value === 'number') {
    return `${value}/10`;
  }
  if (field.type === 'scale_mrc' && typeof value === 'number') {
    const mrcMap: Record<number, string> = {
      0: '0 — Sem contração',
      1: '1 — Esboço',
      2: '2 — Sem gravidade',
      3: '3 — Contra gravidade',
      4: '4 — Resistência mod.',
      5: '5 — Normal',
    };
    return mrcMap[value] ?? String(value);
  }
  if (field.type === 'date' && typeof value === 'string') {
    return formatDocumentDate(value);
  }
  return `${value}${field.unit ? ` ${field.unit}` : ''}`;
}

export function compactNormativeBasis(
  basis: readonly string[] | undefined
): string[] {
  if (!basis || basis.length === 0) {
    return [...CLINICAL_NORMATIVE_SHORT];
  }
  // If strings include long descriptions after em-dash, trim to crisp citations for letterhead
  return basis.map((entry) => {
    const idx = entry.indexOf('—');
    return idx > 0 ? entry.slice(0, idx).trim() : entry.trim();
  });
}

export function printWithDocumentTitle(documentTitle: string) {
  if (typeof window === 'undefined') return;
  const previousTitle = document.title;
  document.title = documentTitle;

  let restored = false;
  const restore = () => {
    if (restored) return;
    restored = true;
    document.title = previousTitle;
    window.removeEventListener('afterprint', restore);
  };

  window.addEventListener('afterprint', restore);
  setTimeout(() => {
    window.print();
    setTimeout(restore, 1500);
  }, 60);
}

export function triggerHtmlDownload(filename: string, html: string) {
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const SHARED_A4_CSS = `
  @page { size: A4 portrait; margin: 12mm 14mm 14mm 14mm; }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: #f1f5f9;
    color: #0f172a;
    font-family: 'Plus Jakarta Sans', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
    font-size: 12px;
    line-height: 1.5;
    -webkit-font-smoothing: antialiased;
  }
  .page-sheet {
    max-width: 820px;
    margin: 24px auto;
    background: #ffffff;
    padding: 36px 40px 32px;
    border: 1px solid #cbd5e1;
    border-top: 4px solid #065f46;
  }
  .doc-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 20px;
    border-bottom: 1.5px solid #0f172a;
    padding-bottom: 14px;
    margin-bottom: 18px;
  }
  .doc-brand {
    display: flex;
    align-items: center;
    gap: 14px;
    min-width: 0;
    flex: 1 1 auto;
  }
  .doc-logo {
    max-height: 50px;
    max-width: 132px;
    object-fit: contain;
    flex-shrink: 0;
  }
  .doc-eyebrow {
    font-size: 9.5px;
    font-weight: 700;
    letter-spacing: 0.11em;
    text-transform: uppercase;
    color: #065f46;
    margin: 0 0 3px;
  }
  h1 {
    font-size: 19px;
    font-weight: 700;
    letter-spacing: -0.02em;
    margin: 0 0 3px;
    color: #0f172a;
    line-height: 1.2;
  }
  .doc-normative {
    margin: 0;
    font-size: 10.5px;
    color: #475569;
  }
  .doc-stamp {
    flex-shrink: 0;
    border-left: 1px solid #cbd5e1;
    padding-left: 14px;
    text-align: right;
    font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 10px;
    line-height: 1.5;
    color: #475569;
    font-variant-numeric: tabular-nums;
  }
  .doc-stamp strong {
    display: block;
    font-size: 10.5px;
    font-weight: 700;
    color: #0f172a;
    margin-bottom: 1px;
  }

  /* Identification Ledger */
  .id-ledger {
    border-top: 1px solid #cbd5e1;
    border-bottom: 1px solid #cbd5e1;
    background: #f8fafc;
    margin-bottom: 20px;
  }
  .id-ledger-title {
    padding: 6px 12px;
    border-bottom: 1px solid #e2e8f0;
    font-size: 9.5px;
    font-weight: 700;
    letter-spacing: 0.09em;
    text-transform: uppercase;
    color: #475569;
  }
  .id-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .id-cell {
    padding: 8px 12px;
    border-right: 1px solid #e2e8f0;
    border-bottom: 1px solid #e2e8f0;
  }
  .id-cell:nth-child(3n) { border-right: none; }
  .id-cell:nth-last-child(-n+3) { border-bottom: none; }
  .id-label {
    display: block;
    font-size: 9px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: #64748b;
    margin-bottom: 2px;
  }
  .id-value {
    font-size: 11.5px;
    font-weight: 600;
    color: #0f172a;
    word-break: break-word;
  }
  .mono {
    font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
    font-variant-numeric: tabular-nums;
  }

  /* Section Headings */
  .section-heading {
    margin: 22px 0 10px;
    padding-bottom: 5px;
    border-bottom: 1.5px solid #0f172a;
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
    break-after: avoid;
    page-break-after: avoid;
  }
  .section-heading h2 {
    margin: 0;
    font-size: 12.5px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: #0f172a;
  }
  .section-count {
    font-family: 'JetBrains Mono', ui-monospace, monospace;
    font-size: 10px;
    color: #64748b;
  }

  /* Encounters Table */
  table.ledger-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 11px;
    margin-bottom: 14px;
  }
  table.ledger-table thead { display: table-header-group; }
  table.ledger-table tr { break-inside: avoid; page-break-inside: avoid; }
  table.ledger-table th {
    background: #f8fafc;
    border-top: 1px solid #cbd5e1;
    border-bottom: 1px solid #94a3b8;
    padding: 7px 8px;
    text-align: left;
    font-size: 9.5px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: #334155;
  }
  table.ledger-table td {
    border-bottom: 1px solid #e2e8f0;
    padding: 7px 8px;
    vertical-align: top;
    color: #1e293b;
  }
  table.ledger-table tbody tr:last-child td {
    border-bottom: 1px solid #cbd5e1;
  }

  /* Clinical Record Entry (Evaluation / Evolution) */
  .record-block {
    border-top: 1px solid #cbd5e1;
    border-bottom: 1px solid #cbd5e1;
    margin-bottom: 16px;
    padding: 12px 0;
    page-break-inside: avoid;
    break-inside: avoid;
  }
  .record-header {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
    padding-bottom: 8px;
    margin-bottom: 10px;
    border-bottom: 1px solid #e2e8f0;
  }
  .record-title {
    font-size: 13px;
    font-weight: 700;
    color: #0f172a;
    margin: 0;
  }
  .record-meta {
    font-family: 'JetBrains Mono', ui-monospace, monospace;
    font-size: 10px;
    color: #475569;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  /* CBDF & Diagnosis Strip */
  .diagnosis-strip {
    background: #f8fafc;
    border-top: 1px solid #e2e8f0;
    border-bottom: 1px solid #e2e8f0;
    padding: 10px 12px;
    margin-bottom: 12px;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px 18px;
  }
  .diagnosis-item-label {
    font-size: 9px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: #065f46;
    margin-bottom: 2px;
  }
  .diagnosis-item-val {
    font-size: 11.5px;
    color: #0f172a;
    white-space: pre-line;
  }

  /* Structured Section Fields Table */
  .sub-section {
    margin-top: 12px;
  }
  .sub-section-title {
    font-size: 10.5px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: #0f172a;
    background: #f8fafc;
    border-top: 1px solid #e2e8f0;
    border-bottom: 1px solid #e2e8f0;
    padding: 5px 10px;
    margin: 0;
  }
  .kv-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 11.5px;
  }
  .kv-table td {
    padding: 6px 10px;
    border-bottom: 1px solid #f1f5f9;
    vertical-align: top;
  }
  .kv-table td.kv-key {
    width: 40%;
    font-weight: 600;
    color: #334155;
  }
  .kv-table td.kv-val {
    color: #0f172a;
    white-space: pre-line;
  }

  .prose-block {
    margin-bottom: 10px;
  }
  .prose-label {
    font-size: 9.5px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: #475569;
    margin-bottom: 3px;
  }
  .prose-body {
    font-size: 11.5px;
    color: #0f172a;
    white-space: pre-line;
    margin: 0;
  }

  .restricted-notice {
    border: 1px dashed #cbd5e1;
    background: #f8fafc;
    padding: 8px 12px;
    font-size: 11px;
    color: #475569;
    margin-top: 8px;
  }
  .rectification-note {
    border-top: 1px solid #fcd34d;
    border-bottom: 1px solid #fcd34d;
    background: #fffbeb;
    padding: 8px 12px;
    margin-top: 10px;
    font-size: 11px;
    color: #451a03;
  }
  .author-attestation {
    margin-top: 10px;
    padding-top: 6px;
    border-top: 1px dashed #cbd5e1;
    display: flex;
    justify-content: space-between;
    gap: 12px;
    font-family: 'JetBrains Mono', ui-monospace, monospace;
    font-size: 10px;
    color: #475569;
  }

  .empty-state {
    font-size: 11.5px;
    color: #64748b;
    padding: 8px 0;
    margin: 0;
  }

  /* Formal Signature & Authenticity Footer */
  .signature-block {
    margin-top: 28px;
    padding-top: 12px;
    display: flex;
    justify-content: flex-end;
    break-inside: avoid;
    page-break-inside: avoid;
  }
  .signature-line-box {
    width: 280px;
    text-align: center;
  }
  .signature-rule {
    border-top: 1px solid #0f172a;
    padding-top: 6px;
    font-size: 11.5px;
    font-weight: 700;
    color: #0f172a;
  }
  .signature-sub {
    font-family: 'JetBrains Mono', ui-monospace, monospace;
    font-size: 10px;
    color: #475569;
    margin-top: 2px;
  }
  .doc-footer {
    border-top: 1px solid #cbd5e1;
    margin-top: 20px;
    padding-top: 10px;
    font-size: 10px;
    color: #475569;
    line-height: 1.45;
    break-inside: avoid;
    page-break-inside: avoid;
  }
  .doc-footer strong {
    display: block;
    font-size: 10px;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: #0f172a;
    margin-bottom: 2px;
  }

  @media print {
    html, body { background: #ffffff; }
    .page-sheet {
      max-width: none;
      margin: 0;
      padding: 0;
      border: none;
      border-top: 3px solid #065f46;
      padding-top: 10px;
    }
  }
`;

function renderDocumentShell(params: {
  title: string;
  eyebrow: string;
  organizationName: string;
  logoSrc: string | null;
  normativeText?: string;
  stampLines: string[];
  metaTitle?: string;
  metaItems: Array<{ label: string; value: string; mono?: boolean }>;
  bodyHtml: string;
  signerName?: string | null;
  signerCouncil?: string | null;
  signerStamp?: string | null;
  footerNotice: string;
}): string {
  const {
    title,
    eyebrow,
    organizationName,
    logoSrc,
    normativeText = CLINICAL_NORMATIVE_SHORT.join(' · '),
    stampLines,
    metaTitle = 'Identificação do Paciente e Registro de Emissão',
    metaItems,
    bodyHtml,
    signerName,
    signerCouncil,
    signerStamp,
    footerNotice,
  } = params;

  const metaCellsHtml = metaItems
    .map(
      (item) => `<div class="id-cell">
        <span class="id-label">${escapeHtml(item.label)}</span>
        <span class="id-value${item.mono ? ' mono' : ''}">${escapeHtml(item.value)}</span>
      </div>`
    )
    .join('');

  const signatureHtml = signerName
    ? `<div class="signature-block">
        <div class="signature-line-box">
          <div class="signature-rule">${escapeHtml(signerName)}</div>
          <div class="signature-sub">
            ${escapeHtml(signerCouncil || 'Registro profissional não informado')}
            ${signerStamp ? ` · ${escapeHtml(signerStamp)}` : ''}
          </div>
        </div>
      </div>`
    : '';

  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8"/>
<title>${escapeHtml(title)}</title>
<style>${SHARED_A4_CSS}</style>
</head>
<body>
  <div class="page-sheet">
    <header class="doc-header">
      <div class="doc-brand">
        ${
          logoSrc
            ? `<img class="doc-logo" src="${logoSrc}" alt="Logotipo ${escapeHtml(organizationName)}"/>`
            : ''
        }
        <div>
          <p class="doc-eyebrow">${escapeHtml(eyebrow)}</p>
          <h1>${escapeHtml(organizationName)}</h1>
          <p class="doc-normative">${escapeHtml(normativeText)}</p>
        </div>
      </div>
      <div class="doc-stamp">
        ${stampLines
          .map((line, i) =>
            i === 0
              ? `<strong>${escapeHtml(line)}</strong>`
              : `<div>${escapeHtml(line)}</div>`
          )
          .join('')}
      </div>
    </header>

    <section class="id-ledger">
      <div class="id-ledger-title">${escapeHtml(metaTitle)}</div>
      <div class="id-grid">${metaCellsHtml}</div>
    </section>

    ${bodyHtml}

    ${signatureHtml}

    <footer class="doc-footer">
      <strong>Termo de Autenticidade, Imutabilidade e Conformidade LGPD</strong>
      <div>${escapeHtml(footerNotice)}</div>
    </footer>
  </div>
</body>
</html>`;
}

export function buildOfficialDossierHtml(
  dossier: OfficialClinicalDossierPayload,
  scope: {
    includeAppointments: boolean;
    includeEvaluations: boolean;
    includeEvolutions: boolean;
  }
): string {
  const tz = dossier.organization.timezone || 'America/Sao_Paulo';
  const clinicLogoSrc = getSafeLogoSrc(dossier.organization.logo_url);
  const profLogoSrc = getSafeLogoSrc(dossier.issuedBy.logoUrl);
  const headerLogoSrc = clinicLogoSrc ?? profLogoSrc;
  const normativeText = compactNormativeBasis(dossier.normativeBasis).join(' · ');

  const apptsHtml = scope.includeAppointments
    ? dossier.appointments
        .map((a) => {
          const st =
            APPOINTMENT_STATUS_META[a.status as AppointmentStatus]?.label ??
            a.status;
          return `<tr>
            <td class="mono" style="white-space:nowrap;">${escapeHtml(formatDocumentDateTime(a.starts_at, tz))}</td>
            <td>${escapeHtml(a.service_name || a.specialty_name || 'Atendimento Clínico')}</td>
            <td>${escapeHtml(a.professional_name)}${a.professional_council ? `<br/><span class="mono" style="font-size:10px;color:#64748b;">${escapeHtml(a.professional_council)}</span>` : ''}</td>
            <td>${escapeHtml(a.unit_name || 'Unidade Principal')}</td>
            <td><strong>${escapeHtml(st)}</strong>${a.has_finalized_evolution ? '<br/><span style="font-size:10px;color:#065f46;">Evolução assinada</span>' : ''}</td>
          </tr>`;
        })
        .join('')
    : '';

  const evalsHtml = scope.includeEvaluations
    ? dossier.evaluations
        .map(({ evaluation, templateVersion }) => {
          const sections = [...(templateVersion?.schema_json.sections ?? [])].sort(
            (a, b) => a.order - b.order
          );
          const sectionsHtml = sections
            .map((sec) => {
              if (sec.is_restricted_to_author && !evaluation.viewerIsAuthor) {
                return `<div class="restricted-notice"><strong>${escapeHtml(sec.title)}:</strong> Conteúdo sigiloso reservado ao autor responsável (LGPD Art. 11).</div>`;
              }
              const rowsHtml = sec.fields
                .map((f) => {
                  const formatted = formatEvaluationAnswerText(
                    f,
                    evaluation.answers?.[f.id]
                  );
                  if (!formatted) return '';
                  return `<tr>
                    <td class="kv-key">${escapeHtml(f.label)}</td>
                    <td class="kv-val">${escapeHtml(formatted)}</td>
                  </tr>`;
                })
                .filter(Boolean)
                .join('');
              return rowsHtml
                ? `<div class="sub-section">
                    <div class="sub-section-title">${escapeHtml(sec.title)}</div>
                    <table class="kv-table"><tbody>${rowsHtml}</tbody></table>
                  </div>`
                : '';
            })
            .join('');

          return `<div class="record-block">
            <div class="record-header">
              <p class="record-title">${escapeHtml(evaluation.template_name)} · Versão ${escapeHtml(evaluation.template_version_number)}</p>
              <span class="record-meta">Concluída em ${escapeHtml(formatDocumentUtcShort(evaluation.finalized_at_utc))}</span>
            </div>
            <div class="diagnosis-strip">
              <div>
                <div class="diagnosis-item-label">Diagnóstico Fisioterapêutico</div>
                <div class="diagnosis-item-val">${escapeHtml(evaluation.functional_diagnosis || 'Não informado')}</div>
              </div>
              <div>
                <div class="diagnosis-item-label">Classificação CBDF (COFFITO)</div>
                <div class="diagnosis-item-val"><span class="mono" style="font-weight:700;">${escapeHtml(evaluation.cbdf_code || '—')}</span>${evaluation.cbdf_description ? ` — ${escapeHtml(evaluation.cbdf_description)}` : ''}</div>
              </div>
            </div>
            ${evaluation.shared_summary ? `<div class="prose-block"><div class="prose-label">Síntese Multiprofissional</div><p class="prose-body">${escapeHtml(evaluation.shared_summary)}</p></div>` : ''}
            ${sectionsHtml}
            <div class="author-attestation">
              <span>Autoria Inalterável: ${escapeHtml(evaluation.author_name)}</span>
              <span>Registro: ${escapeHtml(evaluation.author_council_number || 'Não informado')}</span>
            </div>
          </div>`;
        })
        .join('')
    : '';

  const standaloneClinicalRecords = dossier.medicalRecords.filter(
    (r) => r.category === 'clinical'
  );
  const attachedDocumentRecords = dossier.medicalRecords.filter(
    (r) => r.category === 'document'
  );
  const totalEvolutionEntriesCount =
    dossier.evolutions.length + standaloneClinicalRecords.length;

  const sectionThreeItems: Array<
    | { kind: 'evolution'; sortAt: string; ev: ClinicalEvolutionRecord }
    | { kind: 'record'; sortAt: string; rec: MedicalRecordEntry }
  > = [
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
  ].sort((a, b) => Date.parse(b.sortAt) - Date.parse(a.sortAt));

  const evolsHtml = scope.includeEvolutions
    ? sectionThreeItems
        .map((item) => {
          if (item.kind === 'evolution') {
            const ev = item.ev;
            const rectsHtml = (ev.rectifications ?? [])
              .map(
                (r) => `<div class="rectification-note">
                  <strong>Nota de Retificação · ${escapeHtml(formatDocumentUtcShort(r.created_at_utc))}</strong> — ${escapeHtml(r.author_name)} (${escapeHtml(r.author_council_number || '—')})<br/>
                  <em>Justificativa:</em> ${escapeHtml(r.justification)}<br/>
                  <span style="white-space:pre-line;">${escapeHtml(r.rectified_content)}</span>
                </div>`
              )
              .join('');
            return `<div class="record-block">
              <div class="record-header">
                <p class="record-title">Sessão de ${escapeHtml(formatDocumentDateTime(ev.appointment_starts_at || ev.created_at, tz))}${ev.service_name ? ` · ${escapeHtml(ev.service_name)}` : ''}</p>
                <span class="record-meta">Assinada em ${escapeHtml(formatDocumentUtcShort(ev.finalized_at_utc || ev.created_at))}</span>
              </div>
              <div class="prose-block">
                <div class="prose-label">Evolução Clínica Compartilhada (SharedClinicalNote)</div>
                <p class="prose-body">${escapeHtml(ev.shared_clinical_note)}</p>
              </div>
              ${
                ev.procedures_performed || ev.patient_response || ev.eva_before !== null || ev.eva_after !== null || ev.adherence_level
                  ? `<table class="kv-table" style="margin-top:8px;"><tbody>
                      ${ev.procedures_performed ? `<tr><td class="kv-key">Condutas / Recursos Aplicados</td><td class="kv-val">${escapeHtml(ev.procedures_performed)}</td></tr>` : ''}
                      ${ev.patient_response ? `<tr><td class="kv-key">Resposta Clínica</td><td class="kv-val">${escapeHtml(ev.patient_response)}</td></tr>` : ''}
                      ${ev.eva_before !== null || ev.eva_after !== null || ev.adherence_level ? `<tr><td class="kv-key">Parâmetros Clínicos</td><td class="kv-val mono">EVA Pré: ${escapeHtml(ev.eva_before ?? '—')}/10 · EVA Pós: ${escapeHtml(ev.eva_after ?? '—')}/10${ev.adherence_level ? ` · Adesão: ${escapeHtml(ADHERENCE_LABELS[ev.adherence_level])}` : ''}</td></tr>` : ''}
                    </tbody></table>`
                  : ''
              }
              ${
                ev.restricted_clinical_record
                  ? `<div class="restricted-notice"><strong>Registro Restrito (${escapeHtml(ev.restricted_category || 'Autor')}):</strong><br/><span style="white-space:pre-line;">${escapeHtml(ev.restricted_clinical_record)}</span></div>`
                  : ev.restrictedRecordHidden
                    ? `<div class="restricted-notice">Registro Restrito preservado exclusivamente ao autor responsável (LGPD Art. 11).</div>`
                    : ''
              }
              ${rectsHtml}
              <div class="author-attestation">
                <span>Autoria Inalterável: ${escapeHtml(ev.author_name)} · ${escapeHtml(ev.author_council_number || 'Registro não informado')}</span>
                <span>IP: ${escapeHtml(ev.source_ip)}</span>
              </div>
            </div>`;
          }

          const rec = item.rec;
          const subtypeLabel = getRecordSubtypeLabel(
            rec.category,
            rec.record_type
          );
          const addendaHtml = (rec.addenda ?? [])
            .map(
              (ad) => `<div class="rectification-note">
                <strong>Nota Corretiva · ${escapeHtml(formatDocumentUtcShort(ad.created_at))}</strong> — ${escapeHtml(ad.author_name)}${ad.author_email ? ` (${escapeHtml(ad.author_email)})` : ''}<br/>
                <em>Justificativa:</em> ${escapeHtml(ad.justification)}<br/>
                <span style="white-space:pre-line;">${escapeHtml(ad.content)}</span>
              </div>`
            )
            .join('');

          return `<div class="record-block">
            <div class="record-header">
              <div>
                <div class="diagnosis-item-label">${escapeHtml(subtypeLabel)}</div>
                <p class="record-title">${escapeHtml(rec.title)}</p>
              </div>
              <span class="record-meta">Ocorrência: ${escapeHtml(formatDocumentDateTime(rec.occurred_at, tz))} · ${escapeHtml(formatDocumentUtcShort(rec.finalized_at || rec.created_at))}</span>
            </div>
            <div class="prose-block">
              <p class="prose-body">${escapeHtml(rec.content)}</p>
            </div>
            ${addendaHtml}
            <div class="author-attestation">
              <span>Autoria Inalterável: ${escapeHtml(rec.author_name)}${rec.author_email ? ` · ${escapeHtml(rec.author_email)}` : ''}</span>
              <span>Registro de Prontuário Imutável</span>
            </div>
          </div>`;
        })
        .join('')
    : '';

  const docsHtml = attachedDocumentRecords
    .map(
      (doc) => `<tr>
        <td class="mono" style="white-space:nowrap;">${escapeHtml(formatDocumentDateTime(doc.occurred_at, tz))}</td>
        <td>${escapeHtml(getRecordSubtypeLabel('document', doc.record_type))}</td>
        <td><strong>${escapeHtml(doc.title)}</strong>${doc.document_name ? `<br/><span class="mono" style="font-size:10px;color:#64748b;">Anexo: ${escapeHtml(doc.document_name)}</span>` : ''}</td>
        <td>${escapeHtml(doc.author_name)}</td>
      </tr>`
    )
    .join('');

  const patientIdentifier =
    dossier.patient.cpf ||
    (dossier.patient.alt_identifier_value
      ? `${dossier.patient.alt_identifier_type || 'Doc'}: ${dossier.patient.alt_identifier_value}`
      : 'Não informado');

  const bodyHtml = `
    ${
      scope.includeAppointments
        ? `<div class="section-heading"><h2>I. Registro Cronológico de Atendimentos</h2><span class="section-count">${dossier.appointments.length} registro(s)</span></div>
          ${
            apptsHtml
              ? `<table class="ledger-table"><thead><tr><th>Data / Hora</th><th>Serviço / Especialidade</th><th>Profissional</th><th>Unidade</th><th>Situação</th></tr></thead><tbody>${apptsHtml}</tbody></table>`
              : '<p class="empty-state">Nenhum atendimento registrado para este paciente.</p>'
          }`
        : ''
    }
    ${
      scope.includeEvaluations
        ? `<div class="section-heading"><h2>II. Avaliações Clínicas Estruturadas e CBDF</h2><span class="section-count">${dossier.evaluations.length} avaliação(ões)</span></div>
          ${evalsHtml || '<p class="empty-state">Nenhuma avaliação clínica concluída.</p>'}`
        : ''
    }
    ${
      scope.includeEvolutions
        ? `<div class="section-heading"><h2>III. Evoluções Clínicas Diárias e Registros de Prontuário</h2><span class="section-count">${totalEvolutionEntriesCount} registro(s)</span></div>
          ${evolsHtml || '<p class="empty-state">Nenhuma evolução ou registro clínico concluído.</p>'}`
        : ''
    }
    ${
      attachedDocumentRecords.length > 0
        ? `<div class="section-heading"><h2>IV. Documentos Clínicos Anexados</h2><span class="section-count">${attachedDocumentRecords.length} documento(s)</span></div>
          <table class="ledger-table"><thead><tr><th>Data</th><th>Tipo</th><th>Título / Arquivo</th><th>Responsável</th></tr></thead><tbody>${docsHtml}</tbody></table>`
        : ''
    }
  `;

  return renderDocumentShell({
    title: `Prontuário Clínico Oficial — ${dossier.patient.name}`,
    eyebrow: 'Prontuário Clínico Oficial · Registro Normatizado',
    organizationName: dossier.organization.name,
    logoSrc: headerLogoSrc,
    normativeText,
    stampLines: [
      `VERIFICADOR ${dossier.verificationCode}`,
      `Emissão: ${formatDocumentDateTime(dossier.issuedAtUtc, tz)}`,
      `UTC: ${formatDocumentUtcShort(dossier.issuedAtUtc)}`,
      `Origem IP: ${dossier.issuedBy.sourceIp}`,
    ],
    metaItems: [
      { label: 'Paciente', value: dossier.patient.name },
      { label: 'CPF / Identificador', value: patientIdentifier, mono: true },
      {
        label: 'Situação Cadastral',
        value:
          PATIENT_STATUS_META[dossier.patient.status]?.label ??
          dossier.patient.status,
      },
      {
        label: 'Data de Nascimento',
        value: formatDocumentDate(dossier.patient.birth_date, tz),
        mono: true,
      },
      {
        label: 'Contato',
        value: dossier.patient.phone || dossier.patient.email || '—',
      },
      {
        label: 'Responsável pela Emissão',
        value: `${dossier.issuedBy.name}${dossier.issuedBy.councilNumber ? ` (${dossier.issuedBy.councilNumber})` : ''}`,
      },
    ],
    bodyHtml,
    signerName: dossier.issuedBy.name,
    signerCouncil: dossier.issuedBy.councilNumber,
    signerStamp: `COD ${dossier.verificationCode}`,
    footerNotice: `${dossier.lgpdNotice} · IP de emissão: ${dossier.issuedBy.sourceIp}`,
  });
}

export function buildEvaluationHtml(params: {
  organizationName: string;
  organizationLogoUrl?: string | null;
  patient: EvaluationPatientOption;
  templateName: string;
  templateVersion: EvaluationTemplateVersionRecord;
  evaluation: EvaluationRecord;
  answers: Record<string, EvaluationAnswerValue>;
  functionalDiagnosis: string;
  cbdfCode: string;
  cbdfDescription: string;
  sharedSummary: string;
  procedureCode: string;
  procedureDescription: string;
  authorName: string;
  authorCouncilNumber: string;
  viewerIsAuthor: boolean;
}): string {
  const logoSrc = getSafeLogoSrc(params.organizationLogoUrl);
  const orderedSections = [...(params.templateVersion.schema_json?.sections ?? [])].sort(
    (a, b) => a.order - b.order
  );

  const sectionsHtml = orderedSections
    .map((sec) => {
      if (sec.is_restricted_to_author && !params.viewerIsAuthor) {
        return `<div class="sub-section">
          <div class="sub-section-title">${escapeHtml(sec.title)} · Sigilo LGPD</div>
          <div class="restricted-notice">Conteúdo confidencial reservado exclusivamente ao autor responsável (LGPD Art. 11).</div>
        </div>`;
      }
      const rowsHtml = sec.fields
        .map((f) => {
          const formatted = formatEvaluationAnswerText(f, params.answers?.[f.id]);
          if (!formatted) return '';
          return `<tr>
            <td class="kv-key">${escapeHtml(f.label)}</td>
            <td class="kv-val">${escapeHtml(formatted)}</td>
          </tr>`;
        })
        .filter(Boolean)
        .join('');

      return `<div class="sub-section">
        <div class="sub-section-title">${escapeHtml(sec.title)}${sec.is_restricted_to_author ? ' · Restrito ao autor (LGPD)' : ''}</div>
        ${
          rowsHtml
            ? `<table class="kv-table"><tbody>${rowsHtml}</tbody></table>`
            : '<p class="empty-state" style="padding-left:10px;">Nenhum parâmetro registrado nesta seção.</p>'
        }
      </div>`;
    })
    .join('');

  const bodyHtml = `
    <div class="section-heading">
      <h2>I. Diagnóstico Fisioterapêutico Funcional e Classificação CBDF</h2>
    </div>
    <div class="diagnosis-strip">
      <div>
        <div class="diagnosis-item-label">Código e Descrição CBDF</div>
        <div class="diagnosis-item-val"><span class="mono" style="font-weight:700;">${escapeHtml(params.cbdfCode || '—')}</span>${params.cbdfDescription ? ` — ${escapeHtml(params.cbdfDescription)}` : ''}</div>
      </div>
      <div>
        <div class="diagnosis-item-label">Diagnóstico Fisioterapêutico</div>
        <div class="diagnosis-item-val">${escapeHtml(params.functionalDiagnosis || '—')}</div>
      </div>
    </div>
    ${params.sharedSummary ? `<div class="prose-block"><div class="prose-label">Síntese Compartilhada Multiprofissional</div><p class="prose-body">${escapeHtml(params.sharedSummary)}</p></div>` : ''}
    ${params.procedureCode ? `<div class="prose-block"><div class="prose-label">Referência Administrativa (TUSS / RNPF)</div><p class="prose-body mono">${escapeHtml(params.procedureCode)}${params.procedureDescription ? ` — ${escapeHtml(params.procedureDescription)}` : ''}</p></div>` : ''}

    <div class="section-heading">
      <h2>II. Registro Estruturado da Avaliação</h2>
      <span class="section-count">${orderedSections.length} seção(ões)</span>
    </div>
    ${sectionsHtml}
  `;

  return renderDocumentShell({
    title: `Avaliação Fisioterapêutica — ${params.patient.name}`,
    eyebrow: 'Ficha Oficial de Avaliação Fisioterapêutica & CBDF',
    organizationName: params.organizationName,
    logoSrc,
    stampLines: [
      `REGISTRO ${params.evaluation.id.slice(0, 8).toUpperCase()}`,
      `${params.templateName} v${params.templateVersion.version_number}`,
      `Conclusão: ${formatDocumentUtcShort(params.evaluation.finalized_at_utc)}`,
    ],
    metaItems: [
      { label: 'Paciente', value: params.patient.name },
      { label: 'CPF', value: params.patient.cpf || 'Não informado', mono: true },
      {
        label: 'Protocolo Homologado',
        value: `${params.templateName} (v${params.templateVersion.version_number})`,
      },
      { label: 'Profissional Autor', value: params.authorName },
      {
        label: 'Conselho Profissional',
        value: params.authorCouncilNumber || 'Não informado',
        mono: true,
      },
      {
        label: 'Data de Conclusão',
        value: formatDocumentUtcShort(params.evaluation.finalized_at_utc),
        mono: true,
      },
    ],
    bodyHtml,
    signerName: params.authorName,
    signerCouncil: params.authorCouncilNumber,
    signerStamp: formatDocumentUtcShort(params.evaluation.finalized_at_utc),
    footerNotice: DEFAULT_CLINICAL_LGPD_NOTICE,
  });
}

export function buildEvolutionHtml(params: {
  organizationName: string;
  organizationLogoUrl?: string | null;
  timeZone: string;
  patientName: string;
  patientCpf: string | null;
  sessionStartsAt: string | null;
  serviceName: string | null;
  evolution: ClinicalEvolutionRecord;
  rectifications: EvolutionRectificationRecord[];
  sharedClinicalNote: string;
  proceduresPerformed: string;
  patientResponse: string;
  evaBefore: number | null;
  evaAfter: number | null;
  adherenceLevel: ClinicalEvolutionAdherence | null;
  nextSessionPlan: string;
  restrictedCategory: string;
  restrictedClinicalRecord: string;
  restrictedRecordHidden?: boolean;
  authorName: string;
  authorCouncilNumber: string;
}): string {
  const logoSrc = getSafeLogoSrc(params.organizationLogoUrl);

  const rectsHtml = params.rectifications
    .map(
      (r) => `<div class="rectification-note">
        <strong>Nota de Retificação · ${escapeHtml(formatDocumentUtcShort(r.created_at_utc))}</strong> — ${escapeHtml(r.author_name)} (${escapeHtml(r.author_council_number || '—')}) · IP: ${escapeHtml(r.source_ip)}<br/>
        <em>Justificativa:</em> ${escapeHtml(r.justification)}<br/>
        <span style="white-space:pre-line;">${escapeHtml(r.rectified_content)}</span>
      </div>`
    )
    .join('');

  const bodyHtml = `
    <div class="section-heading">
      <h2>I. Evolução Clínica Compartilhada (SharedClinicalNote)</h2>
    </div>
    <div class="prose-block">
      <div class="prose-label">Quadro Atual e Evolução Funcional</div>
      <p class="prose-body">${escapeHtml(params.sharedClinicalNote)}</p>
    </div>

    <table class="kv-table" style="margin-top:12px;">
      <tbody>
        ${params.proceduresPerformed ? `<tr><td class="kv-key">Condutas e Recursos Terapêuticos</td><td class="kv-val">${escapeHtml(params.proceduresPerformed)}</td></tr>` : ''}
        ${params.patientResponse ? `<tr><td class="kv-key">Resposta Clínica e Tolerância</td><td class="kv-val">${escapeHtml(params.patientResponse)}</td></tr>` : ''}
        ${
          params.evaBefore !== null || params.evaAfter !== null || params.adherenceLevel
            ? `<tr><td class="kv-key">Parâmetros Objetivos</td><td class="kv-val mono">EVA Pré: ${escapeHtml(params.evaBefore ?? '—')}/10 · EVA Pós: ${escapeHtml(params.evaAfter ?? '—')}/10${
                params.adherenceLevel
                  ? ` · Adesão: ${escapeHtml(ADHERENCE_LABELS[params.adherenceLevel])}`
                  : ''
              }</td></tr>`
            : ''
        }
        ${params.nextSessionPlan ? `<tr><td class="kv-key">Planejamento Próxima Sessão</td><td class="kv-val">${escapeHtml(params.nextSessionPlan)}</td></tr>` : ''}
      </tbody>
    </table>

    ${
      params.restrictedClinicalRecord
        ? `<div class="restricted-notice" style="margin-top:14px;"><strong>Registro Restrito (${escapeHtml(params.restrictedCategory)}):</strong><br/><span style="white-space:pre-line;">${escapeHtml(params.restrictedClinicalRecord)}</span></div>`
        : params.restrictedRecordHidden
          ? `<div class="restricted-notice" style="margin-top:14px;">Registro Restrito (RestrictedClinicalRecord) preservado exclusivamente ao autor (LGPD Art. 11).</div>`
          : ''
    }

    ${rectsHtml ? `<div class="section-heading"><h2>II. Notas de Retificação Rastreáveis</h2><span class="section-count">${params.rectifications.length} adendo(s)</span></div>${rectsHtml}` : ''}
  `;

  return renderDocumentShell({
    title: `Evolução Clínica Diária — ${params.patientName}`,
    eyebrow: 'Registro Oficial de Evolução Clínica Diária',
    organizationName: params.organizationName,
    logoSrc,
    stampLines: [
      `EVOLUÇÃO #${params.evolution.id.slice(0, 8).toUpperCase()}`,
      `UTC: ${formatDocumentUtcShort(params.evolution.finalized_at_utc)}`,
      `Origem IP: ${params.evolution.source_ip || '—'}`,
    ],
    metaItems: [
      { label: 'Paciente', value: params.patientName },
      { label: 'CPF', value: params.patientCpf || 'Não informado', mono: true },
      {
        label: 'Data do Atendimento',
        value: formatDocumentDateTime(params.sessionStartsAt, params.timeZone),
        mono: true,
      },
      {
        label: 'Serviço Realizado',
        value: params.serviceName || 'Atendimento Clínico',
      },
      {
        label: 'Profissional Autor',
        value: `${params.authorName}${params.authorCouncilNumber ? ` (${params.authorCouncilNumber})` : ''}`,
      },
      {
        label: 'Conclusão (UTC)',
        value: formatDocumentUtcShort(params.evolution.finalized_at_utc),
        mono: true,
      },
    ],
    bodyHtml,
    signerName: params.authorName,
    signerCouncil: params.authorCouncilNumber,
    signerStamp: formatDocumentUtcShort(params.evolution.finalized_at_utc),
    footerNotice: DEFAULT_CLINICAL_LGPD_NOTICE,
  });
}
