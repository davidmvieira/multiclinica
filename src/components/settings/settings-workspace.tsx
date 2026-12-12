'use client';

import {
  AlertCircle,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  Copy,
  Database,
  LayoutDashboard,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Stethoscope,
  Trash2,
  UserCheck,
  UserX,
  Users,
} from 'lucide-react';
import { motion } from 'motion/react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';

import AgendaSqlSetup from '@/components/agenda/agenda-sql-setup';
import AdminProfessionalModal from '@/components/settings/admin-professional-modal';
import UnitModal from '@/components/settings/unit-modal';
import UserModal from '@/components/settings/user-modal';
import PlanSettingsPanel from '@/components/supabase/plan-settings-panel';
import LogoUploader from '@/components/ui/logo-uploader';
import { ROLE_LABELS } from '@/lib/agenda/constants';
import { getSafeLogoSrc } from '@/lib/branding/logo';
import {
  CONFIGURABLE_DASHBOARD_ROLES,
  type ConfigurableDashboardRole,
  DEFAULT_DASHBOARD_CONFIG,
  type OrganizationDashboardConfig,
  type RoleDashboardConfig,
  sanitizeDashboardConfig,
} from '@/lib/dashboard/config';
import { BILLING_ORIGIN_META } from '@/lib/financeiro/server';
import type { AgendaService, AgendaSpecialty, MemberRole } from '@/types/agenda';
import type { BillingOrigin } from '@/types/financeiro';
import type {
  SettingsMember,
  SettingsPayload,
  SettingsProfessional,
  SettingsUnit,
} from '@/types/settings';

type SettingsTab =
  | 'users'
  | 'professionals'
  | 'units'
  | 'services'
  | 'dashboard'
  | 'clinic';

type ConfirmAction =
  | { type: 'remove_user'; member: SettingsMember }
  | { type: 'delete_unit'; unit: SettingsUnit };

const TIMEZONE_LABELS: Record<string, string> = {
  'America/Sao_Paulo': 'Brasília / São Paulo (UTC-3)',
  'America/Fortaleza': 'Nordeste / Fortaleza (UTC-3)',
  'America/Belem': 'Belém / Pará (UTC-3)',
  'America/Manaus': 'Manaus / Amazonas (UTC-4)',
  'America/Cuiaba': 'Cuiabá / Mato Grosso (UTC-4)',
  'America/Rio_Branco': 'Rio Branco / Acre (UTC-5)',
};

