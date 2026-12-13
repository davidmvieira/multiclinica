'use client';

import { TrendingUp } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

import type { RoleDashboardConfig } from '@/lib/dashboard/config';
import { formatBrlFromCents } from '@/lib/financeiro/server';
import type {
  DashboardEvolutionPoint,
  DashboardPeriodFilter,
} from '@/types/dashboard';

type EvolutionChartMode = 'appointments' | 'clinical' | 'financial';

interface DashboardEvolutionChartProps {
  series: DashboardEvolutionPoint[];
  granularity: 'day' | 'month';
  period: DashboardPeriodFilter;
  visibility: RoleDashboardConfig;
  isProfessionalView: boolean;
  finalizedEvolutionsCount: number;
  avgEvaImprovement: number | null;
}

const SVG_WIDTH = 780;
const SVG_HEIGHT = 240;
const PAD_LEFT = 48;
const PAD_RIGHT = 40;
const PAD_TOP = 20;
const PAD_BOTTOM = 34;

function formatCompactBrlAxis(cents: number): string {
  const reais = cents / 100;
  if (reais === 0) return 'R$0';
  if (reais >= 1000) {
    const k = reais / 1000;
    return `R$${Number.isInteger(k) ? k : k.toFixed(1)}k`;
  }
  return `R$${Math.round(reais)}`;
}

