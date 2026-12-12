import { APPOINTMENT_STATUS_META } from '@/lib/agenda/constants';
import { getSafeLogoSrc } from '@/lib/branding/logo';
import { ADHERENCE_LABELS } from '@/lib/evolutions/server';
import { PATIENT_STATUS_META } from '@/lib/patients/constants';
import type { AppointmentStatus } from '@/types/agenda';
import type {
  EvaluationAnswerValue,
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

export const CLINICAL_NORMATIVE_BASIS = [
  'COFFITO Res. 414/2012',
  'CBDF Res. 555/2022',
  'LGPD Lei 13.709/2018',
] as const;

export const DEFAULT_CLINICAL_LGPD_NOTICE =
  'Documento clínico normatizado emitido sob sigilo profissional (LGPD Art. 11 · COFFITO Res. 414/2012). Registros finalizados são imutáveis; eventuais correções constam em notas de retificação rastreáveis com timestamp UTC e IP.';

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
  @page { size: A4; margin: 14mm; }
  * { box-sizing: border-box; }
  body {
    font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
    color: #0f172a;
    background: #ffffff;
    margin: 28px;
    line-height: 1.5;
    font-size: 13px;
  }
  .doc-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    border-bottom: 2px solid #0f172a;
    padding-bottom: 12px;
    margin-bottom: 16px;
  }
  .doc-brand {
    display: flex;
    align-items: center;
    gap: 14px;
    min-width: 0;
  }
  .doc-logo-box {
    display: flex;
    align-items: center;
    justify-content: center;
    max-width: 140px;
    height: 54px;
    padding: 4px;
    border: 1px solid #e2e8f0;
    border-radius: 6px;
    background: #ffffff;
    flex-shrink: 0;
  }
  .doc-logo {
    max-height: 46px;
    max-width: 130px;
    object-fit: contain;
  }
  .doc-eyebrow {
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: #047857;
    margin: 0 0 2px;
  }
  h1 {
    font-size: 18px;
    margin: 0 0 3px;
    color: #0f172a;
  }
  .doc-normative {
    margin: 0;
    font-size: 11px;
    color: #475569;
  }
  .doc-stamp {
    border: 1px solid #cbd5e1;
    background: #f8fafc;
    border-radius: 6px;
    padding: 8px 10px;
    text-align: right;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 11px;
    color: #334155;
    flex-shrink: 0;
  }
  .doc-stamp strong {
    display: block;
    color: #0f172a;
  }
  h2 {
    font-size: 14px;
    border-bottom: 1px solid #cbd5e1;
    padding-bottom: 4px;
    margin: 20px 0 10px;
    color: #0f172a;
  }
  .meta {
    background: #f8fafc;
    border: 1px solid #cbd5e1;
    padding: 12px;
    border-radius: 6px;
    margin-bottom: 16px;
    font-size: 12px;
  }
  .meta-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px 14px;
  }
  .card {
    border: 1px solid #cbd5e1;
    border-radius: 6px;
    padding: 12px;
    margin-bottom: 12px;
    page-break-inside: avoid;
  }
  .card-head {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    border-bottom: 1px solid #e2e8f0;
    padding-bottom: 6px;
    margin-bottom: 8px;
    font-size: 12px;
  }
  .field-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px 14px;
    margin: 6px 0 0;
    padding-left: 16px;
  }
  .rect {
    background: #fffbeb;
    border: 1px solid #fde68a;
    padding: 8px;
    border-radius: 4px;
    margin-top: 8px;
    font-size: 12px;
  }
  .restricted-box {
    background: #f8fafc;
    border: 1px solid #cbd5e1;
    padding: 8px 10px;
    border-radius: 4px;
    margin-top: 8px;
    font-size: 12px;
  }
  .sig {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 11px;
    color: #475569;
    border-top: 1px solid #e2e8f0;
    padding-top: 6px;
    margin-top: 10px;
  }
  .doc-footer {
    border-top: 1px solid #cbd5e1;
    margin-top: 22px;
    padding-top: 10px;
    font-size: 11px;
    color: #475569;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 12px;
    margin-bottom: 12px;
  }
  th, td {
    border: 1px solid #cbd5e1;
    padding: 6px 8px;
    text-align: left;
    vertical-align: top;
  }
  th {
    background: #f1f5f9;
    font-weight: 600;
  }
  @media print {
    body { margin: 0; }
  }
