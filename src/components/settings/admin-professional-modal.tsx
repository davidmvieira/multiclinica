'use client';

import { Eye, EyeOff, Plus, Stethoscope, X } from 'lucide-react';
import { useState } from 'react';

import LogoUploader from '@/components/ui/logo-uploader';
import { PROFESSIONAL_COLORS } from '@/lib/agenda/constants';
import type { AgendaSpecialty, MemberRole } from '@/types/agenda';
import type {
  SettingsMember,
  SettingsProfessional,
  SettingsUnit,
} from '@/types/settings';

interface AdminProfessionalModalProps {
  professional: SettingsProfessional | null;
  units: SettingsUnit[];
  specialties: AgendaSpecialty[];
  members: SettingsMember[];
  canManageAdmins?: boolean;
  onClose: () => void;
  onSaved: (notice?: string) => Promise<void>;
  onSpecialtyCreated: (spec: AgendaSpecialty) => void;
}

const DURATION_PRESETS = [15, 20, 30, 40, 45, 50, 60, 90, 120];

export default function AdminProfessionalModal({
  professional,
  units,
  specialties,
  members,
  canManageAdmins = true,
  onClose,
  onSaved,
  onSpecialtyCreated,
}: AdminProfessionalModalProps) {
  const isEditing = Boolean(professional);

  const initialFallbackDuration =
    professional?.schedule?.slot_duration_minutes ?? 60;
  const initialUnits =
    professional?.unit_ids && professional.unit_ids.length > 0
      ? professional.unit_ids
      : professional?.unit_id
        ? [professional.unit_id]
        : units[0]?.id
          ? [units[0].id]
          : [];
  const initialSpecialtyIds =
    professional?.specialty_ids ??
    (specialties[0]?.id ? [specialties[0].id] : []);

  const buildInitialSpecialtyUnits = () => {
    const out: Record<string, string[]> = {};
    for (const spId of initialSpecialtyIds) {
      const configured = professional?.specialty_units?.[spId];
      if (Array.isArray(configured) && configured.length > 0) {
        out[spId] = configured;
      } else if (initialUnits.length > 0) {
        out[spId] = [...initialUnits];
      }
    }
    return out;
  };

  const buildInitialSpecialtyUnitDurations = () => {
    const out: Record<string, Record<string, number>> = {};
    const specUnitsMap = buildInitialSpecialtyUnits();
    for (const spId of initialSpecialtyIds) {
      const uList = specUnitsMap[spId] ?? initialUnits;
      const dMap: Record<string, number> = {};
      for (const uId of uList) {
        dMap[uId] =
          professional?.specialty_unit_durations?.[spId]?.[uId] ??
          professional?.unit_durations?.[uId] ??
          initialFallbackDuration;
      }
      out[spId] = dMap;
    }
    return out;
  };

  const [name, setName] = useState(professional?.name ?? '');
  const [email, setEmail] = useState(professional?.email ?? '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [memberRole, setMemberRole] = useState<MemberRole>('professional');
  const [phone, setPhone] = useState(professional?.phone ?? '');
  const [councilNumber, setCouncilNumber] = useState(
    professional?.council_number ?? ''
  );
  const [userId, setUserId] = useState(professional?.user_id ?? '');
  const [color, setColor] = useState(
    professional?.color ?? PROFESSIONAL_COLORS[0].hex
  );
  const [logoUrl, setLogoUrl] = useState<string | null>(
    professional?.logo_url ?? null
  );
  const [specialtyIds, setSpecialtyIds] =
    useState<string[]>(initialSpecialtyIds);
  const [specialtyUnits, setSpecialtyUnits] = useState<
    Record<string, string[]>
  >(buildInitialSpecialtyUnits);
  const [specialtyUnitDurations, setSpecialtyUnitDurations] = useState<
    Record<string, Record<string, number>>
  >(buildInitialSpecialtyUnitDurations);
  const [isActive, setIsActive] = useState(professional?.is_active ?? true);

  const [newSpecName, setNewSpecName] = useState('');
  const [addingSpec, setAddingSpec] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const linkableMembers = members.filter((m) => Boolean(m.user_id));

  function toggleSpecialty(id: string) {
    const exists = specialtyIds.includes(id);
    if (exists) {
      setSpecialtyIds((prev) => prev.filter((item) => item !== id));
      return;
    }
    setSpecialtyIds((prev) => [...prev, id]);
    const defaultUnitIds =
      specialtyUnits[id] && specialtyUnits[id].length > 0
        ? specialtyUnits[id]
        : initialUnits.length > 0
          ? initialUnits
          : units[0]?.id
            ? [units[0].id]
            : [];
    if (defaultUnitIds.length > 0) {
      setSpecialtyUnits((prev) => ({
        ...prev,
        [id]: prev[id]?.length ? prev[id] : defaultUnitIds,
      }));
      setSpecialtyUnitDurations((prev) => {
        const current = prev[id] ?? {};
        const nextMap = { ...current };
        for (const uId of defaultUnitIds) {
          if (nextMap[uId] === undefined) {
            nextMap[uId] =
              professional?.unit_durations?.[uId] ?? initialFallbackDuration;
          }
        }
        return { ...prev, [id]: nextMap };
      });
    }
  }

  function toggleSpecialtyUnit(specId: string, uId: string) {
    const current = specialtyUnits[specId] ?? [];
    const exists = current.includes(uId);
    const next = exists
      ? current.filter((x) => x !== uId)
      : [...current, uId];
    setSpecialtyUnits((prev) => ({ ...prev, [specId]: next }));
    if (!exists) {
      setSpecialtyUnitDurations((prev) => {
        const currentMap = prev[specId] ?? {};
        if (currentMap[uId] !== undefined) return prev;
        return {
          ...prev,
          [specId]: {
            ...currentMap,
            [uId]:
              professional?.unit_durations?.[uId] ?? initialFallbackDuration,
          },
        };
      });
    }
  }

  function setSpecialtyUnitDuration(
    specId: string,
    uId: string,
    minutes: number
  ) {
    setSpecialtyUnitDurations((prev) => ({
      ...prev,
      [specId]: {
        ...(prev[specId] ?? {}),
        [uId]: minutes,
      },
    }));
  }

  async function handleQuickAddSpecialty() {
    const trimmed = newSpecName.trim();
    if (trimmed.length < 2 || addingSpec) return;

    setAddingSpec(true);
    setError(null);
    try {
      const res = await fetch('/api/settings/specialties', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed, color }),
      });
      const data = await res.json();
      if (!res.ok || !data.specialty) {
        setError(data.error ?? 'Não foi possível criar a especialidade.');
        return;
      }
      const created = data.specialty as AgendaSpecialty;
      onSpecialtyCreated(created);
      setSpecialtyIds((prev) => [...prev, created.id]);
      const defaultUnitIds =
        initialUnits.length > 0
          ? initialUnits
          : units[0]?.id
            ? [units[0].id]
            : [];
      if (defaultUnitIds.length > 0) {
        setSpecialtyUnits((prev) => ({
          ...prev,
          [created.id]: defaultUnitIds,
        }));
        const dMap: Record<string, number> = {};
        for (const uId of defaultUnitIds) {
          dMap[uId] = initialFallbackDuration;
        }
        setSpecialtyUnitDurations((prev) => ({
          ...prev,
          [created.id]: dMap,
        }));
      }
      setNewSpecName('');
    } catch {
      setError('Falha ao adicionar especialidade.');
    } finally {
      setAddingSpec(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError('Informe o nome do profissional.');
      return;
    }

    if (!isEditing && password && !email.trim()) {
      setError('Informe o e-mail do profissional para definir uma senha de acesso.');
      return;
    }

    if (!isEditing && password && password.length < 6) {
      setError('A senha de acesso deve ter pelo menos 6 caracteres.');
      return;
    }

    if (units.length > 0) {
      for (const spId of specialtyIds) {
        const spUnits = specialtyUnits[spId] ?? [];
        if (spUnits.length === 0) {
          const spName =
            specialties.find((s) => s.id === spId)?.name ?? 'selecionada';
          setError(
            `Selecione ao menos uma unidade de atendimento para a especialidade "${spName}".`
          );
          return;
        }
      }
    }

    const cleanedSpecialtyUnits: Record<string, string[]> = {};
    const cleanedSpecialtyUnitDurations: Record<
      string,
      Record<string, number>
    > = {};
    const derivedUnitSet = new Set<string>();
    const derivedUnitDurations: Record<string, number> = {};
    let derivedSlotDuration: number | null = null;

    for (const spId of specialtyIds) {
      const spUnits = (specialtyUnits[spId] ?? []).filter((uid) =>
        units.some((u) => u.id === uid)
      );
      if (spUnits.length > 0) {
        cleanedSpecialtyUnits[spId] = spUnits;
        const dMap: Record<string, number> = {};
        for (const uId of spUnits) {
          derivedUnitSet.add(uId);
          const mins =
            specialtyUnitDurations[spId]?.[uId] ??
            professional?.unit_durations?.[uId] ??
            initialFallbackDuration;
          dMap[uId] = mins;
          if (derivedUnitDurations[uId] === undefined) {
            derivedUnitDurations[uId] = mins;
          }
          if (derivedSlotDuration === null) {
            derivedSlotDuration = mins;
          }
        }
        cleanedSpecialtyUnitDurations[spId] = dMap;
      }
    }

    const finalUnitIds =
      derivedUnitSet.size > 0 ? Array.from(derivedUnitSet) : initialUnits;

    setSubmitting(true);
    try {
      const res = await fetch('/api/agenda/professionals', {
        method: isEditing ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: professional?.id,
          name: name.trim(),
          email: email.trim(),
          ...(!isEditing && password ? { password, memberRole } : {}),
          ...(!isEditing && !password && email.trim() ? { memberRole } : {}),
          phone: phone.trim(),
          councilNumber: councilNumber.trim(),
          userId: userId || null,
          unitId: finalUnitIds[0] ?? null,
          unitIds: finalUnitIds,
          unitDurations: derivedUnitDurations,
          color,
          logoUrl,
          specialtyIds,
          specialtyUnits: cleanedSpecialtyUnits,
          specialtyUnitDurations: cleanedSpecialtyUnitDurations,
          slotDurationMinutes: derivedSlotDuration ?? initialFallbackDuration,
          isActive,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Não foi possível salvar o profissional.');
        return;
      }
      await onSaved(
        data.notice ??
          (isEditing
            ? 'Profissional e agenda atualizados.'
            : 'Profissional e agenda independente criados.')
      );
      onClose();
    } catch {
      setError('Falha de conexão ao salvar profissional.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-prof-modal-title"
    >
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Stethoscope
              className="h-5 w-5 text-emerald-600"
              aria-hidden="true"
            />
            <h2
              id="admin-prof-modal-title"
              className="text-lg font-bold text-slate-900"
            >
              {isEditing
                ? 'Editar profissional e agenda'
                : 'Novo profissional com agenda'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela"
            className="cursor-pointer rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-6">
          {error && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
            >
              {error}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label
                htmlFor="admin-prof-name"
                className="block text-sm font-medium text-slate-700"
              >
                Nome completo
              </label>
              <input
                id="admin-prof-name"
                type="text"
                required
                maxLength={120}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex.: Dra. Marina Costa"
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-600"
              />
            </div>

            <div>
              <label
                htmlFor="admin-prof-email"
                className="block text-sm font-medium text-slate-700"
              >
                E-mail de acesso (opcional)
              </label>
              <input
                id="admin-prof-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="marina@clinica.com.br"
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-600"
              />
            </div>

            <div>
              <label
                htmlFor="admin-prof-council"
                className="block text-sm font-medium text-slate-700"
              >
                Registro no conselho (opcional)
              </label>
              <input
                id="admin-prof-council"
                type="text"
                maxLength={40}
                value={councilNumber}
                onChange={(e) => setCouncilNumber(e.target.value)}
                placeholder="Ex.: CREFITO 123456-F"
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-600"
              />
            </div>

            {!isEditing && !userId && (
              <>
                <div>
                  <label
                    htmlFor="admin-prof-password"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Senha inicial de acesso (opcional)
                  </label>
                  <div className="relative mt-1.5">
                    <input
                      id="admin-prof-password"
                      type={showPassword ? 'text' : 'password'}
                      minLength={6}
                      maxLength={128}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Mínimo 6 caracteres para login"
                      className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-3 pr-10 text-sm text-slate-900 outline-none focus:border-emerald-600"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-500 hover:text-slate-800"
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="admin-prof-role"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Perfil de acesso na clínica
                  </label>
                  <select
                    id="admin-prof-role"
                    value={memberRole}
                    onChange={(e) => setMemberRole(e.target.value as MemberRole)}
                    className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-600"
                  >
                    <option value="professional">Profissional (própria agenda)</option>
                    <option value="unit_manager">Gestor de unidade</option>
                    {canManageAdmins && (
                      <option value="admin">Administrador da clínica</option>
                    )}
                  </select>
                </div>
              </>
            )}

            <div>
              <label
                htmlFor="admin-prof-phone"
                className="block text-sm font-medium text-slate-700"
              >
                Telefone / WhatsApp (opcional)
              </label>
              <input
                id="admin-prof-phone"
                type="text"
                maxLength={40}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="(11) 99999-0000"
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-600"
              />
            </div>

            <div>
              <label
                htmlFor="admin-prof-user"
                className="block text-sm font-medium text-slate-700"
              >
                Conta já existente na clínica
              </label>
              <select
                id="admin-prof-user"
                value={userId}
                onChange={(e) => {
                  const nextUid = e.target.value;
                  setUserId(nextUid);
                  const matched = linkableMembers.find(
                    (m) => m.user_id === nextUid
                  );
                  if (matched?.email && !email) {
                    setEmail(matched.email);
                  }
                }}
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-600"
              >
                <option value="">
                  {isEditing ? 'Sem conta vinculada' : 'Vincular/criar por e-mail'}
                </option>
                {linkableMembers.map((m) => (
                  <option key={m.id} value={m.user_id ?? ''}>
                    {m.display_name || m.email} ({m.email})
                  </option>
                ))}
              </select>
            </div>

          </div>

          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="block text-sm font-medium text-slate-700">
                Especialidades atendidas
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              Selecione uma ou mais especialidades para definir as unidades de atendimento e o tempo padrão de sessão de cada uma.
            </p>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {specialties.map((sp) => {
                const checked = specialtyIds.includes(sp.id);
                return (
                  <label
                    key={sp.id}
                    className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm transition ${
                      checked
                        ? 'border-emerald-500 bg-emerald-50 text-emerald-950'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleSpecialty(sp.id)}
                      className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                    />
                    <span className="truncate font-medium">{sp.name}</span>
                  </label>
                );
              })}
            </div>

            <div className="mt-2.5 flex gap-2">
              <input
                type="text"
                value={newSpecName}
                onChange={(e) => setNewSpecName(e.target.value)}
                maxLength={80}
                placeholder="Adicionar nova especialidade (ex.: Fonoaudiologia)"
                className="h-9 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 outline-none focus:border-emerald-600"
              />
              <button
                type="button"
                onClick={handleQuickAddSpecialty}
                disabled={addingSpec || newSpecName.trim().length < 2}
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                {addingSpec ? 'Criando...' : 'Incluir'}
              </button>
            </div>
          </div>

          {units.length > 0 && specialtyIds.length > 0 && (
            <div className="space-y-3">
              <div>
                <span className="block text-sm font-medium text-slate-700">
                  Unidades de atendimento e tempo padrão
                </span>
                <p className="mt-0.5 text-xs text-slate-500">
                  Defina em quais unidades cada especialidade é atendida e o tempo padrão da sessão em cada unidade.
                </p>
              </div>

              {specialties
                .filter((sp) => specialtyIds.includes(sp.id))
                .map((sp) => {
                  const selectedUnitIds = specialtyUnits[sp.id] ?? [];
                  return (
                    <div
                      key={sp.id}
                      className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/60 p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-800">
                          {sp.name}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                          {selectedUnitIds.length}{' '}
                          {selectedUnitIds.length === 1
                            ? 'unidade'
                            : 'unidades'}
                        </span>
                      </div>

                      <div className="space-y-2">
                        {units.map((u) => {
                          const checked = selectedUnitIds.includes(u.id);
                          const unitMin =
                            specialtyUnitDurations[sp.id]?.[u.id] ??
                            professional?.unit_durations?.[u.id] ??
                            initialFallbackDuration;
                          return (
                            <div
                              key={`${sp.id}-${u.id}`}
                              className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm transition ${
                                checked
                                  ? 'border-emerald-500 bg-emerald-50 text-emerald-950'
                                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              <label className="flex flex-1 cursor-pointer items-center gap-2 min-w-0">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    toggleSpecialtyUnit(sp.id, u.id)
                                  }
                                  className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                                />
                                <span className="truncate font-medium">
                                  {u.name}
                                  {!u.is_active ? ' (Inativa)' : ''}
                                </span>
                              </label>
                              {checked && (
                                <div className="flex items-center gap-1.5">
                                  <span className="text-xs text-slate-600">
                                    Padrão:
                                  </span>
                                  <select
                                    aria-label={`Duração padrão de ${sp.name} na unidade ${u.name}`}
                                    value={unitMin}
                                    onChange={(e) =>
                                      setSpecialtyUnitDuration(
                                        sp.id,
                                        u.id,
                                        Number(e.target.value)
                                      )
                                    }
                                    className="h-8 rounded-md border border-emerald-300 bg-white px-2 font-mono text-xs tabular-nums text-slate-900 outline-none focus:border-emerald-600"
                                  >
                                    {DURATION_PRESETS.map((min) => (
                                      <option key={min} value={min}>
                                        {min} min
                                      </option>
                                    ))}
                                  </select>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
            </div>
          )}

          <div>
            <span className="block text-sm font-medium text-slate-700">
              Cor identificadora na grade
            </span>
            <div className="mt-2 flex flex-wrap gap-2">
              {PROFESSIONAL_COLORS.map((c) => {
                const selected = color.toLowerCase() === c.hex.toLowerCase();
                return (
                  <button
                    key={c.hex}
                    type="button"
                    onClick={() => setColor(c.hex)}
                    className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                      selected
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span
                      className={`h-3 w-3 rounded-sm ${c.accent}`}
                      aria-hidden="true"
                    />
                    {c.name}
                  </button>
                );
              })}
            </div>
          </div>

          <LogoUploader
            compact
            value={logoUrl}
            onChange={setLogoUrl}
            fallbackName={name || 'Profissional'}
            label="Logotipo pessoal ou do consultório (opcional)"
            helperText="Ideal para profissionais autônomos exibirem marca própria na listagem e na exportação de prontuários."
          />

          {isEditing && (
            <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-slate-200 px-3.5 py-2.5 text-sm text-slate-800">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
              />
              <span>Profissional e agenda ativos</span>
            </label>
          )}

          <div className="flex justify-end gap-2.5 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-10 cursor-pointer items-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex h-10 cursor-pointer items-center rounded-lg bg-emerald-600 px-4 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-60 whitespace-nowrap"
            >
              {submitting
                ? 'Salvando...'
                : isEditing
                  ? 'Salvar profissional'
                  : 'Criar profissional e agenda'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