export default function SettingsWorkspace() {
  const router = useRouter();
  const [tab, setTab] = useState<SettingsTab>('users');
  const [payload, setPayload] = useState<SettingsPayload | null>(null);
  const [setupMode, setSetupMode] = useState<
    'table_not_found' | 'needs_bootstrap' | null
  >(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Directory filters
  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState<string>('all');
  const [profSearch, setProfSearch] = useState('');
  const [profUnitFilter, setProfUnitFilter] = useState<string>('all');
  const [profStatusFilter, setProfStatusFilter] = useState<
    'all' | 'active' | 'inactive'
  >('all');
  const [unitSearch, setUnitSearch] = useState('');

  // Clinic profile form
  const [clinicName, setClinicName] = useState('');
  const [clinicTimezone, setClinicTimezone] = useState('America/Sao_Paulo');
  const [clinicLogoUrl, setClinicLogoUrl] = useState<string | null>(null);
  const [savingClinic, setSavingClinic] = useState(false);
  const [savingClinicLogo, setSavingClinicLogo] = useState(false);

  // Modals
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<SettingsMember | null>(
    null
  );
  const [profModalOpen, setProfModalOpen] = useState(false);
  const [editingProf, setEditingProf] = useState<SettingsProfessional | null>(
    null
  );
  const [unitModalOpen, setUnitModalOpen] = useState(false);
  const [editingUnit, setEditingUnit] = useState<SettingsUnit | null>(null);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(
    null
  );
  const [confirmLoading, setConfirmLoading] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [copiedSettingsSql, setCopiedSettingsSql] = useState(false);
  const [copiedSection6Sql, setCopiedSection6Sql] = useState(false);
  const [copiedSection11Sql, setCopiedSection11Sql] = useState(false);
  const [copiedSection12Sql, setCopiedSection12Sql] = useState(false);
  const [copiedSection13Sql, setCopiedSection13Sql] = useState(false);
  const [dashboardConfig, setDashboardConfig] =
    useState<OrganizationDashboardConfig>(DEFAULT_DASHBOARD_CONFIG);
  const [savingDashboardConfig, setSavingDashboardConfig] = useState(false);
  const [newClinicName, setNewClinicName] = useState('');
  const [creatingClinic, setCreatingClinic] = useState(false);

  // Tipos de Atendimento state
  const [serviceSearch, setServiceSearch] = useState('');
  const [serviceStatusFilter, setServiceStatusFilter] = useState<
    'all' | 'active' | 'inactive'
  >('active');
  const [serviceFormOpen, setServiceFormOpen] = useState(false);
  const [editingService, setEditingService] = useState<AgendaService | null>(
    null
  );
  const [svcName, setSvcName] = useState('');
  const [svcSpecialtyId, setSvcSpecialtyId] = useState('');
  const [svcUnitId, setSvcUnitId] = useState('');
  const [svcProfessionalId, setSvcProfessionalId] = useState('');
  const [svcDuration, setSvcDuration] = useState(30);
  const [svcBillingOrigin, setSvcBillingOrigin] =
    useState<BillingOrigin>('particular_single');
  const [svcPackageSessions, setSvcPackageSessions] = useState(10);
  const [savingService, setSavingService] = useState(false);

  const loadSettings = useCallback(
    async (customNotice?: string) => {
      setLoading(true);
      setError(null);
      if (customNotice) setNotice(customNotice);

      try {
        const res = await fetch('/api/settings', { cache: 'no-store' });
        if (res.status === 401) {
          router.replace('/login');
          return;
        }

        const data = await res.json();
        if (res.status === 404 && data.code === 'TABLE_NOT_FOUND') {
          setSetupMode('table_not_found');
          setPayload(data);
          return;
        }

        if (!res.ok) {
          setError(data.error ?? 'Não foi possível carregar as configurações.');
          return;
        }

        if (data.needsBootstrap) {
          setSetupMode('needs_bootstrap');
          setPayload(data);
          return;
        }

        setSetupMode(null);
        setPayload(data as SettingsPayload);
        if (data.organization) {
          setClinicName(data.organization.name ?? '');
          setClinicTimezone(
            data.organization.timezone ?? 'America/Sao_Paulo'
          );
          setClinicLogoUrl(data.organization.logo_url ?? null);
        }
        if (data.dashboardConfig) {
          setDashboardConfig(sanitizeDashboardConfig(data.dashboardConfig));
        } else {
          setDashboardConfig(DEFAULT_DASHBOARD_CONFIG);
        }
        if (!data.isAdmin) {
          setTab('clinic');
        }
      } catch {
        setError('Falha de conexão ao carregar configurações.');
      } finally {
        setLoading(false);
      }
    },
    [router]
  );

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const requestedTab = params.get('tab');
    if (
      requestedTab === 'users' ||
      requestedTab === 'professionals' ||
      requestedTab === 'units' ||
      requestedTab === 'services' ||
      requestedTab === 'dashboard' ||
      requestedTab === 'clinic'
    ) {
      setTab(requestedTab);
    }
  }, []);

  useEffect(() => {
    void loadSettings();
    const handleOrgChanged = () => {
      void loadSettings();
    };
    window.addEventListener('iatris:org-changed', handleOrgChanged);
    return () => {
      window.removeEventListener('iatris:org-changed', handleOrgChanged);
    };
  }, [loadSettings]);

  const unitMap = useMemo(() => {
    const map = new Map<string, SettingsUnit>();
    for (const u of payload?.units ?? []) {
      map.set(u.id, u);
    }
    return map;
  }, [payload?.units]);

  const specialtyMap = useMemo(() => {
    const map = new Map<string, AgendaSpecialty>();
    for (const sp of payload?.specialties ?? []) {
      map.set(sp.id, sp);
    }
    return map;
  }, [payload?.specialties]);

  const memberByUserId = useMemo(() => {
    const map = new Map<string, SettingsMember>();
    for (const m of payload?.members ?? []) {
      if (m.user_id) {
        map.set(m.user_id, m);
      }
    }
    return map;
  }, [payload?.members]);

  const filteredMembers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return (payload?.members ?? []).filter((m) => {
      if (userRoleFilter !== 'all' && m.role !== userRoleFilter) return false;
      if (!q) return true;
      return (
        (m.display_name ?? '').toLowerCase().includes(q) ||
        (m.email ?? '').toLowerCase().includes(q) ||
        (ROLE_LABELS[m.role] ?? '').toLowerCase().includes(q)
      );
    });
  }, [payload?.members, userRoleFilter, userSearch]);

  const filteredProfessionals = useMemo(() => {
    const q = profSearch.trim().toLowerCase();
    return (payload?.professionals ?? []).filter((p) => {
      if (profUnitFilter !== 'all') {
        const profUnitIds =
          p.unit_ids && p.unit_ids.length > 0
            ? p.unit_ids
            : p.unit_id
              ? [p.unit_id]
              : [];
        if (profUnitFilter === 'none' && profUnitIds.length > 0) return false;
        if (
          profUnitFilter !== 'none' &&
          !profUnitIds.includes(profUnitFilter)
        ) {
          return false;
        }
      }
      if (profStatusFilter === 'active' && !p.is_active) return false;
      if (profStatusFilter === 'inactive' && p.is_active) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.email ?? '').toLowerCase().includes(q) ||
        (p.council_number ?? '').toLowerCase().includes(q)
      );
    });
  }, [payload?.professionals, profSearch, profStatusFilter, profUnitFilter]);

  const filteredUnits = useMemo(() => {
    const q = unitSearch.trim().toLowerCase();
    return (payload?.units ?? []).filter((u) => {
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        (u.address ?? '').toLowerCase().includes(q)
      );
    });
  }, [payload?.units, unitSearch]);

  const profMap = useMemo(() => {
    const map = new Map<string, SettingsProfessional>();
    for (const p of payload?.professionals ?? []) {
      map.set(p.id, p);
    }
    return map;
  }, [payload?.professionals]);

  const hasScheduledProfessional = useMemo(
    () => (payload?.professionals ?? []).some((p) => Boolean(p.schedule)),
    [payload?.professionals]
  );

  const filteredServices = useMemo(() => {
    const q = serviceSearch.trim().toLowerCase();
    return (payload?.services ?? []).filter((s) => {
      const isAct = s.is_active !== false;
      if (serviceStatusFilter === 'active' && !isAct) return false;
      if (serviceStatusFilter === 'inactive' && isAct) return false;
      if (!q) return true;
      const specName = s.specialty_id
        ? specialtyMap.get(s.specialty_id)?.name ?? ''
        : '';
      const unitName = s.unit_id ? unitMap.get(s.unit_id)?.name ?? '' : '';
      const profName = s.professional_id
        ? profMap.get(s.professional_id)?.name ?? ''
        : '';
      return (
        s.name.toLowerCase().includes(q) ||
        specName.toLowerCase().includes(q) ||
        unitName.toLowerCase().includes(q) ||
        profName.toLowerCase().includes(q)
      );
    });
  }, [
    payload?.services,
    profMap,
    serviceSearch,
    serviceStatusFilter,
    specialtyMap,
    unitMap,
  ]);

  const activeProfCount = useMemo(
    () => (payload?.professionals ?? []).filter((p) => p.is_active).length,
    [payload?.professionals]
  );

  const activeUnitsCount = useMemo(
    () => (payload?.units ?? []).filter((u) => u.is_active).length,
    [payload?.units]
  );

  const activeServicesCount = useMemo(
    () => (payload?.services ?? []).filter((s) => s.is_active !== false).length,
    [payload?.services]
  );

  async function handleCopySettingsSql() {
    try {
      const res = await fetch('/api/settings/sql');
      const data = await res.json();
      if (!res.ok || !data.sql) {
        setError('Não foi possível obter o script técnico de atualização.');
        return;
      }
      await navigator.clipboard.writeText(data.sql);
      setCopiedSettingsSql(true);
      setTimeout(() => setCopiedSettingsSql(false), 3000);
    } catch {
      setError('Não foi possível copiar o script SQL automaticamente.');
    }
  }

  async function handleCopySection6Sql() {
    try {
      const res = await fetch('/api/settings/sql?section=6');
      const data = await res.json();
      if (!res.ok || !data.sql) {
        setError('Não foi possível obter o script técnico de atualização.');
        return;
      }
      await navigator.clipboard.writeText(data.sql);
      setCopiedSection6Sql(true);
      setTimeout(() => setCopiedSection6Sql(false), 3000);
    } catch {
      setError('Não foi possível copiar o script SQL automaticamente.');
    }
  }

  async function handleCopySection11Sql() {
    try {
      const res = await fetch('/api/settings/sql?section=11');
      const data = await res.json();
      if (!res.ok || !data.sql) {
        setError('Não foi possível obter o script técnico de atualização.');
        return;
      }
      await navigator.clipboard.writeText(data.sql);
      setCopiedSection11Sql(true);
      setTimeout(() => setCopiedSection11Sql(false), 3000);
    } catch {
      setError('Não foi possível copiar o script SQL automaticamente.');
    }
  }

  async function handleCopySection12Sql() {
    try {
      const res = await fetch('/api/settings/sql?section=12');
      const data = await res.json();
      if (!res.ok || !data.sql) {
        setError('Não foi possível obter o script técnico de atualização.');
        return;
      }
      await navigator.clipboard.writeText(data.sql);
      setCopiedSection12Sql(true);
      setTimeout(() => setCopiedSection12Sql(false), 3000);
    } catch {
      setError('Não foi possível copiar o script SQL automaticamente.');
    }
  }

  async function handleCopySection13Sql() {
    try {
      const res = await fetch('/api/settings/sql?section=13');
      const data = await res.json();
      if (!res.ok || !data.sql) {
        setError('Não foi possível obter o script técnico de atualização.');
        return;
      }
      await navigator.clipboard.writeText(data.sql);
      setCopiedSection13Sql(true);
      setTimeout(() => setCopiedSection13Sql(false), 3000);
    } catch {
      setError('Não foi possível copiar o script SQL automaticamente.');
    }
  }

  function handleToggleDashboardModule(
    roleKey: ConfigurableDashboardRole,
    moduleKey: keyof RoleDashboardConfig
  ) {
    setDashboardConfig((prev) =>
      sanitizeDashboardConfig({
        ...prev,
        [roleKey]: {
          ...prev[roleKey],
          [moduleKey]: !prev[roleKey][moduleKey],
        },
      })
    );
  }

  function handleResetDashboardDefaults() {
    setDashboardConfig(DEFAULT_DASHBOARD_CONFIG);
    setNotice(
      'Padrão recomendado restaurado na tela. Clique em "Salvar módulos do painel" para aplicar.'
    );
  }

  async function handleSaveDashboardConfig() {
    if (!canManageAdmins || !payload?.organization) return;
    setError(null);
    setNotice(null);
    setSavingDashboardConfig(true);
    try {
      const res = await fetch('/api/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: clinicName.trim() || payload.organization.name,
          timezone: clinicTimezone,
          dashboardConfig,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(
          data.error ?? 'Não foi possível salvar a configuração do painel.'
        );
        return;
      }
      window.dispatchEvent(new CustomEvent('iatris:org-changed'));
      await loadSettings(
        'Módulos da Visão Geral e tarefas na agenda atualizados por perfil.'
      );
    } catch {
      setError('Falha de conexão ao salvar módulos do painel.');
    } finally {
      setSavingDashboardConfig(false);
    }
  }

  function openNewServiceForm() {
    setEditingService(null);
    setSvcName('');
    setSvcSpecialtyId(payload?.specialties[0]?.id ?? '');
    setSvcUnitId('');
    setSvcProfessionalId('');
    setSvcDuration(30);
    setSvcBillingOrigin('particular_single');
    setSvcPackageSessions(10);
    setServiceFormOpen(true);
  }

  function openEditServiceForm(svc: AgendaService) {
    setEditingService(svc);
    setSvcName(svc.name);
    setSvcSpecialtyId(svc.specialty_id ?? '');
    setSvcUnitId(svc.unit_id ?? '');
    setSvcProfessionalId(svc.professional_id ?? '');
    setSvcDuration(svc.duration_minutes || 30);
    setSvcBillingOrigin(svc.billing_origin ?? 'particular_single');
    setSvcPackageSessions(svc.package_sessions_count ?? 10);
    setServiceFormOpen(true);
  }

  async function handleSaveServiceType(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (svcName.trim().length < 2) {
      setError('Informe o nome do tipo de atendimento.');
      return;
    }

    setSavingService(true);
    try {
      const res = await fetch('/api/settings/service-types', {
        method: editingService ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(editingService ? { id: editingService.id } : {}),
          name: svcName.trim(),
          specialtyId: svcSpecialtyId || null,
          unitId: svcUnitId || null,
          professionalId: svcProfessionalId || null,
          durationMinutes: svcDuration,
          billingOrigin: svcBillingOrigin,
          packageSessionsCount:
            svcBillingOrigin === 'particular_package' ? svcPackageSessions : 1,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Não foi possível salvar o tipo de atendimento.');
        return;
      }
      setServiceFormOpen(false);
      setEditingService(null);
      await loadSettings(
        editingService
          ? 'Tipo de atendimento atualizado.'
          : 'Tipo de atendimento criado e liberado para agenda e financeiro.'
      );
    } catch {
      setError('Falha de conexão ao salvar tipo de atendimento.');
    } finally {
      setSavingService(false);
    }
  }

  async function handleToggleServiceStatus(svc: AgendaService) {
    setTogglingId(svc.id);
    setError(null);
    setNotice(null);
    try {
      const isCurrentlyActive = svc.is_active !== false;
      const res = await fetch('/api/settings/service-types', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: svc.id,
          isActive: !isCurrentlyActive,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Não foi possível alterar a situação.');
        return;
      }
      await loadSettings(
        isCurrentlyActive
          ? `${svc.name} foi desativado.`
          : `${svc.name} foi reativado.`
      );
    } catch {
      setError('Falha de conexão ao atualizar tipo de atendimento.');
    } finally {
      setTogglingId(null);
    }
  }

  async function handleCreateNewClinic(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const trimmed = newClinicName.trim();
    if (trimmed.length < 2) {
      setError('Informe o nome da nova clínica (pelo menos 2 caracteres).');
      return;
    }

    setCreatingClinic(true);
    try {
      const res = await fetch('/api/agenda/bootstrap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clinicName: trimmed,
          seedStarterTeam: false,
          createNewClinic: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Não foi possível criar a nova clínica.');
        return;
      }
      setNewClinicName('');
      window.dispatchEvent(new CustomEvent('iatris:org-changed'));
      router.refresh();
      await loadSettings(`Nova clínica "${trimmed}" criada e selecionada.`);
    } catch {
      setError('Falha de conexão ao criar nova clínica.');
    } finally {
      setCreatingClinic(false);
    }
  }

  async function handleToggleMemberStatus(member: SettingsMember) {
    setTogglingId(member.id);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/settings/users', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: member.id,
          isActive: !member.is_active,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Não foi possível alterar o status.');
        return;
      }
      await loadSettings(
        member.is_active ? 'Usuário desativado.' : 'Usuário reativado.'
      );
    } catch {
      setError('Falha de conexão ao atualizar usuário.');
    } finally {
      setTogglingId(null);
    }
  }

  async function handleToggleProfessionalStatus(prof: SettingsProfessional) {
    setTogglingId(prof.id);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/agenda/professionals', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: prof.id,
          isActive: !prof.is_active,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Não foi possível alterar o profissional.');
        return;
      }
      await loadSettings(
        prof.is_active
          ? `${prof.name} foi marcado como inativo.`
          : `${prof.name} foi reativado.`
      );
    } catch {
      setError('Falha de conexão ao atualizar profissional.');
    } finally {
      setTogglingId(null);
    }
  }

  async function handleToggleUnitStatus(unit: SettingsUnit) {
    setTogglingId(unit.id);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/settings/units', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: unit.id,
          isActive: !unit.is_active,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Não foi possível alterar o status da unidade.');
        return;
      }
      await loadSettings(
        unit.is_active
          ? `${unit.name} foi desativada.`
          : `${unit.name} foi ativada.`
      );
    } catch {
      setError('Falha de conexão ao atualizar unidade.');
    } finally {
      setTogglingId(null);
    }
  }

  async function handleExecuteConfirm() {
    if (!confirmAction) return;
    setConfirmLoading(true);
    setError(null);
    setNotice(null);

    try {
      if (confirmAction.type === 'remove_user') {
        const res = await fetch(
          `/api/settings/users?id=${encodeURIComponent(confirmAction.member.id)}`,
          { method: 'DELETE' }
        );
        const data = await res.json();
        if (!res.ok) {
          setError(data.error ?? 'Não foi possível remover o usuário.');
          setConfirmAction(null);
          return;
        }
        setConfirmAction(null);
        await loadSettings('Usuário removido da clínica.');
      } else if (confirmAction.type === 'delete_unit') {
        const res = await fetch(
          `/api/settings/units?id=${encodeURIComponent(confirmAction.unit.id)}`,
          { method: 'DELETE' }
        );
        const data = await res.json();
        if (!res.ok) {
          setError(data.error ?? 'Não foi possível excluir a unidade.');
          setConfirmAction(null);
          return;
        }
        setConfirmAction(null);
        await loadSettings('Unidade excluída com sucesso.');
      }
    } catch {
      setError('Falha de conexão ao executar a ação.');
      setConfirmAction(null);
    } finally {
      setConfirmLoading(false);
    }
  }

  async function handleClinicLogoChange(nextLogoUrl: string | null) {
    setClinicLogoUrl(nextLogoUrl);
    if (!canManageAdmins || !payload?.organization) return;

    setError(null);
    setNotice(null);
    setSavingClinicLogo(true);
    try {
      const res = await fetch('/api/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: clinicName.trim() || payload.organization.name,
          timezone: clinicTimezone,
          logoUrl: nextLogoUrl,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(
          data.error ?? 'Não foi possível salvar o logotipo da clínica.'
        );
        return;
      }
      window.dispatchEvent(new CustomEvent('iatris:org-changed'));
      await loadSettings(
        nextLogoUrl
          ? 'Logotipo da clínica salvo e aplicado ao painel e às impressões oficiais.'
          : 'Logotipo da clínica removido.'
      );
    } catch {
      setError('Falha de conexão ao salvar o logotipo da clínica.');
    } finally {
      setSavingClinicLogo(false);
    }
  }

  async function handleSaveClinic(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (clinicName.trim().length < 2) {
      setError('Informe o nome da clínica (pelo menos 2 caracteres).');
      return;
    }

    setSavingClinic(true);
    try {
      const res = await fetch('/api/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: clinicName.trim(),
          timezone: clinicTimezone,
          logoUrl: clinicLogoUrl,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Não foi possível salvar os dados da clínica.');
        return;
      }
      window.dispatchEvent(new CustomEvent('iatris:org-changed'));
      await loadSettings('Dados e identidade da clínica atualizados.');
    } catch {
      setError('Falha de conexão ao salvar dados da clínica.');
    } finally {
      setSavingClinic(false);
    }
  }

  function handlePrimaryAction() {
    if (tab === 'users') {
      setEditingMember(null);
      setUserModalOpen(true);
    } else if (tab === 'professionals') {
      setEditingProf(null);
      setProfModalOpen(true);
    } else if (tab === 'units') {
      setEditingUnit(null);
      setUnitModalOpen(true);
    } else if (tab === 'services') {
      if (!hasScheduledProfessional) {
        setTab('professionals');
        setEditingProf(null);
        setProfModalOpen(true);
      } else {
        openNewServiceForm();
      }
    }
  }

  if (loading && !payload && !setupMode) {
    return (
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="h-16 animate-pulse rounded-xl border border-slate-200 bg-slate-50" />
        <div className="grid gap-4 sm:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="h-24 animate-pulse rounded-xl border border-slate-200 bg-slate-50"
            />
          ))}
        </div>
        <div className="h-72 animate-pulse rounded-xl border border-slate-200 bg-slate-50" />
      </div>
    );
  }

  if (setupMode) {
    return (
      <div className="mx-auto max-w-5xl space-y-8">
        <AgendaSqlSetup
          mode={setupMode}
          planLimits={
            payload?.planLimits ?? {
              planName: 'Free',
              maxProfessionals: 1,
              maxPatients: 5,
            }
          }
          onReload={() => loadSettings()}
        />
        <div className="border-t border-slate-200 pt-8">
          <PlanSettingsPanel embedded />
        </div>
      </div>
    );
  }

  const isAdmin = Boolean(payload?.isAdmin);
  const canManageAdmins =
    Boolean(payload?.isOwner) || payload?.role === 'admin';
  const planLimits = payload?.planLimits ?? {
    planSlug: 'free',
    planName: 'Free',
    maxProfessionals: 1,
    maxPatients: 5,
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-medium text-emerald-700">
            Administração da clínica
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Configurações
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Cadastre usuários, gerencie profissionais e organize unidades de
            atendimento da{' '}
            <span className="font-medium text-slate-800">
              {payload?.organization?.name ?? 'clínica'}
            </span>
            .
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => void loadSettings()}
            disabled={loading}
            className="inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <RefreshCw
              className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            Atualizar
          </button>

          {isAdmin && tab !== 'clinic' && tab !== 'dashboard' && (
            <button
              type="button"
              onClick={handlePrimaryAction}
              className="inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {tab === 'users'
                ? 'Cadastrar usuário'
                : tab === 'professionals'
                  ? 'Novo profissional'
                  : tab === 'services'
                    ? hasScheduledProfessional
                      ? 'Novo tipo de atendimento'
                      : 'Cadastrar profissional primeiro'
                    : 'Nova unidade'}
            </button>
          )}
        </div>
      </div>

      {/* Capacity Summary Bar (single hairline container, tabular numerals) */}
      {isAdmin && (
        <section
          aria-label="Resumo de capacidade e equipe"
          className="grid divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white sm:grid-cols-3 sm:divide-x sm:divide-y-0"
        >
          <div className="px-5 py-4">
            <p className="text-xs font-medium text-slate-500">
              Profissionais ativos
            </p>
            <p className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums">
              {activeProfCount}
              <span className="text-sm font-normal text-slate-500">
                {planLimits.maxProfessionals === null
                  ? ' · Sob medida'
                  : ` / ${planLimits.maxProfessionals}`}
              </span>
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Plano {planLimits.planName}
            </p>
          </div>

          <div className="px-5 py-4">
            <p className="text-xs font-medium text-slate-500">
              Pacientes cadastrados
            </p>
            <p className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums">
              {payload?.patientCount ?? 0}
              <span className="text-sm font-normal text-slate-500">
                {planLimits.maxPatients === null
                  ? ' · Sob medida'
                  : ` / ${planLimits.maxPatients}`}
              </span>
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Limite operacional da assinatura
            </p>
          </div>

          <div className="px-5 py-4">
            <p className="text-xs font-medium text-slate-500">
              Equipe e estrutura
            </p>
            <p className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums">
              {payload?.members.length ?? 0}
              <span className="font-sans text-sm font-normal text-slate-600">
                {' '}
                {payload?.members.length === 1 ? 'usuário' : 'usuários'}
              </span>
              <span className="mx-1.5 text-slate-300" aria-hidden="true">
                ·
              </span>
              {activeUnitsCount}
              <span className="font-sans text-sm font-normal text-slate-600">
                {' '}
                {activeUnitsCount === 1 ? 'unidade ativa' : 'unidades ativas'}
              </span>
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {payload?.specialties.length ?? 0} especialidades configuradas
            </p>
          </div>
        </section>
      )}

      {/* Visible SQL migration instructions when optional migrations are pending */}
      {isAdmin &&
        (payload?.settingsMigrationPending ||
          payload?.serviceTypesMigrationPending ||
          payload?.logoMigrationPending ||
          payload?.dashboardConfigMigrationPending) && (
          <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-5 py-4 text-sm text-amber-950">
            <div className="flex items-center gap-2 font-semibold">
              <Database
                className="h-4 w-4 shrink-0 text-amber-700"
                aria-hidden="true"
              />
              <span>
                Instruções de SQL pendentes no Supabase (execute no SQL Editor)
              </span>
            </div>

            <div className="mt-3 space-y-2.5 border-t border-amber-200/80 pt-3 text-xs text-amber-900">
              {payload?.settingsMigrationPending && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong className="font-semibold">Seção 5 do sql.md:</strong>{' '}
                    Pré-cadastro sem senha, vínculo automático por e-mail e
                    campos de conselho profissional.
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopySettingsSql()}
                    className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 text-xs font-semibold text-amber-950 hover:bg-amber-50 whitespace-nowrap"
                  >
                    {copiedSettingsSql ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                        Seção 5 copiada
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        Copiar SQL (Seção 5)
                      </>
                    )}
                  </button>
                </div>
              )}

              {payload?.serviceTypesMigrationPending && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong className="font-semibold">Seção 11 do sql.md:</strong>{' '}
                    Durações por especialidade/unidade e valores por forma de
                    pagamento nos Tipos de Atendimento.
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopySection11Sql()}
                    className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 text-xs font-semibold text-amber-950 hover:bg-amber-50 whitespace-nowrap"
                  >
                    {copiedSection11Sql ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                        Seção 11 copiada
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        Copiar SQL (Seção 11)
                      </>
                    )}
                  </button>
                </div>
              )}

              {payload?.logoMigrationPending && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong className="font-semibold">Seção 12 do sql.md:</strong>{' '}
                    Colunas <code className="rounded bg-amber-100 px-1">logo_url</code> e
                    permissão RLS de atualização para administradores da clínica.
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopySection12Sql()}
                    className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 text-xs font-semibold text-amber-950 hover:bg-amber-50 whitespace-nowrap"
                  >
                    {copiedSection12Sql ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                        Seção 12 copiada
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        Copiar SQL (Seção 12)
                      </>
                    )}
                  </button>
                </div>
              )}

              {payload?.dashboardConfigMigrationPending && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong className="font-semibold">Seção 13 do sql.md:</strong>{' '}
                    Módulos configuráveis do painel por perfil (
                    <code className="rounded bg-amber-100 px-1">dashboard_config</code>)
                    e tarefas vinculadas ao profissional com data na Agenda.
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopySection13Sql()}
                    className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 text-xs font-semibold text-amber-950 hover:bg-amber-50 whitespace-nowrap"
                  >
                    {copiedSection13Sql ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                        Seção 13 copiada
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        Copiar SQL (Seção 13)
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

      {/* Feedback alerts */}
      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          <div className="flex items-center gap-2.5">
            <AlertCircle className="h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-xs font-semibold text-red-700 hover:underline whitespace-nowrap"
          >
            Fechar
          </button>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
        >
          <div className="flex items-center gap-2.5">
            <CheckCircle2
              className="h-4 w-4 shrink-0 text-emerald-700"
              aria-hidden="true"
            />
            <span>{notice}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-xs font-semibold text-emerald-800 hover:underline whitespace-nowrap"
          >
            Ok
          </button>
        </div>
      )}

      {!isAdmin && (
        <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-sm text-slate-700">
          <ShieldAlert
            className="mt-0.5 h-4 w-4 shrink-0 text-slate-500"
            aria-hidden="true"
          />
          <span>
            Seu perfil atual é{' '}
            <strong className="font-semibold text-slate-900">
              {ROLE_LABELS[payload?.role ?? 'delegated_manager']}
            </strong>
            . Apenas administradores e gestores podem cadastrar usuários,
            profissionais e unidades.
          </span>
        </div>
      )}

      {/* Segmented Navigation Tabs */}
      <div
        role="tablist"
        aria-label="Seções de configuração"
        className="flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1"
      >
        {isAdmin && (
          <>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'users'}
              onClick={() => setTab('users')}
              className={`inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg px-3.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                tab === 'users'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Users className="h-4 w-4" aria-hidden="true" />
              <span>Usuários</span>
              <span className="font-mono text-xs text-slate-400 tabular-nums">
                {payload?.members.length ?? 0}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={tab === 'professionals'}
              onClick={() => setTab('professionals')}
              className={`inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg px-3.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                tab === 'professionals'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Stethoscope className="h-4 w-4" aria-hidden="true" />
              <span>Profissionais</span>
              <span className="font-mono text-xs text-slate-400 tabular-nums">
                {payload?.professionals.length ?? 0}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={tab === 'units'}
              onClick={() => setTab('units')}
              className={`inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg px-3.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                tab === 'units'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Building2 className="h-4 w-4" aria-hidden="true" />
              <span>Unidades</span>
              <span className="font-mono text-xs text-slate-400 tabular-nums">
                {payload?.units.length ?? 0}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={tab === 'services'}
              onClick={() => setTab('services')}
              className={`inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg px-3.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                tab === 'services'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ClipboardList className="h-4 w-4" aria-hidden="true" />
              <span>Tipos de Atendimento</span>
              <span className="font-mono text-xs text-slate-400 tabular-nums">
                {activeServicesCount}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={tab === 'dashboard'}
              onClick={() => setTab('dashboard')}
              className={`inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg px-3.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                tab === 'dashboard'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <LayoutDashboard className="h-4 w-4" aria-hidden="true" />
              <span>Painel por Perfil</span>
            </button>
          </>
        )}

        <button
          type="button"
          role="tab"
          aria-selected={tab === 'clinic'}
          onClick={() => setTab('clinic')}
          className={`inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg px-3.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
            tab === 'clinic'
              ? 'bg-white text-slate-900 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
          <span>Clínica e plano</span>
        </button>
      </div>

      {/* Tab Content */}
      <motion.div
        key={tab}
        initial={{ opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
      >
        {/* TAB 1: USERS */}
        {tab === 'users' && isAdmin && (
          <section className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative flex-1 sm:max-w-sm">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Buscar por nome ou e-mail..."
                  aria-label="Buscar usuários"
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-900 outline-none focus:border-emerald-600"
                />
              </div>

              <div className="flex items-center gap-2">
                <select
                  aria-label="Filtrar por perfil de acesso"
                  value={userRoleFilter}
                  onChange={(e) => setUserRoleFilter(e.target.value)}
                  className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-emerald-600"
                >
                  <option value="all">Todos os perfis</option>
                  {(Object.keys(ROLE_LABELS) as MemberRole[]).map((roleKey) => (
                    <option key={roleKey} value={roleKey}>
                      {ROLE_LABELS[roleKey]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {filteredMembers.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
                <Users
                  className="mx-auto h-8 w-8 text-slate-300"
                  aria-hidden="true"
                />
                <h2 className="mt-3 text-base font-semibold text-slate-900">
                  Nenhum usuário encontrado
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  {payload?.members.length === 0
                    ? 'Cadastre recepcionistas, gestores ou profissionais para acessar o sistema.'
                    : 'Ajuste os filtros de busca para localizar o usuário.'}
                </p>
                {payload?.members.length === 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingMember(null);
                      setUserModalOpen(true);
                    }}
                    className="mt-4 inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    Cadastrar primeiro usuário
                  </button>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-600">
                      <th className="px-4 py-3">Usuário</th>
                      <th className="px-4 py-3">Perfil</th>
                      <th className="px-4 py-3">Unidade</th>
                      <th className="px-4 py-3">Situação</th>
                      <th className="px-4 py-3 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredMembers.map((member) => {
                      const unit = member.unit_id
                        ? unitMap.get(member.unit_id)
                        : null;
                      const isSelf =
                        Boolean(member.user_id) &&
                        member.user_id === payload?.currentUserId;
                      const statusLabel = !member.is_active
                        ? 'Inativo'
                        : member.user_id
                          ? 'Ativo'
                          : 'Aguardando acesso';

                      return (
                        <tr
                          key={member.id}
                          className="transition-colors hover:bg-slate-50/70"
                        >
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-900">
                              {member.display_name || 'Sem nome'}
                              {member.is_owner && (
                                <span className="ml-2 text-xs font-medium text-emerald-700">
                                  · Proprietário
                                </span>
                              )}
                              {isSelf && !member.is_owner && (
                                <span className="ml-2 text-xs font-medium text-slate-500">
                                  · Você
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 text-xs text-slate-500">
                              {member.email || 'Sem e-mail'}
                              {member.phone ? ` · ${member.phone}` : ''}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-slate-700 whitespace-nowrap">
                            {ROLE_LABELS[member.role] ?? member.role}
                          </td>
                          <td className="px-4 py-3 text-slate-600 whitespace-nowrap">
                            {unit ? unit.name : 'Todas as unidades'}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            {!member.is_active ? (
                              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
                                <UserX className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                                {statusLabel}
                              </span>
                            ) : member.user_id ? (
                              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                                <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                                {statusLabel}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700">
                                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                                {statusLabel}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingMember(member);
                                  setUserModalOpen(true);
                                }}
                                className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                              >
                                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                                Editar
                              </button>

                              {!member.is_owner && !isSelf && (
                                <>
                                  <button
                                    type="button"
                                    disabled={togglingId === member.id}
                                    onClick={() =>
                                      void handleToggleMemberStatus(member)
                                    }
                                    className="inline-flex h-8 cursor-pointer items-center rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                                  >
                                    {member.is_active ? 'Desativar' : 'Ativar'}
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() =>
                                      setConfirmAction({
                                        type: 'remove_user',
                                        member,
                                      })
                                    }
                                    aria-label={`Remover ${member.display_name || member.email}`}
                                    className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-slate-200 bg-white text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {/* TAB 2: PROFESSIONALS */}
        {tab === 'professionals' && isAdmin && (
          <section className="space-y-4">
            {canManageAdmins && !payload?.organization?.logo_url && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700">
                <span>
                  Você também pode configurar a{' '}
                  <strong className="font-semibold text-slate-900">
                    logomarca da clínica
                  </strong>{' '}
                  para exibição no menu e nos cabeçalhos de prontuários,
                  avaliações e evoluções impressas.
                </span>
                <button
                  type="button"
                  onClick={() => setTab('clinic')}
                  className="inline-flex h-8 cursor-pointer items-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100 whitespace-nowrap"
                >
                  Configurar logo da clínica
                </button>
              </div>
            )}

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative flex-1 sm:max-w-sm">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={profSearch}
                  onChange={(e) => setProfSearch(e.target.value)}
                  placeholder="Buscar profissional, e-mail ou registro..."
                  aria-label="Buscar profissionais"
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-900 outline-none focus:border-emerald-600"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Filtrar por unidade"
                  value={profUnitFilter}
                  onChange={(e) => setProfUnitFilter(e.target.value)}
                  className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-emerald-600"
                >
                  <option value="all">Todas as unidades</option>
                  {(payload?.units ?? []).map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                  <option value="none">Sem unidade fixa</option>
                </select>

                <select
                  aria-label="Filtrar por situação"
                  value={profStatusFilter}
                  onChange={(e) =>
                    setProfStatusFilter(
                      e.target.value as 'all' | 'active' | 'inactive'
                    )
                  }
                  className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-emerald-600"
                >
                  <option value="all">Todos os status</option>
                  <option value="active">Somente ativos</option>
                  <option value="inactive">Somente inativos</option>
                </select>
              </div>
            </div>

            {filteredProfessionals.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
                <Stethoscope
                  className="mx-auto h-8 w-8 text-slate-300"
                  aria-hidden="true"
                />
                <h2 className="mt-3 text-base font-semibold text-slate-900">
                  Nenhum profissional encontrado
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  Cadastre profissionais para liberar agendas independentes e
                  escalas de atendimento.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setEditingProf(null);
                    setProfModalOpen(true);
                  }}
                  className="mt-4 inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Novo profissional
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-600">
                      <th className="px-4 py-3">Profissional</th>
                      <th className="px-4 py-3">Especialidades</th>
                      <th className="px-4 py-3">Unidade</th>
                      <th className="px-4 py-3 text-right">Sessão</th>
                      <th className="px-4 py-3">Conta vinculada</th>
                      <th className="px-4 py-3">Situação</th>
                      <th className="px-4 py-3 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredProfessionals.map((prof) => {
                      const profUnitIds =
                        prof.unit_ids && prof.unit_ids.length > 0
                          ? prof.unit_ids
                          : prof.unit_id
                            ? [prof.unit_id]
                            : [];
                      const unitNames = profUnitIds
                        .map((uid) => unitMap.get(uid)?.name)
                        .filter(Boolean) as string[];
                      const linkedMember = prof.user_id
                        ? memberByUserId.get(prof.user_id)
                        : null;
                      const specNames = prof.specialty_ids
                        .map((id) => specialtyMap.get(id)?.name)
                        .filter(Boolean);

                      return (
                        <tr
                          key={prof.id}
                          className="transition-colors hover:bg-slate-50/70"
                        >
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingProf(prof);
                                  setProfModalOpen(true);
                                }}
                                title={`Editar foto e dados de ${prof.name}`}
                                className="group relative flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-white transition hover:border-emerald-500"
                              >
                                {getSafeLogoSrc(prof.logo_url) ? (
                                  /* eslint-disable-next-line @next/next/no-img-element */
                                  <img
                                    src={getSafeLogoSrc(prof.logo_url)!}
                                    alt={`Foto de ${prof.name}`}
                                    className="h-full w-full object-contain p-0.5"
                                  />
                                ) : (
                                  <span
                                    className="h-3.5 w-3.5 rounded-sm border border-slate-200"
                                    style={{ backgroundColor: prof.color }}
                                    aria-hidden="true"
                                  />
                                )}
                              </button>
                              <div className="min-w-0">
                                <div className="font-semibold text-slate-900">
                                  {prof.name}
                                </div>
                                <div className="text-xs text-slate-500">
                                  {prof.council_number
                                    ? `${prof.council_number}${prof.email ? ` · ${prof.email}` : ''}`
                                    : prof.email || 'Sem e-mail'}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600">
                            {specNames.length > 0
                              ? specNames.join(' · ')
                              : 'Não definida'}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600">
                            {unitNames.length > 0
                              ? unitNames.join(' · ')
                              : 'Sem unidade fixa'}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                            {(() => {
                              const baseDur =
                                prof.schedule?.slot_duration_minutes ?? 60;
                              const collectedMins: number[] = [];
                              if (prof.specialty_unit_durations) {
                                for (const uMap of Object.values(
                                  prof.specialty_unit_durations
                                )) {
                                  for (const mins of Object.values(uMap)) {
                                    if (typeof mins === 'number') {
                                      collectedMins.push(mins);
                                    }
                                  }
                                }
                              }
                              if (collectedMins.length === 0) {
                                for (const uid of profUnitIds) {
                                  collectedMins.push(
                                    prof.unit_durations?.[uid] ?? baseDur
                                  );
                                }
                              }
                              const distinctMins = Array.from(
                                new Set(collectedMins)
                              ).sort((a, b) => a - b);
                              if (distinctMins.length > 1) {
                                return distinctMins
                                  .map((m) => `${m}m`)
                                  .join(' / ');
                              }
                              return `${distinctMins[0] ?? baseDur} min`;
                            })()}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                            {linkedMember
                              ? linkedMember.email || linkedMember.display_name
                              : prof.user_id
                                ? 'Vinculada'
                                : 'Sem login'}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <span
                              className={`text-xs font-medium ${
                                prof.is_active
                                  ? 'text-emerald-700'
                                  : 'text-slate-500'
                              }`}
                            >
                              {prof.is_active ? 'Ativo' : 'Inativo'}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingProf(prof);
                                  setProfModalOpen(true);
                                }}
                                className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                              >
                                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                                Editar
                              </button>

                              <button
                                type="button"
                                disabled={togglingId === prof.id}
                                onClick={() =>
                                  void handleToggleProfessionalStatus(prof)
                                }
                                className="inline-flex h-8 cursor-pointer items-center rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                              >
                                {prof.is_active ? 'Desativar' : 'Reativar'}
                              </button>

                              <Link
                                href="/agenda"
                                className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50"
                              >
                                <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                                Agenda
                              </Link>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {/* TAB 3: UNITS */}
        {tab === 'units' && isAdmin && (
          <section className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative flex-1 sm:max-w-sm">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={unitSearch}
                  onChange={(e) => setUnitSearch(e.target.value)}
                  placeholder="Buscar unidade por nome ou endereço..."
                  aria-label="Buscar unidades"
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-900 outline-none focus:border-emerald-600"
                />
              </div>
            </div>

            {filteredUnits.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
                <Building2
                  className="mx-auto h-8 w-8 text-slate-300"
                  aria-hidden="true"
                />
                <h2 className="mt-3 text-base font-semibold text-slate-900">
                  Nenhuma unidade encontrada
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  Cadastre suas unidades físicas ou polos de atendimento para
                  filtrar agendas e equipes.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setEditingUnit(null);
                    setUnitModalOpen(true);
                  }}
                  className="mt-4 inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Nova unidade
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-600">
                      <th className="px-4 py-3">Unidade</th>
                      <th className="px-4 py-3">Fuso horário</th>
                      <th className="px-4 py-3 text-right">Profissionais</th>
                      <th className="px-4 py-3 text-right">Usuários</th>
                      <th className="px-4 py-3">Situação</th>
                      <th className="px-4 py-3 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredUnits.map((unit) => {
                      const profCount = (payload?.professionals ?? []).filter(
                        (p) =>
                          p.unit_id === unit.id ||
                          (p.unit_ids?.includes(unit.id) ?? false)
                      ).length;
                      const memberCount = (payload?.members ?? []).filter(
                        (m) => m.unit_id === unit.id
                      ).length;

                      return (
                        <tr
                          key={unit.id}
                          className="transition-colors hover:bg-slate-50/70"
                        >
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-900">
                              {unit.name}
                            </div>
                            <div className="mt-0.5 text-xs text-slate-500">
                              {unit.address || 'Endereço não informado'}
                              {unit.phone ? ` · ${unit.phone}` : ''}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                            {TIMEZONE_LABELS[unit.timezone] ?? unit.timezone}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                            {profCount}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                            {memberCount}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <span
                              className={`text-xs font-medium ${
                                unit.is_active
                                  ? 'text-emerald-700'
                                  : 'text-slate-500'
                              }`}
                            >
                              {unit.is_active ? 'Ativa' : 'Inativa'}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingUnit(unit);
                                  setUnitModalOpen(true);
                                }}
                                className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                              >
                                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                                Editar
                              </button>

                              <button
                                type="button"
                                disabled={togglingId === unit.id}
                                onClick={() => void handleToggleUnitStatus(unit)}
                                className="inline-flex h-8 cursor-pointer items-center rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                              >
                                {unit.is_active ? 'Desativar' : 'Ativar'}
                              </button>

                              {(payload?.units.length ?? 0) > 1 &&
                                canManageAdmins && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setConfirmAction({
                                        type: 'delete_unit',
                                        unit,
                                      })
                                    }
                                    aria-label={`Excluir ${unit.name}`}
                                    className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-slate-200 bg-white text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                                  >
                                    <Trash2
                                      className="h-3.5 w-3.5"
                                      aria-hidden="true"
                                    />
                                  </button>
                                )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {/* TAB 3B: TIPOS DE ATENDIMENTO */}
        {tab === 'services' && isAdmin && (
          <section className="space-y-4">
            {!hasScheduledProfessional ? (
              <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
                <Stethoscope
                  className="mx-auto h-8 w-8 text-slate-300"
                  aria-hidden="true"
                />
                <h2 className="mt-3 text-base font-semibold text-slate-900">
                  Cadastre primeiro um profissional com agenda
                </h2>
                <p className="mx-auto mt-1 max-w-lg text-sm text-slate-500">
                  Os tipos de atendimento (como Avaliação Tipo A de 15 min, Avaliação Tipo B de 30 min ou Sessão de Pilates de 50 min) são habilitados assim que houver pelo menos um profissional com agenda ativa.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setTab('professionals');
                    setEditingProf(null);
                    setProfModalOpen(true);
                  }}
                  className="mt-4 inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Cadastrar profissional com agenda
                </button>
              </div>
            ) : (
              <>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="relative flex-1 sm:max-w-sm">
                    <Search
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      value={serviceSearch}
                      onChange={(e) => setServiceSearch(e.target.value)}
                      placeholder="Buscar por nome, especialidade ou unidade..."
                      aria-label="Buscar tipos de atendimento"
                      className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-900 outline-none focus:border-emerald-600"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="Filtrar tipos de atendimento"
                      value={serviceStatusFilter}
                      onChange={(e) =>
                        setServiceStatusFilter(
                          e.target.value as 'all' | 'active' | 'inactive'
                        )
                      }
                      className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-emerald-600"
                    >
                      <option value="active">Somente ativos</option>
                      <option value="all">Todos</option>
                      <option value="inactive">Somente inativos</option>
                    </select>

                    <Link
                      href="/financeiro"
                      className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                    >
                      Configurar valores no Financeiro
                    </Link>
                  </div>
                </div>

                {serviceFormOpen && (
                  <form
                    onSubmit={handleSaveServiceType}
                    className="space-y-4 rounded-xl border border-emerald-200 bg-emerald-50/40 p-5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h2 className="text-sm font-bold text-slate-900">
                          {editingService
                            ? `Editar tipo: ${editingService.name}`
                            : 'Novo tipo de atendimento'}
                        </h2>
                        <p className="text-xs text-slate-600">
                          Ficará automaticamente disponível na Agenda e para precificação por modalidade no Financeiro.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setServiceFormOpen(false);
                          setEditingService(null);
                        }}
                        className="cursor-pointer text-xs font-semibold text-slate-600 hover:text-slate-900"
                      >
                        Fechar
                      </button>
                    </div>

                    <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
                      <div className="sm:col-span-2">
                        <label
                          htmlFor="svc-name"
                          className="block text-xs font-semibold text-slate-700"
                        >
                          Nome do atendimento *
                        </label>
                        <input
                          id="svc-name"
                          type="text"
                          required
                          maxLength={120}
                          value={svcName}
                          onChange={(e) => setSvcName(e.target.value)}
                          placeholder="Ex.: Avaliação Tipo A, Sessão Pilates..."
                          className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-600"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="svc-specialty"
                          className="block text-xs font-semibold text-slate-700"
                        >
                          Especialidade
                        </label>
                        <select
                          id="svc-specialty"
                          value={svcSpecialtyId}
                          onChange={(e) => setSvcSpecialtyId(e.target.value)}
                          className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-600"
                        >
                          <option value="">Todas / Geral</option>
                          {(payload?.specialties ?? []).map((sp) => (
                            <option key={sp.id} value={sp.id}>
                              {sp.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label
                          htmlFor="svc-duration"
                          className="block text-xs font-semibold text-slate-700"
                        >
                          Duração (minutos) *
                        </label>
                        <div className="mt-1 flex gap-1.5">
                          <input
                            id="svc-duration"
                            type="number"
                            min={10}
                            max={240}
                            required
                            value={svcDuration}
                            onChange={(e) =>
                              setSvcDuration(
                                Math.max(
                                  10,
                                  Math.min(240, Number(e.target.value) || 30)
                                )
                              )
                            }
                            className="h-10 w-24 rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm tabular-nums text-slate-900 outline-none focus:border-emerald-600"
                          />
                          <div className="flex flex-wrap gap-1">
                            {[15, 30, 50, 60].map((preset) => (
                              <button
                                key={preset}
                                type="button"
                                onClick={() => setSvcDuration(preset)}
                                className={`h-10 cursor-pointer rounded-md border px-2 font-mono text-xs tabular-nums transition ${
                                  svcDuration === preset
                                    ? 'border-emerald-600 bg-emerald-600 text-white'
                                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                {preset}m
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor="svc-unit"
                          className="block text-xs font-semibold text-slate-700"
                        >
                          Unidade
                        </label>
                        <select
                          id="svc-unit"
                          value={svcUnitId}
                          onChange={(e) => setSvcUnitId(e.target.value)}
                          className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-600"
                        >
                          <option value="">Todas as unidades</option>
                          {(payload?.units ?? []).map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label
                          htmlFor="svc-prof"
                          className="block text-xs font-semibold text-slate-700"
                        >
                          Profissional
                        </label>
                        <select
                          id="svc-prof"
                          value={svcProfessionalId}
                          onChange={(e) => setSvcProfessionalId(e.target.value)}
                          className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-600"
                        >
                          <option value="">Todos os profissionais</option>
                          {(payload?.professionals ?? []).map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label
                          htmlFor="svc-origin"
                          className="block text-xs font-semibold text-slate-700"
                        >
                          Cobrança padrão
                        </label>
                        <select
                          id="svc-origin"
                          value={svcBillingOrigin}
                          onChange={(e) =>
                            setSvcBillingOrigin(e.target.value as BillingOrigin)
                          }
                          className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-600"
                        >
                          <option value="particular_single">
                            Particular (Sessão Avulsa)
                          </option>
                          <option value="particular_package">
                            Particular (Pacote)
                          </option>
                          <option value="insurance">Convênio</option>
                        </select>
                      </div>

                      {svcBillingOrigin === 'particular_package' && (
                        <div>
                          <label
                            htmlFor="svc-pkg-sessions"
                            className="block text-xs font-semibold text-slate-700"
                          >
                            Sessões no pacote
                          </label>
                          <input
                            id="svc-pkg-sessions"
                            type="number"
                            min={1}
                            max={200}
                            value={svcPackageSessions}
                            onChange={(e) =>
                              setSvcPackageSessions(
                                Math.max(
                                  1,
                                  Math.min(200, Number(e.target.value) || 1)
                                )
                              )
                            }
                            className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm tabular-nums text-slate-900 outline-none focus:border-emerald-600"
                          />
                        </div>
                      )}
                    </div>

                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setServiceFormOpen(false);
                          setEditingService(null);
                        }}
                        className="h-9 cursor-pointer rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        disabled={savingService}
                        className="h-9 cursor-pointer rounded-lg bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                      >
                        {savingService
                          ? 'Salvando...'
                          : editingService
                            ? 'Salvar alterações'
                            : 'Criar tipo de atendimento'}
                      </button>
                    </div>
                  </form>
                )}

                {filteredServices.length === 0 ? (
                  <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
                    <ClipboardList
                      className="mx-auto h-8 w-8 text-slate-300"
                      aria-hidden="true"
                    />
                    <h2 className="mt-3 text-base font-semibold text-slate-900">
                      Nenhum tipo de atendimento encontrado
                    </h2>
                    <p className="mt-1 text-sm text-slate-500">
                      Crie tipos como Avaliação Tipo A (15 min), Tipo B (30 min) ou Pilates (50 min) para usar na Agenda e no Financeiro.
                    </p>
                    <button
                      type="button"
                      onClick={openNewServiceForm}
                      className="mt-4 inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700"
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      Novo tipo de atendimento
                    </button>
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                    <table className="w-full border-collapse text-left text-sm">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-600">
                          <th className="px-4 py-3">Tipo de Atendimento</th>
                          <th className="px-4 py-3">Especialidade</th>
                          <th className="px-4 py-3">Unidade / Profissional</th>
                          <th className="px-4 py-3 text-right">Duração</th>
                          <th className="px-4 py-3">Cobrança padrão</th>
                          <th className="px-4 py-3">Situação</th>
                          <th className="px-4 py-3 text-right">Ações</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredServices.map((svc) => {
                          const specName = svc.specialty_id
                            ? specialtyMap.get(svc.specialty_id)?.name
                            : null;
                          const unitName = svc.unit_id
                            ? unitMap.get(svc.unit_id)?.name
                            : null;
                          const profName = svc.professional_id
                            ? profMap.get(svc.professional_id)?.name
                            : null;
                          const isAct = svc.is_active !== false;
                          const originKey =
                            svc.billing_origin ?? 'particular_single';

                          return (
                            <tr
                              key={svc.id}
                              className="transition-colors hover:bg-slate-50/70"
                            >
                              <td className="px-4 py-3 font-semibold text-slate-900">
                                {svc.name}
                              </td>
                              <td className="px-4 py-3 text-xs text-slate-600">
                                {specName || 'Todas / Geral'}
                              </td>
                              <td className="px-4 py-3 text-xs text-slate-600">
                                {unitName || 'Todas as unidades'}
                                {profName ? ` · ${profName}` : ''}
                              </td>
                              <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-slate-800 tabular-nums whitespace-nowrap">
                                {svc.duration_minutes} min
                              </td>
                              <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                                {BILLING_ORIGIN_META[originKey].shortLabel}
                                {originKey === 'particular_package' &&
                                svc.package_sessions_count
                                  ? ` (${svc.package_sessions_count}x)`
                                  : ''}
                              </td>
                              <td className="px-4 py-3 whitespace-nowrap">
                                <span
                                  className={`text-xs font-medium ${
                                    isAct ? 'text-emerald-700' : 'text-slate-500'
                                  }`}
                                >
                                  {isAct ? 'Ativo' : 'Inativo'}
                                </span>
                              </td>
                              <td className="px-4 py-3 text-right whitespace-nowrap">
                                <div className="inline-flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => openEditServiceForm(svc)}
                                    className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                                  >
                                    <Pencil
                                      className="h-3.5 w-3.5"
                                      aria-hidden="true"
                                    />
                                    Editar
                                  </button>
                                  <button
                                    type="button"
                                    disabled={togglingId === svc.id}
                                    onClick={() =>
                                      void handleToggleServiceStatus(svc)
                                    }
                                    className="inline-flex h-8 cursor-pointer items-center rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                                  >
                                    {isAct ? 'Desativar' : 'Reativar'}
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </section>
        )}

        {/* TAB: PAINEL POR PERFIL (MODULAR DASHBOARD CONFIG) */}
        {tab === 'dashboard' && isAdmin && (
          <section className="space-y-6">
            <div className="rounded-xl border border-slate-200 bg-white p-6">
              <div className="flex flex-col gap-4 border-b border-slate-100 pb-5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Módulos da Visão Geral por perfil de acesso
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    Defina quais blocos cada perfil visualiza em{' '}
                    <strong className="font-semibold text-slate-800">Visão Geral</strong>{' '}
                    e se as tarefas com data aparecem na{' '}
                    <strong className="font-semibold text-slate-800">Agenda</strong>.
                    O administrador principal mantém acesso integral a todos os indicadores.
                  </p>
                </div>

                {canManageAdmins && (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleResetDashboardDefaults}
                      disabled={savingDashboardConfig}
                      className="inline-flex h-9 cursor-pointer items-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                    >
                      Restaurar padrão
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSaveDashboardConfig()}
                      disabled={savingDashboardConfig}
                      className="inline-flex h-9 cursor-pointer items-center rounded-lg bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 whitespace-nowrap"
                    >
                      {savingDashboardConfig
                        ? 'Salvando...'
                        : 'Salvar módulos do painel'}
                    </button>
                  </div>
                )}
              </div>

              {!canManageAdmins && (
                <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
                  Apenas o administrador principal da clínica pode alterar as
                  permissões de módulos do painel.
                </div>
              )}

              <div className="mt-5 grid gap-4 md:grid-cols-2">
                {CONFIGURABLE_DASHBOARD_ROLES.map((roleKey) => {
                  const cfg = dashboardConfig[roleKey];
                  const isClinicalRestricted =
                    roleKey === 'reception' || roleKey === 'financial';
                  const canCompareRevenueByProf =
                    roleKey === 'unit_manager' || roleKey === 'financial';
                  const isProfessionalOnlyScope = roleKey === 'professional';

                  const moduleRows: Array<{
                    key: keyof RoleDashboardConfig;
                    label: string;
                    helper: string;
                    lockedOff?: boolean;
                    lockReason?: string;
                  }> = [
                    {
                      key: 'show_appointments_metrics',
                      label: 'Indicadores de atendimentos',
                      helper: isProfessionalOnlyScope
                        ? 'Quantitativo de sessões e comparecimento vinculados ao próprio profissional.'
                        : 'Volume de atendimentos agendados, realizados e taxa de comparecimento.',
                    },
                    {
                      key: 'show_clinical_pendencies',
                      label: 'Pendências clínicas e evoluções',
                      helper: isProfessionalOnlyScope
                        ? 'Alertas apenas das próprias evoluções pendentes.'
                        : 'Sessões realizadas sem evolução clínica registrada.',
                      lockedOff: isClinicalRestricted,
                      lockReason:
                        'Bloqueado pela LGPD: perfil sem acesso a dados clínicos.',
                    },
                    {
                      key: 'show_financial_summary',
                      label: isProfessionalOnlyScope
                        ? 'Faturamento ligado apenas ao próprio perfil'
                        : 'Informações financeiras operacionais',
                      helper: isProfessionalOnlyScope
                        ? 'Exibe somente receita prevista, recebida e saldo em aberto dos seus atendimentos.'
                        : 'Exibe resumo de faturamento previsto, recebido e pendências.',
                    },
                    {
                      key: 'show_revenue_by_professional',
                      label: 'Arrecadação por profissional',
                      helper:
                        'Detalhamento comparativo de receita por cada profissional da clínica.',
                      lockedOff: !canCompareRevenueByProf,
                      lockReason: isProfessionalOnlyScope
                        ? 'Bloqueado: profissional vê apenas o próprio faturamento.'
                        : 'Disponível apenas para Gestor de Unidade e Financeiro.',
                    },
                    {
                      key: 'show_tasks_section',
                      label: 'Lista de tarefas na Visão Geral',
                      helper:
                        'Permite criar e concluir tarefas vinculadas ao profissional com data.',
                    },
                    {
                      key: 'show_tasks_on_agenda',
                      label: 'Exibir tarefas com data na Agenda',
                      helper:
                        'Mostra tarefas com data definida diretamente nas visões da Agenda.',
                    },
                    {
                      key: 'show_daily_digest',
                      label: 'Resumo do dia (base para alertas)',
                      helper:
                        'Lista a agenda e tarefas do dia com cópia rápida para envio.',
                    },
                  ];

                  const roleScopeNote =
                    roleKey === 'professional'
                      ? 'Escopo individual: filtra sessões, evoluções, finanças e tarefas do próprio profissional.'
                      : roleKey === 'reception'
                        ? 'Escopo operacional: sem acesso a prontuários ou evoluções clínicas.'
                        : roleKey === 'financial'
                          ? 'Escopo financeiro: sem acesso a prontuários ou evoluções clínicas.'
                          : roleKey === 'unit_manager'
                            ? 'Escopo gerencial da unidade configurada.'
                            : 'Escopo administrativo delegado conforme módulos liberados.';

                  return (
                    <div
                      key={roleKey}
                      className="rounded-xl border border-slate-200 bg-white p-4"
                    >
                      <div className="border-b border-slate-100 pb-3">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-sm font-bold text-slate-900">
                            {ROLE_LABELS[roleKey]}
                          </h3>
                          <span className="text-[11px] font-medium text-slate-500">
                            {roleKey === 'professional'
                              ? 'Escopo próprio'
                              : isClinicalRestricted
                                ? 'Isolado (LGPD)'
                                : 'Configurável'}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-500">
                          {roleScopeNote}
                        </p>
                      </div>

                      <div className="mt-3 divide-y divide-slate-100">
                        {moduleRows.map((item) => {
                          const checked = item.lockedOff
                            ? false
                            : Boolean(cfg[item.key]);
                          const disabled =
                            !canManageAdmins || Boolean(item.lockedOff);

                          return (
                            <label
                              key={item.key}
                              className={`flex items-start justify-between gap-3 py-2.5 ${
                                disabled ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                                  <span>{item.label}</span>
                                  {item.lockedOff && (
                                    <Lock
                                      className="h-3 w-3 shrink-0 text-slate-400"
                                      aria-hidden="true"
                                    />
                                  )}
                                </div>
                                <p className="mt-0.5 text-[11px] leading-snug text-slate-500">
                                  {item.lockedOff ? item.lockReason : item.helper}
                                </p>
                              </div>

                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={disabled}
                                onChange={() =>
                                  handleToggleDashboardModule(roleKey, item.key)
                                }
                                className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-slate-300 text-emerald-600 focus:ring-emerald-600 disabled:cursor-not-allowed"
                              />
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <section className="rounded-xl border border-slate-200 bg-slate-50/80 px-5 py-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                    <Database
                      className="h-4 w-4 shrink-0 text-emerald-700"
                      aria-hidden="true"
                    />
                    SQL do Painel por Perfil e Tarefas na Agenda (Seção 13 do sql.md)
                  </div>
                  <p className="text-xs text-slate-600">
                    Adiciona a coluna <code className="rounded bg-slate-200/70 px-1 font-mono text-[11px]">dashboard_config</code>{' '}
                    em <code className="rounded bg-slate-200/70 px-1 font-mono text-[11px]">organizations</code>{' '}
                    e vincula tarefas (<code className="rounded bg-slate-200/70 px-1 font-mono text-[11px]">todos</code>)
                    a profissionais, datas e horários na Agenda.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopySection13Sql()}
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  {copiedSection13Sql ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                      Seção 13 copiada
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      Copiar SQL (Seção 13)
                    </>
                  )}
                </button>
              </div>
            </section>
          </section>
        )}

        {/* TAB 4: CLINIC & PLAN */}
        {tab === 'clinic' && (
          <div className="space-y-8">
            {isAdmin && payload?.organization && (
              <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-6">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Identidade e dados gerais da clínica
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    A logomarca e o nome aparecem no menu principal e no
                    cabeçalho do prontuário oficial impresso.
                  </p>
                </div>

                {canManageAdmins ? (
                  <LogoUploader
                    value={clinicLogoUrl}
                    fallbackName={clinicName || payload.organization.name}
                    label="Logotipo da clínica ou consultório"
                    helperText="Salvo automaticamente ao enviar ou remover. Exibido no menu lateral e no cabeçalho de prontuários, avaliações e evoluções."
                    saving={savingClinicLogo}
                    onChange={handleClinicLogoChange}
                  />
                ) : (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
                    Apenas administradores da clínica podem alterar o logotipo, o
                    nome e o fuso horário institucional.
                  </div>
                )}

                {payload.logoMigrationPending && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                    <span>
                      <strong className="font-semibold">Seção 12 do sql.md pendente:</strong>{' '}
                      Execute no Supabase SQL Editor para habilitar o armazenamento de logomarca da clínica e dos profissionais.
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopySection12Sql()}
                      className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-amber-300 bg-white px-2.5 text-xs font-semibold text-amber-950 hover:bg-amber-100 whitespace-nowrap"
                    >
                      {copiedSection12Sql ? 'SQL da Seção 12 copiado' : 'Copiar SQL (Seção 12)'}
                    </button>
                  </div>
                )}

                <form
                  onSubmit={handleSaveClinic}
                  className="grid gap-4 border-t border-slate-100 pt-5 sm:grid-cols-12 sm:items-end"
                >
                  <div className="sm:col-span-5">
                    <label
                      htmlFor="clinic-org-name"
                      className="block text-sm font-medium text-slate-700"
                    >
                      Nome da clínica
                    </label>
                    <input
                      id="clinic-org-name"
                      type="text"
                      required
                      maxLength={120}
                      disabled={!canManageAdmins}
                      value={clinicName}
                      onChange={(e) => setClinicName(e.target.value)}
                      className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-600 disabled:bg-slate-50 disabled:text-slate-500"
                    />
                  </div>

                  <div className="sm:col-span-4">
                    <label
                      htmlFor="clinic-org-tz"
                      className="block text-sm font-medium text-slate-700"
                    >
                      Fuso horário padrão
                    </label>
                    <select
                      id="clinic-org-tz"
                      disabled={!canManageAdmins}
                      value={clinicTimezone}
                      onChange={(e) => setClinicTimezone(e.target.value)}
                      className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-600 disabled:bg-slate-50 disabled:text-slate-500"
                    >
                      {Object.entries(TIMEZONE_LABELS).map(([val, label]) => (
                        <option key={val} value={val}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-3">
                    <button
                      type="submit"
                      disabled={!canManageAdmins || savingClinic}
                      className="inline-flex h-10 w-full cursor-pointer items-center justify-center rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
                    >
                      {savingClinic ? 'Salvando...' : 'Salvar identidade e dados'}
                    </button>
                  </div>
                </form>
              </section>
            )}

            <section className="rounded-xl border border-slate-200 bg-white p-6">
              <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Criar nova clínica
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Crie uma nova clínica independente com você como
                    administrador e alterne pelo seletor no topo da tela.
                  </p>
                </div>
                {payload?.organizations && payload.organizations.length > 1 && (
                  <span className="font-mono text-xs text-slate-500 tabular-nums">
                    {payload.organizations.length} clínicas vinculadas
                  </span>
                )}
              </div>

              <form
                onSubmit={handleCreateNewClinic}
                className="grid gap-4 sm:grid-cols-12 sm:items-end"
              >
                <div className="sm:col-span-9">
                  <label
                    htmlFor="new-clinic-name"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Nome da nova clínica
                  </label>
                  <input
                    id="new-clinic-name"
                    type="text"
                    required
                    maxLength={120}
                    value={newClinicName}
                    onChange={(e) => setNewClinicName(e.target.value)}
                    placeholder="Ex.: Instituto Iatris Jardins"
                    className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-600"
                  />
                </div>
                <div className="sm:col-span-3">
                  <button
                    type="submit"
                    disabled={creatingClinic}
                    className="inline-flex h-10 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60 whitespace-nowrap"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    {creatingClinic ? 'Criando...' : 'Criar clínica'}
                  </button>
                </div>
              </form>
            </section>

            <PlanSettingsPanel embedded />

            {isAdmin && (
              <section className="rounded-xl border border-slate-200 bg-slate-50/80 px-5 py-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                      <Database
                        className="h-4 w-4 shrink-0 text-emerald-700"
                        aria-hidden="true"
                      />
                      Instruções de SQL para manutenção do banco (Supabase)
                    </div>
                    <p className="text-xs text-slate-600">
                      Caso ainda não tenha executado todas as migrações de{' '}
                      <code className="rounded bg-slate-200/70 px-1 font-mono text-[11px]">
                        sql.md
                      </code>
                      : <strong>Seção 6</strong> habilita multiclínica/redefinição
                      direta e <strong>Seção 12</strong> habilita logomarcas e
                      edição por administradores.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleCopySection6Sql()}
                      className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                    >
                      {copiedSection6Sql ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                          Seção 6 copiada
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          Copiar SQL (Seção 6)
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopySection12Sql()}
                      className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                    >
                      {copiedSection12Sql ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                          Seção 12 copiada
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          Copiar SQL (Seção 12)
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </section>
            )}
          </div>
        )}
      </motion.div>

      {/* Modals */}
      {userModalOpen && payload && (
        <UserModal
          member={editingMember}
          units={payload.units}
          specialties={payload.specialties}
          hasServiceRole={payload.hasServiceRole}
          canManageAdmins={canManageAdmins}
          onClose={() => {
            setUserModalOpen(false);
            setEditingMember(null);
          }}
          onSaved={loadSettings}
        />
      )}

      {profModalOpen && payload && (
        <AdminProfessionalModal
          professional={editingProf}
          units={payload.units}
          specialties={payload.specialties}
          members={payload.members}
          canManageAdmins={canManageAdmins}
          onClose={() => {
            setProfModalOpen(false);
            setEditingProf(null);
          }}
          onSaved={loadSettings}
          onSpecialtyCreated={(spec) =>
            setPayload((prev) =>
              prev
                ? {
                    ...prev,
                    specialties: [...prev.specialties, spec].sort((a, b) =>
                      a.name.localeCompare(b.name)
                    ),
                  }
                : prev
            )
          }
        />
      )}

      {unitModalOpen && (
        <UnitModal
          unit={editingUnit}
          onClose={() => {
            setUnitModalOpen(false);
            setEditingUnit(null);
          }}
          onSaved={loadSettings}
        />
      )}

      {/* Confirmation dialog */}
      {confirmAction && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-action-title"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <h2
              id="confirm-action-title"
              className="text-lg font-bold text-slate-900"
            >
              {confirmAction.type === 'remove_user'
                ? 'Remover usuário da clínica'
                : 'Excluir unidade'}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              {confirmAction.type === 'remove_user'
                ? `Tem certeza que deseja remover ${
                    confirmAction.member.display_name ||
                    confirmAction.member.email
                  } da organização? O usuário perderá o acesso à agenda e aos painéis da clínica.`
                : `Tem certeza que deseja excluir permanentemente a unidade "${confirmAction.unit.name}"?`}
            </p>
            <div className="mt-6 flex justify-end gap-2.5">
              <button
                type="button"
                disabled={confirmLoading}
                onClick={() => setConfirmAction(null)}
                className="inline-flex h-10 cursor-pointer items-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={confirmLoading}
                onClick={() => void handleExecuteConfirm()}
                className="inline-flex h-10 cursor-pointer items-center rounded-lg bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60 whitespace-nowrap"
              >
                {confirmLoading
                  ? 'Processando...'
                  : confirmAction.type === 'remove_user'
                    ? 'Confirmar remoção'
                    : 'Excluir unidade'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