export default function DashboardEvolutionChart({
  series,
  granularity,
  period,
  visibility,
  isProfessionalView,
  finalizedEvolutionsCount,
  avgEvaImprovement,
}: DashboardEvolutionChartProps) {
  const availableModes = useMemo(() => {
    const modes: Array<{ id: EvolutionChartMode; label: string }> = [];
    if (visibility.show_appointments_metrics) {
      modes.push({ id: 'appointments', label: 'Atendimentos' });
    }
    if (visibility.show_clinical_pendencies) {
      modes.push({ id: 'clinical', label: 'Evolução Clínica & EVA' });
    }
    if (visibility.show_financial_summary) {
      modes.push({ id: 'financial', label: 'Arrecadação' });
    }
    return modes;
  }, [
    visibility.show_appointments_metrics,
    visibility.show_clinical_pendencies,
    visibility.show_financial_summary,
  ]);

  const hasClinicalPoints = useMemo(
    () =>
      series.some((p) => p.finalizedEvolutions > 0 || p.evaSampleCount > 0),
    [series]
  );

  const preferredDefaultMode: EvolutionChartMode | null = useMemo(() => {
    if (availableModes.length === 0) return null;
    if (
      isProfessionalView &&
      visibility.show_clinical_pendencies &&
      hasClinicalPoints
    ) {
      return 'clinical';
    }
    return availableModes[0].id;
  }, [
    availableModes,
    hasClinicalPoints,
    isProfessionalView,
    visibility.show_clinical_pendencies,
  ]);

  const [selectedMode, setSelectedMode] = useState<EvolutionChartMode | null>(
    preferredDefaultMode
  );
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  useEffect(() => {
    if (availableModes.length === 0) {
      setSelectedMode(null);
      return;
    }
    if (
      !selectedMode ||
      !availableModes.some((m) => m.id === selectedMode)
    ) {
      setSelectedMode(preferredDefaultMode);
    }
  }, [availableModes, preferredDefaultMode, selectedMode]);

  const activeMode = selectedMode ?? availableModes[0]?.id ?? null;

  const plotWidth = SVG_WIDTH - PAD_LEFT - PAD_RIGHT;
  const plotHeight = SVG_HEIGHT - PAD_TOP - PAD_BOTTOM;

  const hasAnyAppointments = useMemo(
    () => series.some((p) => p.totalAppointments > 0),
    [series]
  );
  const hasAnyFinancial = useMemo(
    () => series.some((p) => p.expectedCents > 0 || p.receivedCents > 0),
    [series]
  );

  const maxAppointmentsVal = useMemo(() => {
    let max = 1;
    for (const p of series) {
      max = Math.max(
        max,
        p.totalAppointments,
        p.completedAppointments,
        p.missedAppointments
      );
    }
    if (max <= 4) return 4;
    return Math.ceil(max / 2) * 2;
  }, [series]);

  const maxEvolutionsVal = useMemo(() => {
    let max = 1;
    for (const p of series) {
      max = Math.max(max, p.finalizedEvolutions);
    }
    if (max <= 4) return 4;
    return Math.ceil(max / 2) * 2;
  }, [series]);

  const maxRevenueCents = useMemo(() => {
    let max = 10_000; // R$ 100 minimum ceiling
    for (const p of series) {
      max = Math.max(max, p.expectedCents, p.receivedCents);
    }
    // Round up cleanly
    const reais = max / 100;
    const step = reais <= 500 ? 100 : reais <= 2000 ? 500 : 1000;
    return Math.ceil(reais / step) * step * 100;
  }, [series]);

  const evaPoints = useMemo(() => {
    const count = series.length;
    if (count === 0) return [];
    const slotW = plotWidth / count;
    return series.map((p, idx) => {
      const x = PAD_LEFT + slotW * idx + slotW / 2;
      const yBefore =
        p.avgEvaBefore !== null
          ? PAD_TOP + ((10 - p.avgEvaBefore) / 10) * plotHeight
          : null;
      const yAfter =
        p.avgEvaAfter !== null
          ? PAD_TOP + ((10 - p.avgEvaAfter) / 10) * plotHeight
          : null;
      return { p, idx, x, yBefore, yAfter };
    });
  }, [plotHeight, plotWidth, series]);

  const evaBeforePath = useMemo(() => {
    let d = '';
    for (const pt of evaPoints) {
      if (pt.yBefore === null) continue;
      d += d === '' ? `M ${pt.x} ${pt.yBefore}` : ` L ${pt.x} ${pt.yBefore}`;
    }
    return d;
  }, [evaPoints]);

  const evaAfterPath = useMemo(() => {
    let d = '';
    for (const pt of evaPoints) {
      if (pt.yAfter === null) continue;
      d += d === '' ? `M ${pt.x} ${pt.yAfter}` : ` L ${pt.x} ${pt.yAfter}`;
    }
    return d;
  }, [evaPoints]);

  if (!activeMode || availableModes.length === 0) {
    return null;
  }

  const activePoint =
    hoveredIdx !== null ? series[hoveredIdx] ?? null : null;
  const xLabelStep = series.length > 10 ? Math.ceil(series.length / 8) : 1;

  const hasDataForActiveMode =
    activeMode === 'appointments'
      ? hasAnyAppointments
      : activeMode === 'clinical'
        ? hasClinicalPoints
        : hasAnyFinancial;

  return (
    <section
      aria-label="Gráfico de evolução do painel"
      className="rounded-xl border border-slate-200 bg-white"
    >
      {/* Header */}
      <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <TrendingUp
              className="h-4 w-4 text-emerald-700"
              aria-hidden="true"
            />
            <h2 className="text-sm font-bold text-slate-900">
              {isProfessionalView
                ? 'Gráfico de evolução profissional'
                : 'Gráfico de evolução da clínica'}
            </h2>
            <span className="text-xs text-slate-400">·</span>
            <span className="text-xs font-medium text-slate-500">
              {granularity === 'day' ? 'Série diária' : 'Série mensal'}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            {activeMode === 'appointments'
              ? 'Volume de atendimentos agendados, realizados e ausências no período filtrado.'
              : activeMode === 'clinical'
                ? `${finalizedEvolutionsCount} evolução(ões) clínica(s) concluída(s)${
                    avgEvaImprovement !== null
                      ? ` · Variação média EVA: ${avgEvaImprovement > 0 ? '-' : '+'}${Math.abs(avgEvaImprovement)} pts`
                      : ''
                  }.`
                : 'Comparativo cronológico entre receita prevista e recebida confirmada.'}
          </p>
        </div>

        {availableModes.length > 1 && (
          <div
            role="tablist"
            aria-label="Indicador do gráfico de evolução"
            className="inline-flex flex-wrap items-center gap-1 self-start rounded-lg border border-slate-200 bg-slate-50 p-1 lg:self-auto"
          >
            {availableModes.map((modeOption) => (
              <button
                key={modeOption.id}
                type="button"
                role="tab"
                aria-selected={activeMode === modeOption.id}
                onClick={() => {
                  setSelectedMode(modeOption.id);
                  setHoveredIdx(null);
                }}
                className={`h-7 cursor-pointer rounded-md px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  activeMode === modeOption.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {modeOption.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Chart Canvas */}
      <div className="p-5">
        {period === 'day' && series.length <= 1 && (
          <p className="mb-3 text-xs text-slate-500">
            Exibindo apenas o dia de hoje. Selecione <strong>7 dias</strong> ou{' '}
            <strong>Este mês</strong> acima para acompanhar a evolução ao longo
            dos dias.
          </p>
        )}

        {!hasDataForActiveMode ? (
          <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50/50 px-6 py-10 text-center">
            <TrendingUp
              className="h-7 w-7 text-slate-300"
              aria-hidden="true"
            />
            <p className="mt-2.5 text-sm font-semibold text-slate-800">
              {activeMode === 'appointments'
                ? 'Sem atendimentos registrados para o filtro atual'
                : activeMode === 'clinical'
                  ? 'Sem evoluções clínicas concluídas no período filtrado'
                  : 'Sem movimentação financeira registrada no período filtrado'}
            </p>
            <p className="mt-1 max-w-md text-xs text-slate-500">
              Ajuste os filtros de período, unidade, profissional ou
              especialidade acima para visualizar a curva de evolução.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {/* Legend & Hover Inspection */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-4 text-slate-600">
                {activeMode === 'appointments' && (
                  <>
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="inline-block h-2.5 w-2.5 rounded-xs bg-slate-300"
                        aria-hidden="true"
                      />
                      Total agendado
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="inline-block h-2.5 w-2.5 rounded-xs bg-emerald-600"
                        aria-hidden="true"
                      />
                      Realizados
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="inline-block h-2.5 w-2.5 rounded-xs bg-amber-500"
                        aria-hidden="true"
                      />
                      Faltas / cancelados
                    </span>
                  </>
                )}

                {activeMode === 'clinical' && (
                  <>
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="inline-block h-2.5 w-2.5 rounded-xs bg-slate-200"
                        aria-hidden="true"
                      />
                      Evoluções concluídas
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="inline-block h-0.5 w-4 border-t-2 border-dashed border-amber-600"
                        aria-hidden="true"
                      />
                      EVA média pré
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="inline-block h-0.5 w-4 bg-emerald-600"
                        aria-hidden="true"
                      />
                      EVA média pós
                    </span>
                  </>
                )}

                {activeMode === 'financial' && (
                  <>
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="inline-block h-2.5 w-2.5 rounded-xs bg-slate-300"
                        aria-hidden="true"
                      />
                      Previsto
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="inline-block h-2.5 w-2.5 rounded-xs bg-emerald-600"
                        aria-hidden="true"
                      />
                      Recebido
                    </span>
                  </>
                )}
              </div>

              <div className="min-h-[20px] font-mono text-[11px] text-slate-700 tabular-nums">
                {activePoint ? (
                  activeMode === 'appointments' ? (
                    <span>
                      <strong>{activePoint.label}</strong> · Total:{' '}
                      {activePoint.totalAppointments} · Realizados:{' '}
                      {activePoint.completedAppointments} · Faltas/Canc.:{' '}
                      {activePoint.missedAppointments}
                    </span>
                  ) : activeMode === 'clinical' ? (
                    <span>
                      <strong>{activePoint.label}</strong> · Evoluções:{' '}
                      {activePoint.finalizedEvolutions} · EVA Pré:{' '}
                      {activePoint.avgEvaBefore ?? '—'} · EVA Pós:{' '}
                      {activePoint.avgEvaAfter ?? '—'}
                    </span>
                  ) : (
                    <span>
                      <strong>{activePoint.label}</strong> · Previsto:{' '}
                      {formatBrlFromCents(activePoint.expectedCents)} ·
                      Recebido: {formatBrlFromCents(activePoint.receivedCents)}
                    </span>
                  )
                ) : (
                  <span className="text-slate-400">
                    Passe o cursor sobre o gráfico para detalhar o período
                  </span>
                )}
              </div>
            </div>

            {/* SVG Canvas */}
            <div className="w-full overflow-x-auto">
              <svg
                viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
                className="h-auto w-full min-w-[480px]"
                role="img"
                aria-label="Gráfico de evolução temporal do painel"
                onMouseLeave={() => setHoveredIdx(null)}
              >
                {/* Y Gridlines */}
                {activeMode === 'clinical'
                  ? [0, 2, 4, 6, 8, 10].map((evaVal) => {
                      const y = PAD_TOP + ((10 - evaVal) / 10) * plotHeight;
                      return (
                        <g key={evaVal}>
                          <line
                            x1={PAD_LEFT}
                            x2={SVG_WIDTH - PAD_RIGHT}
                            y1={y}
                            y2={y}
                            stroke={evaVal === 0 ? '#cbd5e1' : '#e2e8f0'}
                            strokeDasharray={evaVal === 0 ? undefined : '3 3'}
                            strokeWidth={1}
                          />
                          <text
                            x={PAD_LEFT - 8}
                            y={y + 3.5}
                            textAnchor="end"
                            className="fill-slate-400 font-mono text-[10px]"
                          >
                            {evaVal}
                          </text>
                        </g>
                      );
                    })
                  : [0, 0.25, 0.5, 0.75, 1].map((ratio) => {
                      const y = PAD_TOP + (1 - ratio) * plotHeight;
                      const label =
                        activeMode === 'appointments'
                          ? String(Math.round(maxAppointmentsVal * ratio))
                          : formatCompactBrlAxis(
                              Math.round(maxRevenueCents * ratio)
                            );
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
                            {label}
                          </text>
                        </g>
                      );
                    })}

                {/* Right Y Axis ticks for Clinical Evolutions count */}
                {activeMode === 'clinical' &&
                  [0, 0.5, 1].map((ratio) => {
                    const y = PAD_TOP + (1 - ratio) * plotHeight;
                    const countVal = Math.round(maxEvolutionsVal * ratio);
                    return (
                      <text
                        key={`r-${ratio}`}
                        x={SVG_WIDTH - PAD_RIGHT + 8}
                        y={y + 3.5}
                        textAnchor="start"
                        className="fill-slate-400 font-mono text-[10px]"
                      >
                        {countVal}ev
                      </text>
                    );
                  })}

                {/* Series Rendering */}
                {series.map((pt, idx) => {
                  const slotW = plotWidth / Math.max(1, series.length);
                  const centerX = PAD_LEFT + slotW * idx + slotW / 2;
                  const baselineY = PAD_TOP + plotHeight;
                  const isActive = hoveredIdx === idx;
                  const showLabel =
                    idx === 0 ||
                    idx === series.length - 1 ||
                    idx % xLabelStep === 0;

                  if (activeMode === 'appointments') {
                    const barW = Math.min(14, Math.max(3, (slotW * 0.65) / 3));
                    const gap = slotW > 24 ? 2 : 1;
                    const groupW = barW * 3 + gap * 2;
                    const startX = centerX - groupW / 2;
                    const hTotal =
                      (pt.totalAppointments / maxAppointmentsVal) * plotHeight;
                    const hDone =
                      (pt.completedAppointments / maxAppointmentsVal) *
                      plotHeight;
                    const hMiss =
                      (pt.missedAppointments / maxAppointmentsVal) * plotHeight;

                    return (
                      <g
                        key={pt.key}
                        tabIndex={0}
                        onMouseEnter={() => setHoveredIdx(idx)}
                        onFocus={() => setHoveredIdx(idx)}
                        className="cursor-pointer outline-none"
                      >
                        {isActive && (
                          <rect
                            x={PAD_LEFT + slotW * idx + 1}
                            y={PAD_TOP}
                            width={Math.max(0, slotW - 2)}
                            height={plotHeight}
                            fill="#f8fafc"
                            rx={3}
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
                          y={baselineY - hTotal}
                          width={barW}
                          height={Math.max(0, hTotal)}
                          rx={1.5}
                          fill="#cbd5e1"
                        />
                        <rect
                          x={startX + barW + gap}
                          y={baselineY - hDone}
                          width={barW}
                          height={Math.max(0, hDone)}
                          rx={1.5}
                          fill="#059669"
                        />
                        <rect
                          x={startX + (barW + gap) * 2}
                          y={baselineY - hMiss}
                          width={barW}
                          height={Math.max(0, hMiss)}
                          rx={1.5}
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
                            {pt.label}
                          </text>
                        )}
                      </g>
                    );
                  }

                  if (activeMode === 'financial') {
                    const barW = Math.min(18, Math.max(4, (slotW * 0.58) / 2));
                    const gap = slotW > 20 ? 2 : 1;
                    const groupW = barW * 2 + gap;
                    const startX = centerX - groupW / 2;
                    const hExpected =
                      (pt.expectedCents / maxRevenueCents) * plotHeight;
                    const hReceived =
                      (pt.receivedCents / maxRevenueCents) * plotHeight;

                    return (
                      <g
                        key={pt.key}
                        tabIndex={0}
                        onMouseEnter={() => setHoveredIdx(idx)}
                        onFocus={() => setHoveredIdx(idx)}
                        className="cursor-pointer outline-none"
                      >
                        {isActive && (
                          <rect
                            x={PAD_LEFT + slotW * idx + 1}
                            y={PAD_TOP}
                            width={Math.max(0, slotW - 2)}
                            height={plotHeight}
                            fill="#f8fafc"
                            rx={3}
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
                          y={baselineY - hExpected}
                          width={barW}
                          height={Math.max(0, hExpected)}
                          rx={1.5}
                          fill="#cbd5e1"
                        />
                        <rect
                          x={startX + barW + gap}
                          y={baselineY - hReceived}
                          width={barW}
                          height={Math.max(0, hReceived)}
                          rx={1.5}
                          fill="#059669"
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
                            {pt.label}
                          </text>
                        )}
                      </g>
                    );
                  }

                  // Clinical mode background bars (evolutions count)
                  const barW = Math.min(24, Math.max(5, slotW * 0.45));
                  const hEvols =
                    (pt.finalizedEvolutions / maxEvolutionsVal) * plotHeight;

                  return (
                    <g
                      key={pt.key}
                      tabIndex={0}
                      onMouseEnter={() => setHoveredIdx(idx)}
                      onFocus={() => setHoveredIdx(idx)}
                      className="cursor-pointer outline-none"
                    >
                      {isActive && (
                        <line
                          x1={centerX}
                          x2={centerX}
                          y1={PAD_TOP}
                          y2={baselineY}
                          stroke="#94a3b8"
                          strokeWidth={1}
                          strokeDasharray="2 2"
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
                        x={centerX - barW / 2}
                        y={baselineY - hEvols}
                        width={barW}
                        height={Math.max(0, hEvols)}
                        rx={2}
                        fill={isActive ? '#cbd5e1' : '#e2e8f0'}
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
                          {pt.label}
                        </text>
                      )}
                    </g>
                  );
                })}

                {/* EVA lines & points overlay on Clinical mode */}
                {activeMode === 'clinical' && (
                  <g className="pointer-events-none">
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
                    {evaPoints.map((pt) => {
                      const isActive = hoveredIdx === pt.idx;
                      return (
                        <g key={`eva-${pt.p.key}`}>
                          {pt.yBefore !== null && (
                            <circle
                              cx={pt.x}
                              cy={pt.yBefore}
                              r={isActive ? 5 : 3.5}
                              fill="#ffffff"
                              stroke="#d97706"
                              strokeWidth={2}
                            />
                          )}
                          {pt.yAfter !== null && (
                            <circle
                              cx={pt.x}
                              cy={pt.yAfter}
                              r={isActive ? 5.5 : 4}
                              fill="#059669"
                              stroke="#ffffff"
                              strokeWidth={1.5}
                            />
                          )}
                        </g>
                      );
                    })}
                  </g>
                )}
              </svg>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
