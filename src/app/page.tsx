import {
  ArrowRight,
  Building2,
  Calendar,
  Check,
  ClipboardCheck,
  FileText,
  Image as ImageIcon,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import Link from 'next/link';

import clinicCareImg from '@/assets/images/clinic_care_session_1797039588521.jpg';
import heroStudioImg from '@/assets/images/hero_physio_studio_1797039589017.jpg';
import { PLANS } from '@/lib/plans';

const CORE_MODULES = [
  {
    icon: Calendar,
    title: 'Agenda multiprofissional por unidade',
    description:
      'Grade diária e semanal por profissional, especialidade e unidade, com duração automática por tipo de atendimento e prevenção de conflitos.',
  },
  {
    icon: ClipboardCheck,
    title: 'Avaliações estruturadas e CBDF',
    description:
      'Modelos padronizados de avaliação fisioterapêutica com diagnóstico funcional CBDF, versionamento e assinatura clínica imutável.',
  },
  {
    icon: FileText,
    title: 'Evolução diária com sigilo LGPD',
    description:
      'Registro clínico com nota compartilhada para a equipe, anotações restritas ao autor, notas de retificação e dossiê oficial com a marca da clínica.',
  },
  {
    icon: Wallet,
    title: 'Financeiro operacional sem planilhas',
    description:
      'Tabela de preços por forma de pagamento (Pix, débito, crédito), pacotes de sessões, convênios, baixas parciais e fila automática de pendências.',
  },
  {
    icon: Building2,
    title: 'Multiclínica, filiais e perfis RBAC',
    description:
      'Gerencie matriz e filiais com perfis dedicados para administradores, gestores, recepção, financeiro e profissionais com privacidade garantida.',
  },
  {
    icon: ImageIcon,
    title: 'Identidade visual da sua clínica',
    description:
      'Adicione o logotipo da clínica ou do profissional autônomo para personalizar o painel de trabalho e os cabeçalhos dos prontuários exportados.',
  },
];

const WORKFLOW_STEPS = [
  {
    step: '01',
    title: 'Estruture sua clínica em minutos',
    detail:
      'Envie o logotipo da clínica ou consultório, cadastre unidades, profissionais, especialidades e tipos de atendimento com durações sob medida.',
  },
  {
    step: '02',
    title: 'Atenda sem atrito entre recepção e clínica',
    detail:
      'A recepção agenda e acompanha confirmações; ao concluir a sessão, o profissional evolui o prontuário e o financeiro recebe a pendência automaticamente.',
  },
  {
    step: '03',
    title: 'Exporte prontuários oficiais com rastreabilidade',
    detail:
      'Gere documentos normatizados (COFFITO Res. 414/2012 e CBDF) com o timbre da sua clínica, código verificador e proteção de sigilo.',
  },
];

export default function HomePage() {
  return (
    <div className="min-h-screen bg-white text-slate-900">
      <header className="sticky top-0 z-50 border-b border-slate-200/80 bg-white/95 backdrop-blur">
        <nav
          aria-label="Navegação principal"
          className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-6 px-4 sm:px-6 lg:px-8"
        >
          <Link
            href="/"
            className="inline-flex items-center gap-2.5 text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            <span
              className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-600 text-sm font-bold text-white"
              aria-hidden="true"
            >
              I
            </span>
            <span>Iatris</span>
          </Link>

          <div className="hidden items-center gap-7 text-sm font-medium text-slate-600 md:flex">
            <a
              href="#recursos"
              className="transition-colors hover:text-slate-900 whitespace-nowrap shrink-0"
            >
              Recursos
            </a>
            <a
              href="#fluxo"
              className="transition-colors hover:text-slate-900 whitespace-nowrap shrink-0"
            >
              Como funciona
            </a>
            <a
              href="#planos"
              className="transition-colors hover:text-slate-900 whitespace-nowrap shrink-0"
            >
              Planos
            </a>
            <Link
              href="/login"
              className="transition-colors hover:text-slate-900 whitespace-nowrap shrink-0"
            >
              Entrar
            </Link>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <Link
              href="/login"
              className="inline-flex h-9 items-center px-3 text-sm font-medium text-slate-700 transition-colors hover:text-slate-900 md:hidden whitespace-nowrap"
            >
              Entrar
            </Link>
            <Link
              href="/login?mode=register"
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 whitespace-nowrap shrink-0"
            >
              Começar grátis
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </nav>
      </header>

      <main>
        {/* Hero */}
        <section className="mx-auto max-w-7xl px-4 pt-12 pb-16 sm:px-6 lg:px-8 lg:pt-20 lg:pb-24">
          <div className="grid items-center gap-12 lg:grid-cols-12 lg:gap-14">
            <div className="lg:col-span-6">
              <p className="text-xs font-semibold uppercase tracking-widest text-emerald-700">
                Gestão para Fisioterapia, Pilates e Reabilitação
              </p>
              <h1 className="mt-4 text-4xl font-bold leading-[1.1] tracking-tight text-slate-900 text-balance sm:text-5xl">
                Agenda, prontuário e financeiro pensados para a rotina da clínica.
              </h1>
              <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-600 sm:text-lg">
                Do consultório individual à clínica com múltiplas unidades:
                organize horários, avaliações CBDF, evoluções com sigilo LGPD e
                recebimentos sem planilhas paralelas.
              </p>

              <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
                <Link
                  href="/login?mode=register"
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-emerald-600 px-6 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 whitespace-nowrap"
                >
                  Criar conta grátis
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <a
                  href="#fluxo"
                  className="inline-flex h-11 items-center justify-center rounded-lg border border-slate-300 bg-white px-6 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap"
                >
                  Ver fluxo da clínica
                </a>
              </div>

              <dl className="mt-10 grid grid-cols-3 gap-6 border-t border-slate-200 pt-6">
                <div>
                  <dt className="text-xs font-medium text-slate-500">
                    Normativa clínica
                  </dt>
                  <dd className="mt-1 font-mono text-sm font-semibold text-slate-900">
                    COFFITO · CBDF
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">
                    Privacidade
                  </dt>
                  <dd className="mt-1 font-mono text-sm font-semibold text-slate-900">
                    Sigilo por perfil
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">
                    Marca própria
                  </dt>
                  <dd className="mt-1 font-mono text-sm font-semibold text-slate-900">
                    Logo nos laudos
                  </dd>
                </div>
              </dl>
            </div>

            <div className="lg:col-span-6">
              <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-slate-100">
                <img
                  src={heroStudioImg.src}
                  alt="Estúdio moderno de fisioterapia e Pilates iluminado com luz natural"
                  className="aspect-[16/10] w-full object-cover"
                />
                <div className="border-t border-slate-200 bg-white px-5 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-slate-900">
                        Fluxo integrado · Matriz e Filiais
                      </p>
                      <p className="text-xs text-slate-500">
                        Agenda de sessões, avaliação funcional e cobrança conectados
                      </p>
                    </div>
                    <span className="font-mono text-xs font-semibold text-emerald-700 tabular-nums">
                      08:00 — 18:00
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Modules Grid */}
        <section
          id="recursos"
          className="border-t border-slate-200 bg-slate-50/70 py-16 sm:py-24"
        >
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold uppercase tracking-widest text-emerald-700">
                Capacidades da plataforma
              </p>
              <h2 className="mt-2 text-3xl font-bold tracking-tight text-slate-900">
                Tudo o que a operação clínica precisa no dia a dia.
              </h2>
              <p className="mt-3 text-base text-slate-600">
                Cada perfil visualiza apenas o que precisa para trabalhar com
                agilidade — sem expor prontuários para a recepção ou financeiro.
              </p>
            </div>

            <div className="mt-12 grid gap-px overflow-hidden rounded-2xl border border-slate-200 bg-slate-200 sm:grid-cols-2 lg:grid-cols-3">
              {CORE_MODULES.map((mod) => {
                const Icon = mod.icon;
                return (
                  <article key={mod.title} className="bg-white p-6 sm:p-7">
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-emerald-700">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <h3 className="mt-5 text-base font-bold text-slate-900">
                      {mod.title}
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-slate-600">
                      {mod.description}
                    </p>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        {/* Clinical Workflow + Editorial Image */}
        <section id="fluxo" className="border-t border-slate-200 py-16 sm:py-24">
          <div className="mx-auto grid max-w-7xl items-center gap-12 px-4 sm:px-6 lg:grid-cols-12 lg:px-8">
            <div className="lg:col-span-5">
              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-100">
                <img
                  src={clinicCareImg.src}
                  alt="Fisioterapeuta acompanhando paciente em exercício terapêutico na clínica"
                  className="aspect-[4/3] w-full object-cover"
                />
              </div>
            </div>

            <div className="lg:col-span-7">
              <p className="text-xs font-semibold uppercase tracking-widest text-emerald-700">
                Da primeira configuração ao prontuário oficial
              </p>
              <h2 className="mt-2 text-3xl font-bold tracking-tight text-slate-900">
                Pensado para economizar tempo entre uma sessão e outra.
              </h2>

              <ol className="mt-8 space-y-6">
                {WORKFLOW_STEPS.map((item) => (
                  <li
                    key={item.step}
                    className="flex items-start gap-4 border-b border-slate-100 pb-6 last:border-b-0 last:pb-0"
                  >
                    <span className="font-mono text-sm font-bold text-emerald-700 tabular-nums">
                      {item.step}
                    </span>
                    <div>
                      <h3 className="text-base font-bold text-slate-900">
                        {item.title}
                      </h3>
                      <p className="mt-1 text-sm leading-relaxed text-slate-600">
                        {item.detail}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>

              <div className="mt-8 flex items-center gap-3 text-xs text-slate-600">
                <ShieldCheck
                  className="h-4 w-4 shrink-0 text-emerald-700"
                  aria-hidden="true"
                />
                <span>
                  Pendências financeiras nunca bloqueiam o atendimento clínico nem o
                  registro de evolução.
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Plans Comparison */}
        <section
          id="planos"
          className="border-t border-slate-200 bg-slate-50/70 py-16 sm:py-24"
        >
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold uppercase tracking-widest text-emerald-700">
                Planos transparentes
              </p>
              <h2 className="mt-2 text-3xl font-bold tracking-tight text-slate-900">
                Comece sem custo e acompanhe o crescimento da sua equipe.
              </h2>
              <p className="mt-3 text-base text-slate-600">
                Escolha a capacidade ideal de profissionais e pacientes ativos. Você
                pode ajustar seu plano diretamente nas configurações da clínica.
              </p>
            </div>

            <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {PLANS.map((plan) => {
                const highlight = plan.slug === 'pro';
                return (
                  <article
                    key={plan.slug}
                    className={`flex flex-col justify-between rounded-2xl border bg-white p-6 ${
                      highlight
                        ? 'border-emerald-600 ring-1 ring-emerald-600'
                        : 'border-slate-200'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-lg font-bold text-slate-900">
                          {plan.name}
                        </h3>
                        {highlight && (
                          <span className="text-xs font-semibold text-emerald-700">
                            Mais escolhido
                          </span>
                        )}
                      </div>
                      <p className="mt-2 text-sm leading-relaxed text-slate-600">
                        {plan.description}
                      </p>

                      <dl className="mt-6 space-y-2.5 border-t border-slate-100 pt-5 text-sm">
                        <div className="flex items-center justify-between gap-2">
                          <dt className="text-slate-500">Profissionais</dt>
                          <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                            {plan.max_professionals ?? 'Sob medida'}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <dt className="text-slate-500">Pacientes ativos</dt>
                          <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                            {plan.max_patients ?? 'Sob medida'}
                          </dd>
                        </div>
                      </dl>

                      <ul className="mt-5 space-y-2 text-xs text-slate-600">
                        <li className="flex items-center gap-2">
                          <Check
                            className="h-3.5 w-3.5 shrink-0 text-emerald-700"
                            aria-hidden="true"
                          />
                          Agenda, prontuário CBDF e financeiro
                        </li>
                        <li className="flex items-center gap-2">
                          <Check
                            className="h-3.5 w-3.5 shrink-0 text-emerald-700"
                            aria-hidden="true"
                          />
                          Logo da clínica e exportação oficial
                        </li>
                      </ul>
                    </div>

                    <Link
                      href={`/login?mode=register`}
                      className={`mt-6 inline-flex h-10 w-full items-center justify-center rounded-lg px-4 text-sm font-semibold transition-colors whitespace-nowrap ${
                        highlight
                          ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                          : 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      {plan.is_on_demand ? 'Solicitar capacidade' : `Começar no ${plan.name}`}
                    </Link>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        {/* Closing CTA */}
        <section className="border-t border-slate-200 bg-emerald-50/70 px-4 py-16 text-center sm:px-6 sm:py-20">
          <div className="mx-auto max-w-2xl">
            <h2 className="text-3xl font-bold tracking-tight text-slate-900">
              Pronto para organizar sua clínica com clareza?
            </h2>
            <p className="mt-3 text-base text-slate-600">
              Crie sua conta, envie o logotipo da sua clínica e faça o primeiro
              agendamento em poucos minutos.
            </p>
            <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row">
              <Link
                href="/login?mode=register"
                className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-emerald-600 px-6 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 whitespace-nowrap"
              >
                Criar conta grátis
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                href="/login"
                className="inline-flex h-11 items-center justify-center rounded-lg border border-slate-300 bg-white px-6 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap"
              >
                Já tenho conta
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white px-4 py-8 sm:px-6 lg:px-8">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 text-xs text-slate-500 sm:flex-row">
          <p>© 2026 Iatris · Gestão clínica para fisioterapeutas e estúdios</p>
          <div className="flex items-center gap-5">
            <a href="#recursos" className="hover:text-slate-800">
              Recursos
            </a>
            <a href="#planos" className="hover:text-slate-800">
              Planos
            </a>
            <Link href="/login" className="hover:text-slate-800">
              Acessar painel
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
