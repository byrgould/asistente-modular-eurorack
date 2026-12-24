import React, { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Power, Save, Trash2 } from 'lucide-react';
import type { ModuleSpec, RackConfig, RackInstance } from '../../core/types';

interface RackManagerViewProps {
  rack: RackConfig;
  modules: ModuleSpec[];
  onSaveRack: (rack: RackConfig) => Promise<void>;
}

function nextUniqueInstanceId(moduleId: string, existingIds: Set<string>, count: number): string {
  const stamp = Date.now().toString().slice(-3);
  let candidate = `${moduleId}-${count}-${stamp}`;
  let suffix = 2;
  while (existingIds.has(candidate)) {
    candidate = `${moduleId}-${count}-${stamp}-${suffix}`;
    suffix++;
  }
  return candidate;
}

export const RackManagerView: React.FC<RackManagerViewProps> = ({ rack, modules, onSaveRack }) => {
  const [draft, setDraft] = useState<RackConfig>(rack);
  const [newModuleId, setNewModuleId] = useState(modules[0]?.id ?? '');
  const [newAlias, setNewAlias] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setDraft(rack);
  }, [rack]);

  const persist = async (
    next: RackConfig,
    msg: string,
    revertOnError = false,
  ): Promise<boolean> => {
    if (saving) return false;
    setErrorMsg(null);
    setMessage(null);

    const normalized: RackConfig = {
      ...next,
      instances: next.instances.map((i) => ({
        ...i,
        alias: i.alias.trim(),
        roleNote: i.roleNote?.trim() || undefined,
      })),
    };
    if (normalized.instances.some((i) => !i.alias)) {
      setErrorMsg('Todos los módulos del rack deben tener un nombre o alias.');
      return false;
    }

    setSaving(true);
    setDraft(normalized);
    try {
      await onSaveRack(normalized);
      setMessage(msg);
      return true;
    } catch (err: unknown) {
      if (revertOnError) setDraft(rack);
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo guardar el rack.');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (instanceId: string) => {
    const next: RackConfig = {
      ...draft,
      instances: draft.instances.map((i) =>
        i.instanceId === instanceId ? { ...i, active: !i.active } : i,
      ),
    };
    await persist(next, 'Estado del módulo actualizado.', true);
  };

  const moveInstance = async (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= draft.instances.length) return;
    const arr = [...draft.instances];
    const [moved] = arr.splice(idx, 1);
    arr.splice(target, 0, moved);
    const reindexed = arr.map((item, i) => ({ ...item, order: i + 1 }));
    await persist({ ...draft, instances: reindexed }, 'Orden del rack guardado.', true);
  };

  const removeInstance = async (inst: RackInstance) => {
    if (
      !window.confirm(
        `¿Quitar "${inst.alias}" del rack? Las conexiones de patches guardados que usen esta instancia mostrarán un aviso.`,
      )
    ) {
      return;
    }
    const reindexed = draft.instances
      .filter((i) => i.instanceId !== inst.instanceId)
      .map((item, i) => ({ ...item, order: i + 1 }));
    await persist({ ...draft, instances: reindexed }, `Se quitó "${inst.alias}" del rack.`, true);
  };

  const updateField = (instanceId: string, field: keyof RackInstance, val: string) => {
    setDraft({
      ...draft,
      instances: draft.instances.map((i) =>
        i.instanceId === instanceId ? { ...i, [field]: val } : i,
      ),
    });
  };

  const addInstance = async () => {
    if (!newModuleId || saving) return;
    const count = draft.instances.filter((i) => i.moduleId === newModuleId).length + 1;
    const mod = modules.find((m) => m.id === newModuleId);
    const existingIds = new Set(draft.instances.map((i) => i.instanceId));
    const inst: RackInstance = {
      instanceId: nextUniqueInstanceId(newModuleId, existingIds, count),
      moduleId: newModuleId,
      alias: newAlias.trim() || `${mod?.name ?? newModuleId} #${count}`,
      active: true,
      order: draft.instances.length + 1,
    };
    const ok = await persist(
      { ...draft, instances: [...draft.instances, inst] },
      `Añadida nueva instancia: ${inst.alias}`,
      true,
    );
    if (ok) setNewAlias('');
  };

  const activeCount = draft.instances.filter((i) => i.active).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
        <div>
          <h2 className="text-lg font-bold text-slate-100">{draft.name}</h2>
          <p className="text-xs text-slate-400">
            {activeCount} de {draft.instances.length} módulos activos en este proyecto. Puedes activar, desactivar o reorganizar módulos libremente.
          </p>
        </div>
        <button
          onClick={() => persist(draft, 'Nombres y notas del rack guardados en data/rack.json.', false)}
          disabled={saving}
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 px-3.5 py-2 text-xs font-medium text-white cursor-pointer"
        >
          <Save className="w-4 h-4" /> Guardar cambios
        </button>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-rose-700/60 bg-rose-950/30 px-4 py-2 text-xs text-rose-300">
          {errorMsg}
        </div>
      )}

      {message && (
        <div className="rounded-lg border border-sky-700/60 bg-sky-950/50 px-4 py-2 text-xs text-sky-200">
          {message}
        </div>
      )}

      {/* Add new physical instance */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 flex flex-wrap items-end gap-3">
        <label className="flex-1 min-w-[220px] text-xs">
          <span className="text-slate-400 block mb-1">Agregar otro módulo de la biblioteca a tu rack</span>
          <select
            value={newModuleId}
            onChange={(e) => setNewModuleId(e.target.value)}
            className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-slate-100"
          >
            {modules.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex-1 min-w-[200px] text-xs">
          <span className="text-slate-400 block mb-1">Nombre / Alias en tu rack (opcional)</span>
          <input
            value={newAlias}
            onChange={(e) => setNewAlias(e.target.value)}
            placeholder="Ej. Mother-32 #4 o Filtro secundario"
            className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-slate-100"
          />
        </label>
        <button
          onClick={addInstance}
          disabled={saving}
          className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 px-4 py-2 text-xs font-medium text-white cursor-pointer"
        >
          <Plus className="w-4 h-4" /> Añadir al rack
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {draft.instances.map((inst, idx) => {
          const mod = modules.find((m) => m.id === inst.moduleId);
          return (
            <div
              key={inst.instanceId}
              className={`rounded-xl border p-3.5 transition ${
                inst.active
                  ? 'border-slate-700 bg-slate-900/90'
                  : 'border-slate-800/70 bg-slate-950/60 opacity-60'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="text-[11px] text-slate-400">
                  #{idx + 1} · {mod?.name ?? inst.moduleId}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => moveInstance(idx, -1)}
                    disabled={saving || idx === 0}
                    title="Subir"
                    className="p-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-30 cursor-pointer"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => moveInstance(idx, 1)}
                    disabled={saving || idx === draft.instances.length - 1}
                    title="Bajar"
                    className="p-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-30 cursor-pointer"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => toggleActive(inst.instanceId)}
                    disabled={saving}
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium disabled:opacity-50 cursor-pointer ${
                      inst.active
                        ? 'bg-emerald-950 text-emerald-300 border border-emerald-700'
                        : 'bg-slate-800 text-slate-400 border border-slate-700'
                    }`}
                  >
                    <Power className="w-3 h-3" /> {inst.active ? 'Activo' : 'Inactivo'}
                  </button>
                  <button
                    onClick={() => removeInstance(inst)}
                    disabled={saving}
                    aria-label="Quitar instancia"
                    title="Quitar del rack"
                    className="p-1 rounded bg-slate-800 hover:bg-rose-900/50 text-slate-400 hover:text-rose-300 disabled:opacity-30 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2">
                <input
                  value={inst.alias}
                  onChange={(e) => updateField(inst.instanceId, 'alias', e.target.value)}
                  className="rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1.5 text-sm font-medium text-slate-100"
                />
                <input
                  value={inst.roleNote ?? ''}
                  onChange={(e) => updateField(inst.instanceId, 'roleNote', e.target.value)}
                  placeholder="Nota opcional del rol en tu rack..."
                  className="rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1 text-xs text-slate-400"
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
