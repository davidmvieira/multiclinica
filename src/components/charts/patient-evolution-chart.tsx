'use client';

import { Activity, TrendingDown } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';

import { ADHERENCE_LABELS } from '@/lib/evolutions/server';
import type { PatientEvolutionSummary } from '@/types/patients';

type ChartViewMode = 'eva' | 'activity';

interface PatientEvolutionChartProps {
  summary: PatientEvolutionSummary;
  patientId: string;
  canAuthorClinical: boolean;
}

const SVG_WIDTH = 760;
const SVG_HEIGHT = 230;
const PAD_LEFT = 38;
const PAD_RIGHT = 20;
const PAD_TOP = 18;
const PAD_BOTTOM = 34;

export default function PatientEvolutionChart({
  summary,
  patientId,
  canAuthorClinical,
}: PatientEvolutionChartProps) {
  const defaultMode: ChartViewMode =
    summary.evaPoints.length > 0 ? 'eva' : 'activity';
  const [mode, setMode] = useState<ChartViewMode>(defaultMode);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const evaPoints = summary.evaPoints;
  const activityBuckets = summary.activityBuckets;

  const plotWidth = SVG_WIDTH - PAD_LEFT - PAD_RIGHT;
  const plotHeight = SVG_HEIGHT - PAD_TOP - PAD_BOTTOM;

  // EVA coordinate helpers (0..10 scale)
  const evaCoords = useMemo(() => {
    const count = evaPoints.length;
    return evaPoints.map((pt, idx) => {
      const x =
        count <= 1
          ? PAD_LEFT + plotWidth / 2
          : PAD_LEFT + (idx / (count - 1)) * plotWidth;
      const yBefore =
        pt.evaBefore !== null
          ? PAD_TOP + ((10 - pt.evaBefore) / 10) * plotHeight
          : null;
      const yAfter =
        pt.evaAfter !== null
          ? PAD_TOP + ((10 - pt.evaAfter) / 10) * plotHeight
          : null;
      return { pt, idx, x, yBefore, yAfter };
    });
  }, [evaPoints, plotHeight, plotWidth]);

  const evaBeforePath = useMemo(() => {
    let d = '';
    for (const c of evaCoords) {
      if (c.yBefore === null) continue;
      d += d === '' ? `M ${c.x} ${c.yBefore}` : ` L ${c.x} ${c.yBefore}`;
    }
    return d;
  }, [evaCoords]);

  const evaAfterPath = useMemo(() => {
    let d = '';
    for (const c of evaCoords) {
      if (c.yAfter === null) continue;
      d += d === '' ? `M ${c.x} ${c.yAfter}` : ` L ${c.x} ${c.yAfter}`;
    }
    return d;
  }, [evaCoords]);

  const evaAfterAreaPath = useMemo(() => {
    const valid = evaCoords.filter((c) => c.yAfter !== null);
    if (valid.length < 2) return '';
    const baselineY = PAD_TOP + plotHeight;
    const linePart = valid
      .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x} ${c.yAfter}`)
      .join(' ');
    return `${linePart} L ${valid[valid.length - 1].x} ${baselineY} L ${valid[0].x} ${baselineY} Z`;
  }, [evaCoords, plotHeight]);

  // Activity bar chart scale
  const maxActivityValue = useMemo(() => {
    let max = 1;
    for (const b of activityBuckets) {
      max = Math.max(
        max,
        b.completedAppointments,
        b.clinicalRecordsCount,
        b.missedAppointments
      );
    }
    // Round up to clean integer step
    if (max <= 4) return 4;
    return Math.ceil(max / 2) * 2;
  }, [activityBuckets]);

  const activeEvaPoint =
    mode === 'eva' && hoveredIdx !== null ? evaPoints[hoveredIdx] ?? null : null;
  const activeActivityBucket =
    mode === 'activity' && hoveredIdx !== null
      ? activityBuckets[hoveredIdx] ?? null
      : null;

  const totalAdherenceRecords =
    summary.adherenceCounts.total +
    summary.adherenceCounts.parcial +
    summary.adherenceCounts.baixa;

  const evaLabelStep =
    evaCoords.length > 10 ? Math.ceil(evaCoords.length / 8) : 1;
  const activityLabelStep =
    activityBuckets.length > 10 ? Math.ceil(activityBuckets.length / 8) : 1;

  return (
    <section
      aria-label="Gráfico de evolução clínica do paciente"
      className="rounded-xl border border-slate-200 bg-white"
    >
      {/* Header */}
      <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <TrendingDown
              className="h-4 w-4 text-emerald-700"
              aria-hidden="true"
            />
            <h2 className="text-sm font-bold text-slate-900">
              Gráfico de evolução clínica
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            Acompanhamento longitudinal de dor (EVA 0–10) e frequência de
            sessões e registros do prontuário.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Modo do gráfico de evolução"
          className="inline-flex items-center gap-1 self-start rounded-lg border border-slate-200 bg-slate-50 p-1 sm:self-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'eva'}
            onClick={() => {
              setMode('eva');
              setHoveredIdx(null);
            }}
            className={`h-7 cursor-pointer rounded-md px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              mode === 'eva'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Dor (EVA Pré vs. Pós)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'activity'}
            onClick={() => {
              setMode('activity');
              setHoveredIdx(null);
            }}
            className={`h-7 cursor-pointer rounded-md px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              mode === 'activity'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Frequência de Sessões
          </button>
        </div>
      </div>

      {/* Compact Metrics Strip */}
      <div className="grid divide-y divide-slate-200 border-b border-slate-200 bg-slate-50/50 sm:grid-cols-2 sm:divide-x lg:grid-cols-4 lg:divide-y-0">
        <div className="px-5 py-3">
          <p className="text-[11px] font-medium text-slate-500">
            Sessões realizadas
          </p>
          <p className="mt-0.5 font-mono text-lg font-bold text-slate-900 tabular-nums">
            {summary.totalCompletedSessions}
          </p>
        </div>

        <div className="px-5 py-3">
          <p className="text-[11px] font-medium text-slate-500">
            Registros clínicos &amp; avaliações
          </p>
          <p className="mt-0.5 font-mono text-lg font-bold text-slate-900 tabular-nums">
            {summary.totalClinicalRecords}
            <span className="ml-1.5 text-xs font-normal text-slate-500">
              · {summary.totalEvaluations} aval.
            </span>
          </p>
        </div>

        <div className="px-5 py-3">
          <p className="text-[11px] font-medium text-slate-500">
            EVA inicial → atual
          </p>
          <p className="mt-0.5 font-mono text-lg font-bold text-slate-900 tabular-nums">
            {summary.initialEva !== null && summary.latestEva !== null ? (
              <>
                {summary.initialEva} → {summary.latestEva}
                {summary.evaDelta !== null && (
                  <span
                    className={`ml-2 text-xs font-semibold ${
                      summary.evaDelta < 0
                        ? 'text-emerald-700'
                        : summary.evaDelta > 0
                          ? 'text-amber-700'
                          : 'text-slate-500'
                    }`}
                  >
                    ({summary.evaDelta > 0 ? '+' : ''}
                    {summary.evaDelta} pts)
                  </span>
                )}
              </>
            ) : (
              '—'
            )}
          </p>
        </div>

        <div className="px-5 py-3">
          <p className="text-[11px] font-medium text-slate-500">
            Variação média por sessão
          </p>
          <p className="mt-0.5 font-mono text-lg font-bold tabular-nums text-slate-900">
            {summary.avgSessionPainReduction !== null ? (
              <span
                className={
                  summary.avgSessionPainReduction > 0
                    ? 'text-emerald-700'
                    : summary.avgSessionPainReduction < 0
                      ? 'text-amber-700'
                      : 'text-slate-900'
                }
              >
                {summary.avgSessionPainReduction > 0 ? '-' : '+'}
                {Math.abs(summary.avgSessionPainReduction)} pts
              </span>
            ) : (
              '—'
            )}
            {totalAdherenceRecords > 0 && (
              <span className="ml-2 text-[11px] font-normal text-slate-500">
                · Adesão total {summary.adherenceCounts.total}/
                {totalAdherenceRecords}
              </span>
            )}
          </p>
        </div>
      </div>

      {/* Chart Area */}
      <div className="p-5">
        {mode === 'eva' ? (
          evaPoints.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50/50 px-6 py-8 text-center">
              <Activity
                className="h-7 w-7 text-slate-300"
                aria-hidden="true"
              />
              <p className="mt-2.5 text-sm font-semibold text-slate-800">
                Ainda não há medições de EVA registradas para este paciente
              </p>
              <p className="mt-1 max-w-md text-xs text-slate-500">
                Preencha a escala de dor (EVA Pré e Pós-sessão) ao concluir uma
                evolução ou avaliação clínica para visualizar a curva de melhora.
              </p>
              {canAuthorClinical && (
                <Link
                  href={`/evolucoes?patientId=${encodeURIComponent(patientId)}`}
                  className="mt-3 inline-flex h-8 items-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-emerald-700 hover:bg-emerald-50"
                >
                  Registrar evolução com EVA
                </Link>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {/* Legend & Live Inspection Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-4 text-slate-600">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="inline-block h-0.5 w-4 border-t-2 border-dashed border-amber-600"
                      aria-hidden="true"
                    />
                    EVA Pré-sessão / Avaliação
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="inline-block h-0.5 w-4 bg-emerald-600"
                      aria-hidden="true"
                    />
                    EVA Pós-sessão
                  </span>
                </div>

                <div className="min-h-[20px] font-mono text-[11px] text-slate-700 tabular-nums">
                  {activeEvaPoint ? (
                    <span>
                      <strong>{activeEvaPoint.dateLabel}</strong> ·{' '}
                      {activeEvaPoint.label} · Pré:{' '}
                      {activeEvaPoint.evaBefore ?? '—'}/10 · Pós:{' '}
                      {activeEvaPoint.evaAfter ?? '—'}/10
                      {activeEvaPoint.adherenceLevel
                        ? ` · ${ADHERENCE_LABELS[activeEvaPoint.adherenceLevel]}`
                        : ''}
                    </span>
                  ) : (
                    <span className="text-slate-400">
                      Passe o cursor sobre um ponto para detalhar a sessão
                    </span>
                  )}
                </div>
              </div>

              <div className="w-full overflow-x-auto">
                <svg
                  viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
                  className="h-auto w-full min-w-[460px]"
                  role="img"
                  aria-label="Curva longitudinal de dor EVA pré e pós sessão"
                  onMouseLeave={() => setHoveredIdx(null)}
                >
                  <defs>
                    <linearGradient
                      id="patient-eva-area"
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="1"
                    >
                      <stop
                        offset="0%"
                        stopColor="#059669"
                        stopOpacity="0.16"
                      />
                      <stop
                        offset="100%"
                        stopColor="#059669"
                        stopOpacity="0.01"
                      />
                    </linearGradient>
                  </defs>

                  {/* Y Axis Gridlines (0..10) */}
                  {[0, 2, 4, 6, 8, 10].map((val) => {
                    const y = PAD_TOP + ((10 - val) / 10) * plotHeight;
                    return (
                      <g key={val}>
                        <line
                          x1={PAD_LEFT}
                          x2={SVG_WIDTH - PAD_RIGHT}
                          y1={y}
                          y2={y}
                          stroke={val === 0 ? '#cbd5e1' : '#e2e8f0'}
                          strokeDasharray={val === 0 ? undefined : '3 3'}
                          strokeWidth={1}
                        />
                        <text
                          x={PAD_LEFT - 8}
                          y={y + 3.5}
                          textAnchor="end"
                          className="fill-slate-400 font-mono text-[10px]"
                        >
                          {val}
                        </text>
                      </g>
                    );
                  })}

                  {/* Area under EVA Pós */}
                  {evaAfterAreaPath && (
                    <path d={evaAfterAreaPath} fill="url(#patient-eva-area)" />
                  )}

                  {/* EVA Pré line */}
                  {evaBeforePath && (
                    <path
                      d={evaBeforePath}
                      fill="none"
                      stroke="#d97706"
                      strokeWidth={2}
                      strokeDasharray="4 4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}

                  {/* EVA Pós line */}
                  {evaAfterPath && (
                    <path
                      d={evaAfterPath}
                      fill="none"
                      stroke="#059669"
                      strokeWidth={2.5}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}

                  {/* Hover guide line */}
                  {hoveredIdx !== null && evaCoords[hoveredIdx] && (
                    <line
                      x1={evaCoords[hoveredIdx].x}
                      x2={evaCoords[hoveredIdx].x}
                      y1={PAD_TOP}
                      y2={PAD_TOP + plotHeight}
                      stroke="#94a3b8"
                      strokeWidth={1}
                      strokeDasharray="2 2"
                    />
                  )}

                  {/* Points & X Labels */}
                  {evaCoords.map((c) => {
                    const isActive = hoveredIdx === c.idx;
                    const showLabel =
                      c.idx === 0 ||
                      c.idx === evaCoords.length - 1 ||
                      c.idx % evaLabelStep === 0;

                    return (
                      <g
                        key={c.pt.id}
                        tabIndex={0}
                        onMouseEnter={() => setHoveredIdx(c.idx)}
                        onFocus={() => setHoveredIdx(c.idx)}
                        className="cursor-pointer outline-none"
                      >
                        <rect
                          x={c.x - 16}
                          y={PAD_TOP}
                          width={32}
                          height={plotHeight + PAD_BOTTOM}
                          fill="transparent"
                        />

                        {c.yBefore !== null && (
                          <circle
                            cx={c.x}
                            cy={c.yBefore}
                            r={isActive ? 5 : 3.5}
                            fill="#ffffff"
                            stroke="#d97706"
                            strokeWidth={2}
                          />
                        )}

                        {c.yAfter !== null && (
                          <circle
                            cx={c.x}
                            cy={c.yAfter}
                            r={isActive ? 5.5 : 4}
                            fill="#059669"
                            stroke="#ffffff"
                            strokeWidth={1.5}
                          />
                        )}

                        {showLabel && (
                          <text
                            x={c.x}
                            y={SVG_HEIGHT - 10}
                            textAnchor="middle"
                            className={`font-mono text-[10px] ${
                              isActive
                                ? 'fill-slate-900 font-semibold'
                                : 'fill-slate-500'
                            }`}
                          >
                            {c.pt.dateLabel}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </svg>
              </div>
            </div>
          )
        ) : activityBuckets.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50/50 px-6 py-8 text-center">
            <Activity className="h-7 w-7 text-slate-300" aria-hidden="true" />
            <p className="mt-2.5 text-sm font-semibold text-slate-800">
              Nenhuma sessão ou registro clínico contabilizado ainda
            </p>
            <p className="mt-1 max-w-md text-xs text-slate-500">
              Assim que atendimentos forem concluídos ou registros clínicos forem
              salvos, a frequência mensal aparecerá aqui.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-4 text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="inline-block h-2.5 w-2.5 rounded-xs bg-emerald-600"
                    aria-hidden="true"
                  />
                  Sessões realizadas
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="inline-block h-2.5 w-2.5 rounded-xs bg-slate-700"
                    aria-hidden="true"
                  />
                  Evoluções / registros clínicos
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="inline-block h-2.5 w-2.5 rounded-xs bg-amber-500"
                    aria-hidden="true"
                  />
                  Faltas / cancelamentos
                </span>
              </div>

              <div className="min-h-[20px] font-mono text-[11px] text-slate-700 tabular-nums">
                {activeActivityBucket ? (
                  <span>
                    <strong>{activeActivityBucket.label}</strong> · Realizadas:{' '}
                    {activeActivityBucket.completedAppointments} · Registros:{' '}
                    {activeActivityBucket.clinicalRecordsCount} · Aval.:{' '}
                    {activeActivityBucket.evaluationsCount} · Faltas/Canc.:{' '}
                    {activeActivityBucket.missedAppointments}
                  </span>
                ) : (
                  <span className="text-slate-400">
                    Passe o cursor sobre um mês para detalhar a frequência
                  </span>
                )}
              </div>
            </div>

            <div className="w-full overflow-x-auto">
              <svg
                viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
                className="h-auto w-full min-w-[460px]"
                role="img"
                aria-label="Frequência mensal de atendimentos e registros clínicos"
                onMouseLeave={() => setHoveredIdx(null)}
              >
                {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
                  const y = PAD_TOP + (1 - ratio) * plotHeight;
                  const val = Math.round(maxActivityValue * ratio);
                  return (
                    <g key={ratio}>
                      <line
                        x1={PAD_LEFT}
                        x2={SVG_WIDTH - PAD_RIGHT}
                        y1={y}
                        y2={y}
                        stroke={ratio === 0 ? '#cbd5e1' : '#e2e8f0'}
                        strokeDasharray={ratio === 0 ? undefined : '3 3'}
                        strokeWidth={1}
                      />
                      <text
                        x={PAD_LEFT - 8}
                        y={y + 3.5}
                        textAnchor="end"
                        className="fill-slate-400 font-mono text-[10px]"
                      >
                        {val}
                      </text>
                    </g>
                  );
                })}

                {activityBuckets.map((bucket, idx) => {
                  const slotW = plotWidth / activityBuckets.length;
                  const centerX = PAD_LEFT + slotW * idx + slotW / 2;
                  const barW = Math.min(16, Math.max(6, (slotW * 0.56) / 3));
                  const gap = 2;
                  const groupW = barW * 3 + gap * 2;
                  const startX = centerX - groupW / 2;
                  const baselineY = PAD_TOP + plotHeight;

                  const hCompleted =
                    (bucket.completedAppointments / maxActivityValue) *
                    plotHeight;
                  const hRecords =
                    (bucket.clinicalRecordsCount / maxActivityValue) *
                    plotHeight;
                  const hMissed =
                    (bucket.missedAppointments / maxActivityValue) * plotHeight;

                  const isActive = hoveredIdx === idx;
                  const showLabel =
                    idx === 0 ||
                    idx === activityBuckets.length - 1 ||
                    idx % activityLabelStep === 0;

                  return (
                    <g
                      key={bucket.key}
                      tabIndex={0}
                      onMouseEnter={() => setHoveredIdx(idx)}
                      onFocus={() => setHoveredIdx(idx)}
                      className="cursor-pointer outline-none"
                    >
                      {isActive && (
                        <rect
                          x={PAD_LEFT + slotW * idx + 2}
                          y={PAD_TOP}
                          width={Math.max(0, slotW - 4)}
                          height={plotHeight}
                          fill="#f8fafc"
                          rx={4}
                        />
                      )}

                      <rect
                        x={PAD_LEFT + slotW * idx}
                        y={PAD_TOP}
                        width={slotW}
                        height={plotHeight + PAD_BOTTOM}
                        fill="transparent"
                      />

                      <rect
                        x={startX}
                        y={baselineY - hCompleted}
                        width={barW}
                        height={Math.max(0, hCompleted)}
                        rx={2}
                        fill="#059669"
                      />
                      <rect
                        x={startX + barW + gap}
                        y={baselineY - hRecords}
                        width={barW}
                        height={Math.max(0, hRecords)}
                        rx={2}
                        fill="#334155"
                      />
                      <rect
                        x={startX + (barW + gap) * 2}
                        y={baselineY - hMissed}
                        width={barW}
                        height={Math.max(0, hMissed)}
                        rx={2}
                        fill="#f59e0b"
                      />

                      {showLabel && (
                        <text
                          x={centerX}
                          y={SVG_HEIGHT - 10}
                          textAnchor="middle"
                          className={`font-mono text-[10px] ${
                            isActive
                              ? 'fill-slate-900 font-semibold'
                              : 'fill-slate-500'
                          }`}
                        >
                          {bucket.label}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
