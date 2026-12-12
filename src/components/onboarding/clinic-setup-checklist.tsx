'use client';

import {
  ArrowRight,
  Building2,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Image as ImageIcon,
  Stethoscope,
  Users,
  Wallet,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';

import type { SettingsPayload } from '@/types/settings';

interface ChecklistStep {
  id: string;
  title: string;
  description: string;
  href: string;
  ctaLabel: string;
  completed: boolean;
  icon: typeof Building2;
}

export default function ClinicSetupChecklist() {
  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState<SettingsPayload | null>(null);
  const [hasAppointments, setHasAppointments] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    let active = true;

    async function load() {
      try {
        const [settingsRes, agendaRes] = await Promise.all([
          fetch('/api/settings', { cache: 'no-store' }),
          fetch('/api/agenda', { cache: 'no-store' }),
        ]);

        if (!active) return;

        if (settingsRes.ok) {
          const data = (await settingsRes.json()) as SettingsPayload;
          setSettings(data);
          if (data.organization?.id) {
            try {
              const saved = window.localStorage.getItem(
                `iatris_onboarding_collapsed_${data.organization.id}`
              );
              if (saved === '1') setCollapsed(true);
            } catch {
              // Ignore storage access errors
            }
          }
        }

        if (agendaRes.ok) {
          const agendaData = await agendaRes.json();
          if (
            Array.isArray(agendaData.appointments) &&
            agendaData.appointments.length > 0
          ) {
            setHasAppointments(true);
          }
        }
      } catch {
        // Non-blocking checklist load
      } finally {
        if (active) setLoading(false);
      }
    }

    void load();
    const handleRefresh = () => void load();
    window.addEventListener('iatris:org-changed', handleRefresh);
    return () => {
      active = false;
      window.removeEventListener('iatris:org-changed', handleRefresh);
    };
  }, []);

  const steps: ChecklistStep[] = useMemo(() => {
    if (!settings || settings.needsBootstrap || !settings.organization) {
      return [];
    }
    const org = settings.organization;
    const activeUnits = settings.units.filter((u) => u.is_active).length;
    const activeProfs = settings.professionals.filter((p) => p.is_active).length;
    const activeServices = settings.services.filter(
      (s) => s.is_active !== false
    ).length;

    return [
      {
        id: 'branding',
        title: 'Identidade visual e logotipo',
        description:
          'Personalize o nome da clínica e envie seu logo para cabeçalhos e prontuários.',
        href: '/configuracoes?tab=clinic',
        ctaLabel: 'Enviar logo',
        completed: Boolean(org.logo_url),
        icon: ImageIcon,
      },
      {
        id: 'units',
        title: 'Unidades de atendimento',
        description:
          'Confirme sua unidade matriz ou adicione filiais com fuso horário.',
        href: '/configuracoes?tab=units',
        ctaLabel: 'Gerenciar unidades',
        completed: activeUnits > 0,
        icon: Building2,
      },
      {
        id: 'professionals',
        title: 'Profissionais e especialidades',
        description:
          'Cadastre fisioterapeutas ou equipe com especialidades e duração por unidade.',
        href: '/configuracoes?tab=professionals',
        ctaLabel: 'Configurar equipe',
        completed: activeProfs > 0,
        icon: Stethoscope,
      },
      {
        id: 'services',
        title: 'Tipos de atendimento',
        description:
          'Defina avaliações, sessões avulsas, pacotes e convênios aceitos.',
        href: '/configuracoes?tab=services',
        ctaLabel: 'Definir tipos',
        completed: activeServices > 0,
        icon: ClipboardList,
      },
      {
        id: 'patients',
        title: 'Primeiro paciente cadastrado',
        description:
          'Registre o cadastro completo com CPF, telefone e contatos de emergência.',
        href: '/pacientes',
        ctaLabel: 'Abrir pacientes',
        completed: settings.patientCount > 0,
        icon: Users,
      },
      {
        id: 'agenda',
        title: 'Primeiro agendamento e financeiro',
        description:
          'Agende uma sessão e ajuste sua tabela de valores por modalidade.',
        href: hasAppointments ? '/financeiro' : '/agenda',
        ctaLabel: hasAppointments ? 'Abrir financeiro' : 'Abrir agenda',
        completed: hasAppointments,
        icon: hasAppointments ? Wallet : Calendar,
      },
    ];
  }, [settings, hasAppointments]);

  function toggleCollapsed() {
    const next = !collapsed;
    setCollapsed(next);
    if (settings?.organization?.id) {
      try {
        window.localStorage.setItem(
          `iatris_onboarding_collapsed_${settings.organization.id}`,
          next ? '1' : '0'
        );
      } catch {
        // Ignore storage errors
      }
    }
  }

  if (loading) {
    return (
      <div className="h-24 animate-pulse rounded-xl border border-slate-200 bg-slate-50" />
    );
  }

  // If clinic hasn't been initialized yet, offer a direct welcoming starter CTA
  if (settings?.needsBootstrap) {
    return (
      <section className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
              Primeiros passos
            </p>
            <h2 className="mt-1 text-lg font-bold text-slate-900">
              Prepare sua clínica em menos de 2 minutos
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Defina o nome da clínica, crie sua unidade principal e libere
              imediatamente a agenda, prontuários e controle financeiro.
            </p>
          </div>
          <Link
            href="/configuracoes?tab=clinic"
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-emerald-600 px-5 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 whitespace-nowrap shrink-0"
          >
            Configurar minha clínica
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </section>
    );
  }

  if (!settings || !settings.isAdmin || steps.length === 0) {
    return null;
  }

  const completedCount = steps.filter((s) => s.completed).length;
  const allDone = completedCount === steps.length;
  const percent = Math.round((completedCount / steps.length) * 100);

  return (
    <section
      aria-label="Guia de implantação da clínica"
      className="rounded-xl border border-slate-200 bg-white"
    >
      <div className="flex flex-col gap-3 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-bold text-slate-900">
              {allDone
                ? 'Clínica pronta para operar'
                : 'Primeiros passos da clínica'}
            </h2>
            <span className="text-slate-300" aria-hidden="true">
              ·
            </span>
            <span className="font-mono text-xs font-semibold text-emerald-700 tabular-nums">
              {completedCount}/{steps.length} concluídos
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            {allDone
              ? 'Sua estrutura básica está configurada. Use os atalhos abaixo para ajustes rápidos.'
              : 'Siga a ordem recomendada para deixar agenda, prontuário e financeiro prontos.'}
          </p>
          <div className="mt-2.5 h-1.5 w-full max-w-md overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-emerald-600 transition-all duration-300"
              style={{ width: `${percent}%` }}
            />
          </div>
        </div>

        <button
          type="button"
          onClick={toggleCollapsed}
          className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 self-start rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 sm:self-center whitespace-nowrap shrink-0"
        >
          {collapsed ? (
            <>
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              Mostrar checklist
            </>
          ) : (
            <>
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              Recolher
            </>
          )}
        </button>
      </div>

      {!collapsed && (
        <div className="grid gap-px bg-slate-100 sm:grid-cols-2 lg:grid-cols-3">
          {steps.map((step) => {
            const Icon = step.icon;
            return (
              <div
                key={step.id}
                className="flex flex-col justify-between gap-3 bg-white p-4"
              >
                <div className="flex items-start gap-3">
                  <span
                    className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${
                      step.completed
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                        : 'border-slate-200 bg-slate-50 text-slate-600'
                    }`}
                  >
                    {step.completed ? (
                      <Check className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <h3
                      className={`text-sm font-semibold ${
                        step.completed ? 'text-slate-600' : 'text-slate-900'
                      }`}
                    >
                      {step.title}
                    </h3>
                    <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
                      {step.description}
                    </p>
                  </div>
                </div>

                <div className="pl-10">
                  <Link
                    href={step.href}
                    className={`inline-flex items-center gap-1 text-xs font-semibold transition-colors ${
                      step.completed
                        ? 'text-slate-600 hover:text-emerald-700'
                        : 'text-emerald-700 hover:text-emerald-800'
                    }`}
                  >
                    <span>{step.completed ? 'Revisar' : step.ctaLabel}</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
