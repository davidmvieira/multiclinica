'use client';

import { Eye, EyeOff, UserPlus, X } from 'lucide-react';
import { useState } from 'react';

import { PROFESSIONAL_COLORS } from '@/lib/agenda/constants';
import type {
  AgendaProfessional,
  AgendaSpecialty,
  AgendaUnit,
} from '@/types/agenda';

interface ProfessionalModalProps {
  professional: AgendaProfessional | null;
  units: AgendaUnit[];
  specialties: AgendaSpecialty[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export default function ProfessionalModal({
  professional,
  units,
  specialties,
  onClose,
  onSaved,
}: ProfessionalModalProps) {
  const isEditing = Boolean(professional);

  const initialUnits =
    professional?.unit_ids && professional.unit_ids.length > 0
      ? professional.unit_ids
      : professional?.unit_id
        ? [professional.unit_id]
        : units[0]?.id
          ? [units[0].id]
          : [];

  const [name, setName] = useState(professional?.name ?? '');
  const [email, setEmail] = useState(professional?.email ?? '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [unitIds, setUnitIds] = useState<string[]>(initialUnits);
  const [color, setColor] = useState(
    professional?.color ?? PROFESSIONAL_COLORS[0].hex
  );
  const [specialtyIds, setSpecialtyIds] = useState<string[]>(
    professional?.specialty_ids ??
      (specialties[0]?.id ? [specialties[0].id] : [])
  );
  const DURATION_PRESETS = [15, 20, 30, 40, 45, 50, 60, 90, 120];
  const [slotDurationMinutes, setSlotDurationMinutes] = useState(60);
  const [unitDurations, setUnitDurations] = useState<Record<string, number>>(
    professional?.unit_durations ?? {}
  );
  const [specialtyUnits, setSpecialtyUnits] = useState<
    Record<string, string[]>
  >(professional?.specialty_units ?? {});

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggleSpecialty(id: string) {
    setSpecialtyIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  function toggleSpecialtyUnit(specId: string, uId: string) {
    setSpecialtyUnits((prev) => {
      const current =
        prev[specId] && prev[specId].length > 0 ? prev[specId] : [...unitIds];
      const exists = current.includes(uId);
      const next = exists
        ? current.filter((x) => x !== uId)
        : [...current, uId];
      if (next.length === 0) return prev;
      return { ...prev, [specId]: next };
    });
  }

  function toggleUnit(id: string) {
    setUnitIds((prev) => {
      const removing = prev.includes(id);
      const next = removing ? prev.filter((item) => item !== id) : [...prev, id];
      if (!removing && unitDurations[id] === undefined) {
        setUnitDurations((dPrev) => ({ ...dPrev, [id]: slotDurationMinutes }));
      }
      return next;
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError('Informe o nome do profissional.');
      return;
    }

    if (!isEditing && password && !email.trim()) {
      setError('Informe o e-mail para criar a senha de acesso.');
      return;
    }

    if (!isEditing && password && password.length < 6) {
      setError('A senha inicial deve ter pelo menos 6 caracteres.');
      return;
    }

    const cleanedUnitDurations: Record<string, number> = {};
    for (const uid of unitIds) {
      cleanedUnitDurations[uid] = unitDurations[uid] ?? slotDurationMinutes;
    }

    const cleanedSpecialtyUnits: Record<string, string[]> = {};
    for (const spId of specialtyIds) {
      const rawList = specialtyUnits[spId];
      const valid = Array.isArray(rawList)
        ? rawList.filter((uid) => unitIds.includes(uid))
        : [];
      if (valid.length > 0 && valid.length < unitIds.length) {
        cleanedSpecialtyUnits[spId] = valid;
      } else if (unitIds.length > 0) {
        cleanedSpecialtyUnits[spId] = [...unitIds];
      }
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/agenda/professionals', {
        method: isEditing ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: professional?.id,
          name: name.trim(),
          email: email.trim(),
          ...(!isEditing && password ? { password } : {}),
          unitId: unitIds[0] ?? null,
          unitIds,
          unitDurations: cleanedUnitDurations,
          color,
          specialtyIds,
          specialtyUnits: cleanedSpecialtyUnits,
          slotDurationMinutes,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Não foi possível salvar o profissional.');
        return;
      }
      await onSaved();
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
      aria-labelledby="prof-modal-title"
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <UserPlus
              className="h-5 w-5 text-emerald-600"
              aria-hidden="true"
            />
            <h2
              id="prof-modal-title"
              className="text-lg font-bold text-slate-900"
            >
              {isEditing
                ? 'Editar profissional e agenda'
                : 'Novo profissional com agenda independente'}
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

          <div>
            <label
              htmlFor="prof-name"
              className="block text-sm font-medium text-slate-700"
            >
              Nome completo
            </label>
            <input
              id="prof-name"
              type="text"
              required
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex.: Dra. Marina Costa"
              className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-600"
            />
          </div>

          {!isEditing && (
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="prof-email"
                  className="block text-sm font-medium text-slate-700"
                >
                  E-mail de acesso (opcional)
                </label>
                <input
                  id="prof-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="marina@clinica.com.br"
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label
                  htmlFor="prof-password"
                  className="block text-sm font-medium text-slate-700"
                >
                  Senha inicial (opcional)
                </label>
                <div className="relative mt-1.5">
                  <input
                    id="prof-password"
                    type={showPassword ? 'text' : 'password'}
                    minLength={6}
                    maxLength={128}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Mínimo 6 caracteres"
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
            </div>
          )}

          {!isEditing && (
            <div>
              <label
                htmlFor="prof-slot"
                className="block text-sm font-medium text-slate-700"
              >
                Duração padrão da sessão
              </label>
              <select
                id="prof-slot"
                value={slotDurationMinutes}
                onChange={(e) =>
                  setSlotDurationMinutes(Number(e.target.value))
                }
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-600"
              >
                {[15, 20, 30, 40, 45, 50, 60, 90, 120].map((min) => (
                  <option key={min} value={min}>
                    {min} minutos
                  </option>
                ))}
              </select>
            </div>
          )}

          {units.length > 0 && (
            <div>
              <span className="block text-sm font-medium text-slate-700">
                Unidades de atendimento e tempo padrão
              </span>
              <div className="mt-2 space-y-2">
                {units.map((u) => {
                  const checked = unitIds.includes(u.id);
                  const unitMin = unitDurations[u.id] ?? slotDurationMinutes;
                  return (
                    <div
                      key={u.id}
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
                          onChange={() => toggleUnit(u.id)}
                          className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                        />
                        <span className="truncate font-medium">{u.name}</span>
                      </label>
                      {checked && (
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs text-slate-600">
                            Padrão:
                          </span>
                          <select
                            aria-label={`Duração padrão na unidade ${u.name}`}
                            value={unitMin}
                            onChange={(e) =>
                              setUnitDurations((prev) => ({
                                ...prev,
                                [u.id]: Number(e.target.value),
                              }))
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
          )}

          <div>
            <span className="block text-sm font-medium text-slate-700">
              Especialidades atendidas
            </span>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {specialties.map((sp) => {
                const checked = specialtyIds.includes(sp.id);
                const selectedUnitObjects = units.filter((u) =>
                  unitIds.includes(u.id)
                );
                const scopedUnits =
                  specialtyUnits[sp.id] && specialtyUnits[sp.id].length > 0
                    ? specialtyUnits[sp.id]
                    : unitIds;

                return (
                  <div
                    key={sp.id}
                    className={`rounded-lg border px-3 py-2 text-sm transition ${
                      checked
                        ? 'border-emerald-500 bg-emerald-50 text-emerald-950'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <label className="flex cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSpecialty(sp.id)}
                        className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                      />
                      <span className="truncate font-medium">{sp.name}</span>
                    </label>

                    {checked && selectedUnitObjects.length > 1 && (
                      <div className="mt-2 flex flex-wrap gap-1 border-t border-emerald-200/70 pt-2">
                        {selectedUnitObjects.map((u) => {
                          const uActive = scopedUnits.includes(u.id);
                          return (
                            <button
                              key={u.id}
                              type="button"
                              onClick={() => toggleSpecialtyUnit(sp.id, u.id)}
                              className={`cursor-pointer rounded-md border px-2 py-0.5 text-[11px] font-medium transition ${
                                uActive
                                  ? 'border-emerald-600 bg-white text-emerald-900'
                                  : 'border-slate-200 bg-slate-100/70 text-slate-500'
                              }`}
                            >
                              {u.name}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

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

          <div className="flex justify-end gap-2.5 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-10 cursor-pointer items-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex h-10 cursor-pointer items-center rounded-lg bg-emerald-600 px-4 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-60"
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