`;

function renderDocumentShell(params: {
  title: string;
  eyebrow: string;
  organizationName: string;
  logoSrc: string | null;
  normativeText?: string;
  stampLines: string[];
  metaHtml: string;
  bodyHtml: string;
  footerNotice: string;
}): string {
  const {
    title,
    eyebrow,
    organizationName,
    logoSrc,
    normativeText = CLINICAL_NORMATIVE_BASIS.join(' · '),
    stampLines,
    metaHtml,
    bodyHtml,
    footerNotice,
  } = params;

  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8"/>
<title>${escapeHtml(title)}</title>
<style>${SHARED_A4_CSS}</style>
</head>
<body>
  <header class="doc-header">
    <div class="doc-brand">
      ${
        logoSrc
          ? `<div class="doc-logo-box"><img class="doc-logo" src="${logoSrc}" alt="Logotipo ${escapeHtml(organizationName)}"/></div>`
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
        .map((line, i) => (i === 0 ? `<strong>${escapeHtml(line)}</strong>` : `<div>${escapeHtml(line)}</div>`))
        .join('')}
    </div>
  </header>
  <section class="meta">${metaHtml}</section>
  ${bodyHtml}
  <footer class="doc-footer">
    <strong>Termo de Autenticidade, Imutabilidade e Conformidade LGPD</strong>
    <div>${escapeHtml(footerNotice)}</div>
  </footer>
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

  const apptsHtml = scope.includeAppointments
    ? dossier.appointments
        .map((a) => {
          const st =
            APPOINTMENT_STATUS_META[a.status as AppointmentStatus]?.label ??
            a.status;
          return `<tr>
            <td>${escapeHtml(formatDocumentDateTime(a.starts_at, tz))}</td>
            <td>${escapeHtml(a.service_name || a.specialty_name || 'Atendimento Clínico')}</td>
            <td>${escapeHtml(a.professional_name)}${a.professional_council ? ` (${escapeHtml(a.professional_council)})` : ''}</td>
            <td>${escapeHtml(a.unit_name || 'Principal')}</td>
            <td>${escapeHtml(st)}${a.has_finalized_evolution ? ' · Evolução assinada' : ''}</td>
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
                return `<p><strong>${escapeHtml(sec.title)}:</strong> <em>[Conteúdo sigiloso reservado ao autor — LGPD Art. 11]</em></p>`;
              }
              const fieldsHtml = sec.fields
                .map((f) => {
                  const val = evaluation.answers?.[f.id];
                  if (val === undefined || val === null || val === '') return '';
                  const fmt = Array.isArray(val)
                    ? val.join(', ')
                    : typeof val === 'boolean'
                      ? val
                        ? 'Sim'
                        : 'Não'
                      : `${val}${f.unit ? ` ${f.unit}` : ''}`;
                  return `<li><strong>${escapeHtml(f.label)}:</strong> ${escapeHtml(fmt)}</li>`;
                })
                .filter(Boolean)
                .join('');
              return fieldsHtml
                ? `<div style="margin-top:8px;"><strong>${escapeHtml(sec.title)}</strong><ul class="field-grid">${fieldsHtml}</ul></div>`
                : '';
            })
            .join('');

          return `<div class="card">
            <div class="card-head">
              <strong>${escapeHtml(evaluation.template_name)} (v${escapeHtml(evaluation.template_version_number)})</strong>
              <span>Concluída (UTC): ${escapeHtml(evaluation.finalized_at_utc)}</span>
            </div>
            <p><strong>Diagnóstico Fisioterapêutico:</strong> ${escapeHtml(evaluation.functional_diagnosis || '—')}</p>
            <p><strong>CBDF:</strong> ${escapeHtml(evaluation.cbdf_code || '—')} ${evaluation.cbdf_description ? `— ${escapeHtml(evaluation.cbdf_description)}` : ''}</p>
            ${evaluation.shared_summary ? `<p><strong>Síntese Multiprofissional:</strong> ${escapeHtml(evaluation.shared_summary)}</p>` : ''}
            ${sectionsHtml}
            <p class="sig">Autoria Inalterável: ${escapeHtml(evaluation.author_name)} · Registro: ${escapeHtml(evaluation.author_council_number || 'Não informado')}</p>
          </div>`;
        })
        .join('')
    : '';

  const evolsHtml = scope.includeEvolutions
    ? dossier.evolutions
        .map((ev) => {
          const rectsHtml = (ev.rectifications ?? [])
            .map(
              (r) => `<div class="rect">
                <strong>Nota de Retificação (${escapeHtml(r.created_at_utc)} UTC)</strong> — ${escapeHtml(r.author_name)} (${escapeHtml(r.author_council_number || '—')})<br/>
                <em>Justificativa:</em> ${escapeHtml(r.justification)}<br/>
                ${escapeHtml(r.rectified_content)}
              </div>`
            )
            .join('');
          return `<div class="card">
            <div class="card-head">
              <strong>Sessão: ${escapeHtml(formatDocumentDateTime(ev.appointment_starts_at || ev.created_at, tz))}${ev.service_name ? ` · ${escapeHtml(ev.service_name)}` : ''}</strong>
              <span>Conclusão (UTC): ${escapeHtml(ev.finalized_at_utc || ev.created_at)}</span>
            </div>
            <p style="white-space:pre-line;"><strong>Evolução Compartilhada (SharedClinicalNote):</strong><br/>${escapeHtml(ev.shared_clinical_note)}</p>
            ${ev.procedures_performed ? `<p><strong>Condutas / Recursos aplicados:</strong> ${escapeHtml(ev.procedures_performed)}</p>` : ''}
            ${ev.patient_response ? `<p><strong>Resposta clínica:</strong> ${escapeHtml(ev.patient_response)}</p>` : ''}
            ${ev.eva_before !== null || ev.eva_after !== null ? `<p><strong>EVA:</strong> Pré ${escapeHtml(ev.eva_before ?? '—')}/10 · Pós ${escapeHtml(ev.eva_after ?? '—')}/10</p>` : ''}
            ${
              ev.restricted_clinical_record
                ? `<div class="restricted-box"><strong>Registro Restrito (${escapeHtml(ev.restricted_category || 'Autor')}):</strong><br/>${escapeHtml(ev.restricted_clinical_record)}</div>`
                : ev.restrictedRecordHidden
                  ? `<p><em>[Registro Restrito preservado ao autor — LGPD Art. 11]</em></p>`
                  : ''
            }
            ${rectsHtml}
            <p class="sig">Autoria Inalterável: ${escapeHtml(ev.author_name)} · Registro: ${escapeHtml(ev.author_council_number || '—')} · IP: ${escapeHtml(ev.source_ip)}</p>
          </div>`;
        })
        .join('')
    : '';

  const metaHtml = `<div class="meta-grid">
    <div><strong>Paciente:</strong> ${escapeHtml(dossier.patient.name)}</div>
    <div><strong>CPF / Identificador:</strong> ${escapeHtml(dossier.patient.cpf || (dossier.patient.alt_identifier_value ? `${dossier.patient.alt_identifier_type || 'Doc'}: ${dossier.patient.alt_identifier_value}` : 'Não informado'))}</div>
    <div><strong>Situação:</strong> ${escapeHtml(PATIENT_STATUS_META[dossier.patient.status]?.label ?? dossier.patient.status)}</div>
    <div><strong>Nascimento:</strong> ${escapeHtml(dossier.patient.birth_date || 'Não informado')}</div>
    <div><strong>Contato:</strong> ${escapeHtml(dossier.patient.phone || dossier.patient.email || '—')}</div>
    <div><strong>Emitido por:</strong> ${escapeHtml(dossier.issuedBy.name)}${dossier.issuedBy.councilNumber ? ` (${escapeHtml(dossier.issuedBy.councilNumber)})` : ''}</div>
  </div>`;

  const bodyHtml = `
    ${scope.includeAppointments ? `<h2>I. Registro Cronológico de Atendimentos (Encounters)</h2>${apptsHtml ? `<table><thead><tr><th>Data/Hora</th><th>Serviço/Especialidade</th><th>Profissional</th><th>Unidade</th><th>Situação</th></tr></thead><tbody>${apptsHtml}</tbody></table>` : '<p>Nenhum atendimento registrado.</p>'}` : ''}
    ${scope.includeEvaluations ? `<h2>II. Avaliações Clínicas Estruturadas e Diagnóstico CBDF</h2>${evalsHtml || '<p>Nenhuma avaliação concluída.</p>'}` : ''}
    ${scope.includeEvolutions ? `<h2>III. Evoluções Clínicas Diárias e Notas de Retificação</h2>${evolsHtml || '<p>Nenhuma evolução clínica concluída.</p>'}` : ''}
  `;

  return renderDocumentShell({
    title: `Prontuário Clínico Oficial — ${dossier.patient.name}`,
    eyebrow: 'Prontuário Clínico Oficial — Registro Normatizado',
    organizationName: dossier.organization.name,
    logoSrc: headerLogoSrc,
    normativeText: dossier.normativeBasis.join(' · '),
    stampLines: [
      `COD: ${dossier.verificationCode}`,
      `Emissão UTC: ${dossier.issuedAtUtc}`,
      `IP: ${dossier.issuedBy.sourceIp}`,
    ],
    metaHtml,
    bodyHtml,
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
        return `<div class="card"><div class="card-head"><strong>${escapeHtml(sec.title)}</strong><span>Sigilo LGPD</span></div><p><em>Conteúdo confidencial reservado ao autor responsável (LGPD Art. 11).</em></p></div>`;
      }
      const fieldsHtml = sec.fields
        .map((f) => {
          const val = params.answers?.[f.id];
          if (val === undefined || val === null || val === '') return '';
          const fmt = Array.isArray(val)
            ? val.join(', ')
            : typeof val === 'boolean'
              ? val
                ? 'Sim'
                : 'Não'
              : `${val}${f.unit ? ` ${f.unit}` : ''}`;
          return `<li><strong>${escapeHtml(f.label)}:</strong> ${escapeHtml(fmt)}</li>`;
        })
        .filter(Boolean)
        .join('');

      return `<div class="card">
        <div class="card-head">
          <strong>${escapeHtml(sec.title)}</strong>
          ${sec.is_restricted_to_author ? '<span>Restrito ao autor (LGPD)</span>' : ''}
        </div>
        ${fieldsHtml ? `<ul class="field-grid">${fieldsHtml}</ul>` : '<p style="color:#64748b;margin:0;">Nenhum campo preenchido nesta seção.</p>'}
      </div>`;
    })
    .join('');

  const metaHtml = `<div class="meta-grid">
    <div><strong>Paciente:</strong> ${escapeHtml(params.patient.name)}</div>
    <div><strong>CPF:</strong> ${escapeHtml(params.patient.cpf || 'Não informado')}</div>
    <div><strong>Modelo:</strong> ${escapeHtml(params.templateName)} (v${escapeHtml(params.templateVersion.version_number)})</div>
    <div><strong>Profissional Autor:</strong> ${escapeHtml(params.authorName)}</div>
    <div><strong>Conselho:</strong> ${escapeHtml(params.authorCouncilNumber || 'Não informado')}</div>
    <div><strong>Conclusão (UTC):</strong> ${escapeHtml(params.evaluation.finalized_at_utc || 'Rascunho')}</div>
  </div>`;

  const bodyHtml = `
    <h2>I. Respostas Estruturadas da Avaliação</h2>
    ${sectionsHtml}
    <h2>II. Diagnóstico Fisioterapêutico Funcional e CBDF</h2>
    <div class="card">
      <p><strong>Código CBDF:</strong> ${escapeHtml(params.cbdfCode || '—')} ${params.cbdfDescription ? `— ${escapeHtml(params.cbdfDescription)}` : ''}</p>
      <p style="white-space:pre-line;"><strong>Diagnóstico Fisioterapêutico:</strong> ${escapeHtml(params.functionalDiagnosis || '—')}</p>
      ${params.sharedSummary ? `<p style="white-space:pre-line;"><strong>Síntese Multiprofissional:</strong> ${escapeHtml(params.sharedSummary)}</p>` : ''}
      ${params.procedureCode ? `<p><strong>Referência Administrativa (TUSS/RNPF):</strong> ${escapeHtml(params.procedureCode)}${params.procedureDescription ? ` — ${escapeHtml(params.procedureDescription)}` : ''}</p>` : ''}
      <p class="sig">Autoria Inalterável: ${escapeHtml(params.authorName)} · Registro: ${escapeHtml(params.authorCouncilNumber || 'Não informado')} · Conclusão UTC: ${escapeHtml(params.evaluation.finalized_at_utc || '—')}</p>
    </div>
  `;

  return renderDocumentShell({
    title: `Avaliação Fisioterapêutica — ${params.patient.name}`,
    eyebrow: 'Ficha Oficial de Avaliação Fisioterapêutica & CBDF',
    organizationName: params.organizationName,
    logoSrc,
    stampLines: [
      `${params.templateName} v${params.templateVersion.version_number}`,
      `ID: ${params.evaluation.id.slice(0, 8).toUpperCase()}`,
      `UTC: ${params.evaluation.finalized_at_utc || new Date().toISOString()}`,
    ],
    metaHtml,
    bodyHtml,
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

  const metaHtml = `<div class="meta-grid">
    <div><strong>Paciente:</strong> ${escapeHtml(params.patientName)}</div>
    <div><strong>CPF:</strong> ${escapeHtml(params.patientCpf || 'Não informado')}</div>
    <div><strong>Atendimento:</strong> ${escapeHtml(formatDocumentDateTime(params.sessionStartsAt, params.timeZone))}</div>
    <div><strong>Serviço:</strong> ${escapeHtml(params.serviceName || 'Atendimento Clínico')}</div>
    <div><strong>Autor:</strong> ${escapeHtml(params.authorName)} (${escapeHtml(params.authorCouncilNumber || '—')})</div>
    <div><strong>Conclusão (UTC):</strong> ${escapeHtml(params.evolution.finalized_at_utc || 'Rascunho')}</div>
  </div>`;

  const rectsHtml = params.rectifications
    .map(
      (r) => `<div class="rect">
        <strong>Nota de Retificação (${escapeHtml(r.created_at_utc)} UTC)</strong> — ${escapeHtml(r.author_name)} (${escapeHtml(r.author_council_number || '—')}) · IP: ${escapeHtml(r.source_ip)}<br/>
        <em>Justificativa:</em> ${escapeHtml(r.justification)}<br/>
        <span style="white-space:pre-line;">${escapeHtml(r.rectified_content)}</span>
      </div>`
    )
    .join('');

  const bodyHtml = `
    <h2>I. Evolução Clínica Compartilhada (SharedClinicalNote)</h2>
    <div class="card">
      <p style="white-space:pre-line;margin-top:0;"><strong>Quadro Atual e Evolução:</strong><br/>${escapeHtml(params.sharedClinicalNote)}</p>
      ${params.proceduresPerformed ? `<p><strong>Condutas e Recursos Aplicados:</strong> ${escapeHtml(params.proceduresPerformed)}</p>` : ''}
      ${params.patientResponse ? `<p><strong>Resposta Clínica:</strong> ${escapeHtml(params.patientResponse)}</p>` : ''}
      ${
        params.evaBefore !== null || params.evaAfter !== null || params.adherenceLevel
          ? `<p><strong>Parâmetros:</strong> EVA Pré ${escapeHtml(params.evaBefore ?? '—')}/10 · EVA Pós ${escapeHtml(params.evaAfter ?? '—')}/10${
              params.adherenceLevel
                ? ` · Adesão: ${escapeHtml(ADHERENCE_LABELS[params.adherenceLevel])}`
                : ''
            }</p>`
          : ''
      }
      ${params.nextSessionPlan ? `<p><strong>Planejamento Próxima Sessão:</strong> ${escapeHtml(params.nextSessionPlan)}</p>` : ''}
      ${
        params.restrictedClinicalRecord
          ? `<div class="restricted-box"><strong>Registro Restrito (${escapeHtml(params.restrictedCategory)}):</strong><br/><span style="white-space:pre-line;">${escapeHtml(params.restrictedClinicalRecord)}</span></div>`
          : params.restrictedRecordHidden
            ? `<p><em>[Registro Restrito preservado ao autor — LGPD Art. 11]</em></p>`
            : ''
      }
      <p class="sig">Autoria Inalterável: ${escapeHtml(params.authorName)} · Registro: ${escapeHtml(params.authorCouncilNumber || '—')} · IP: ${escapeHtml(params.evolution.source_ip || '—')}</p>
    </div>
    ${rectsHtml ? `<h2>II. Notas de Retificação Rastreáveis</h2>${rectsHtml}` : ''}
  `;

  return renderDocumentShell({
    title: `Evolução Clínica Diária — ${params.patientName}`,
    eyebrow: 'Registro Oficial de Evolução Clínica Diária',
    organizationName: params.organizationName,
    logoSrc,
    stampLines: [
      `EVOLUÇÃO #${params.evolution.id.slice(0, 8).toUpperCase()}`,
      `UTC: ${params.evolution.finalized_at_utc || new Date().toISOString()}`,
      `IP: ${params.evolution.source_ip || '—'}`,
    ],
    metaHtml,
    bodyHtml,
    footerNotice: DEFAULT_CLINICAL_LGPD_NOTICE,
  });
}
