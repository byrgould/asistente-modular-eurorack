import React, { useMemo, useState } from 'react';
import { BookOpen, Edit3, Plus, Save, Search, Trash2, X } from 'lucide-react';
import type { ControlSpec, JackSpec, ModuleSpec, Polarity, SignalType } from '../../core/types';

const SIGNAL_TYPE_OPTIONS: SignalType[] = [
  'audio',
  'cv-pitch',
  'cv-mod',
  'gate',
  'trigger',
  'clock',
  'midi',
  'utility',
];

const POLARITY_OPTIONS: Array<{ value: Polarity; label: string }> = [
  { value: 'unipolar-positive', label: 'Unipolar +' },
  { value: 'unipolar-negative', label: 'Unipolar -' },
  { value: 'bipolar', label: 'Bipolar' },
  { value: 'digital', label: 'Digital' },
  { value: 'audio', label: 'Audio' },
  { value: 'passive', label: 'Pasivo' },
];

function nextUniqueId(prefix: string, existingIds: string[]): string {
  const taken = new Set(existingIds);
  let n = existingIds.length + 1;
  while (taken.has(`${prefix}-${n}`)) n++;
  return `${prefix}-${n}`;
}

interface ModuleLibraryViewProps {
  modules: ModuleSpec[];
  onSaveModule: (spec: ModuleSpec) => Promise<void>;
  onCreateModule: (spec: ModuleSpec) => Promise<void>;
}

const CONTROL_TYPE_OPTIONS: Array<{ value: ControlSpec['type']; label: string }> = [
  { value: 'knob', label: 'Perilla' },
  { value: 'attenuverter', label: 'Atenuvertidor' },
  { value: 'switch', label: 'Switch' },
  { value: 'button', label: 'Botón' },
  { value: 'jumper', label: 'Jumper' },
  { value: 'menu', label: 'Menú' },
  { value: 'touchplate', label: 'Touchplate' },
];

function getJackDirectionBadge(jack: JackSpec): { text: string; cls: string } {
  if (jack.direction === 'input') {
    return { text: 'Entrada', cls: 'bg-emerald-950 text-emerald-300 border-emerald-800' };
  }
  if (jack.direction === 'output') {
    return { text: 'Salida', cls: 'bg-amber-950 text-amber-300 border-amber-800' };
  }
  return {
    text: jack.polarity === 'passive' ? 'Pasivo I/O' : 'Bidireccional',
    cls: 'bg-slate-800 text-slate-300 border-slate-600',
  };
}

export const ModuleLibraryView: React.FC<ModuleLibraryViewProps> = ({
  modules,
  onSaveModule,
  onCreateModule,
}) => {
  const [search, setSearch] = useState('');
  const [manufacturerFilter, setManufacturerFilter] = useState('ALL');
  const [selectedId, setSelectedId] = useState<string>(modules[0]?.id ?? '');
  const [editing, setEditing] = useState<ModuleSpec | null>(null);
  const [notesText, setNotesText] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const manufacturers = useMemo(
    () => ['ALL', ...Array.from(new Set(modules.map((m) => m.manufacturer)))],
    [modules],
  );

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return modules.filter((m) => {
      if (manufacturerFilter !== 'ALL' && m.manufacturer !== manufacturerFilter) return false;
      return (
        m.name.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q) ||
        m.summary.toLowerCase().includes(q)
      );
    });
  }, [modules, search, manufacturerFilter]);

  const activeModule = useMemo(
    () => modules.find((m) => m.id === selectedId) ?? filtered[0] ?? modules[0],
    [modules, filtered, selectedId],
  );

  const startNewModule = () => {
    setStatusMsg(null);
    setErrorMsg(null);
    setIsCreating(true);
    setNotesText('');
    setEditing({
      schemaVersion: 1,
      id: `custom-module-${Date.now()}`,
      name: 'Nuevo Módulo Eurorack',
      manufacturer: 'Fabricante',
      category: 'Utility / Modulation',
      hp: 8,
      revision: 1,
      lastReviewed: new Date().toISOString().slice(0, 10),
      sources: ['Manual de usuario'],
      summary: 'Descripción breve de qué hace este módulo.',
      roleInSystem: 'Cómo se integra dentro de tu sistema.',
      jacks: [
        {
          id: 'in-1',
          label: 'Signal In',
          direction: 'input',
          signalTypes: ['cv-mod'],
          polarity: 'bipolar',
          description: 'Entrada principal.',
        },
        {
          id: 'out-1',
          label: 'Signal Out',
          direction: 'output',
          signalTypes: ['cv-mod'],
          polarity: 'bipolar',
          description: 'Salida principal.',
        },
      ],
      controls: [],
      normalizations: [],
      practicalNotes: [],
    });
  };

  const handleSaveEdit = async () => {
    if (!editing || saving) return;
    setStatusMsg(null);
    setErrorMsg(null);

    const prepared: ModuleSpec = {
      ...editing,
      id: editing.id.trim(),
      name: editing.name.trim(),
      manufacturer: editing.manufacturer.trim(),
      category: editing.category.trim(),
      summary: editing.summary.trim(),
      roleInSystem: editing.roleInSystem.trim(),
      jacks: editing.jacks.map((j) => ({
        ...j,
        label: j.label.trim(),
        description: j.description.trim(),
      })),
      controls: editing.controls.map((c) => ({
        ...c,
        label: c.label.trim(),
        description: c.description.trim(),
      })),
      practicalNotes: notesText
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean),
    };

    if (
      !prepared.id ||
      !prepared.name ||
      !prepared.manufacturer ||
      !prepared.category ||
      !prepared.summary ||
      !prepared.roleInSystem
    ) {
      setErrorMsg('Completa ID, nombre, fabricante, categoría, descripción general y rol en el sistema.');
      return;
    }
    if (prepared.jacks.some((j) => !j.label || !j.description)) {
      setErrorMsg('Cada jack debe tener nombre y descripción.');
      return;
    }
    if (prepared.controls.some((c) => !c.label || !c.description)) {
      setErrorMsg('Cada control debe tener nombre y descripción.');
      return;
    }
    if (isCreating && modules.some((m) => m.id === prepared.id)) {
      setErrorMsg(`Ya existe un módulo con el ID "${prepared.id}". Usa otro identificador.`);
      return;
    }

    setSaving(true);
    try {
      if (isCreating) {
        await onCreateModule(prepared);
        setSelectedId(prepared.id);
        setStatusMsg(`Módulo "${prepared.name}" creado y guardado en data/modules/.`);
      } else {
        await onSaveModule({ ...prepared, revision: prepared.revision + 1 });
        setStatusMsg(`Ficha de "${prepared.name}" actualizada (revisión ${prepared.revision + 1}).`);
      }
      setEditing(null);
      setIsCreating(false);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo guardar el módulo.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Sidebar list */}
      <div className="lg:col-span-4 space-y-3">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar módulo o función..."
              className="w-full rounded-lg bg-slate-900 border border-slate-700 pl-9 pr-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
            />
          </div>
          <button
            onClick={startNewModule}
            className="inline-flex items-center gap-1 rounded-lg bg-sky-600 hover:bg-sky-500 px-3 py-2 text-xs font-medium text-white cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Nuevo
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {manufacturers.map((m) => (
            <button
              key={m}
              onClick={() => setManufacturerFilter(m)}
              className={`px-2.5 py-1 rounded-full text-xs border cursor-pointer ${
                manufacturerFilter === m
                  ? 'bg-sky-500/20 border-sky-500 text-sky-300'
                  : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
              }`}
            >
              {m === 'ALL' ? 'Todos' : m}
            </button>
          ))}
        </div>

        <div className="space-y-1.5 max-h-[620px] overflow-y-auto pr-1">
          {filtered.map((mod) => (
            <button
              key={mod.id}
              onClick={() => {
                setSelectedId(mod.id);
                setEditing(null);
                setIsCreating(false);
                setStatusMsg(null);
                setErrorMsg(null);
              }}
              className={`w-full text-left rounded-xl p-3 border transition cursor-pointer ${
                activeModule?.id === mod.id && !editing
                  ? 'bg-slate-800/90 border-sky-500/70'
                  : 'bg-slate-900/70 border-slate-800 hover:border-slate-700'
              }`}
            >
              <div className="flex justify-between items-start gap-2">
                <span className="font-medium text-sm text-slate-100">{mod.name}</span>
                <span className="text-[10px] text-slate-400 bg-slate-800 px-1.5 py-0.5 rounded">
                  {mod.jacks.length} jacks
                </span>
              </div>
              <div className="text-xs text-slate-400 mt-0.5">{mod.category}</div>
            </button>
          ))}
        </div>
      </div>

      {/* Main module sheet or editor */}
      <div className="lg:col-span-8">
        {errorMsg && (
          <div className="mb-3 rounded-lg border border-rose-700/60 bg-rose-950/30 px-4 py-2 text-xs text-rose-300">
            {errorMsg}
          </div>
        )}
        {statusMsg && (
          <div className="mb-3 rounded-lg border border-sky-700/60 bg-sky-950/50 px-4 py-2 text-xs text-sky-200">
            {statusMsg}
          </div>
        )}

        {editing ? (
          <div className="rounded-2xl border border-amber-500/50 bg-slate-900 p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h2 className="text-lg font-semibold text-amber-300">
                {isCreating ? 'Crear Nuevo Módulo' : `Editar y Corregir Ficha: ${editing.name}`}
              </h2>
              <button
                onClick={() => {
                  setEditing(null);
                  setIsCreating(false);
                }}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
              {isCreating && (
                <label className="block">
                  <span className="text-xs text-slate-400">ID único (sin espacios)</span>
                  <input
                    value={editing.id}
                    onChange={(e) =>
                      setEditing({ ...editing, id: e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, '-') })
                    }
                    className="mt-1 w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-slate-100"
                  />
                </label>
              )}
              <label className="block">
                <span className="text-xs text-slate-400">Nombre</span>
                <input
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  className="mt-1 w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-slate-100"
                />
              </label>
              <label className="block">
                <span className="text-xs text-slate-400">Fabricante</span>
                <input
                  value={editing.manufacturer}
                  onChange={(e) => setEditing({ ...editing, manufacturer: e.target.value })}
                  className="mt-1 w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-slate-100"
                />
              </label>
              <label className="block">
                <span className="text-xs text-slate-400">Categoría</span>
                <input
                  value={editing.category}
                  onChange={(e) => setEditing({ ...editing, category: e.target.value })}
                  className="mt-1 w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-slate-100"
                />
              </label>
              <label className="block">
                <span className="text-xs text-slate-400">Ancho HP (opcional)</span>
                <input
                  type="number"
                  min={1}
                  step={1}
                  value={editing.hp ?? ''}
                  onChange={(e) => {
                    const raw = e.target.value.trim();
                    const parsed = Number(raw);
                    setEditing({
                      ...editing,
                      hp: raw && Number.isFinite(parsed) && parsed > 0 ? parsed : undefined,
                    });
                  }}
                  placeholder="Ej. 8"
                  className="mt-1 w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-slate-100"
                />
              </label>
            </div>

            <label className="block text-sm">
              <span className="text-xs text-slate-400">Descripción general</span>
              <textarea
                rows={2}
                value={editing.summary}
                onChange={(e) => setEditing({ ...editing, summary: e.target.value })}
                className="mt-1 w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-slate-100"
              />
            </label>

            <label className="block text-sm">
              <span className="text-xs text-slate-400">Rol en el sistema</span>
              <textarea
                rows={2}
                value={editing.roleInSystem}
                onChange={(e) => setEditing({ ...editing, roleInSystem: e.target.value })}
                className="mt-1 w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-slate-100"
              />
            </label>

            {/* Editable Jacks */}
            <div className="space-y-2">
              <div className="flex justify-between items-center">
                <h3 className="text-sm font-medium text-slate-200">Entradas y Salidas (Jacks)</h3>
                <button
                  onClick={() =>
                    setEditing({
                      ...editing,
                      jacks: [
                        ...editing.jacks,
                        {
                          id: nextUniqueId('jack', editing.jacks.map((j) => j.id)),
                          label: 'Nuevo Jack',
                          direction: 'input',
                          signalTypes: ['cv-mod'],
                          description: 'Descripción del jack.',
                        },
                      ],
                    })
                  }
                  className="text-xs text-sky-400 hover:underline cursor-pointer"
                >
                  + Añadir jack
                </button>
              </div>
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {editing.jacks.map((jack, idx) => (
                  <div key={jack.id} className="space-y-2 bg-slate-950 p-2 rounded-lg border border-slate-800 text-xs">
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center">
                      <input
                        value={jack.label}
                        onChange={(e) => {
                          const next = [...editing.jacks];
                          next[idx] = { ...jack, label: e.target.value };
                          setEditing({ ...editing, jacks: next });
                        }}
                        placeholder="Nombre"
                        className="md:col-span-3 rounded bg-slate-900 border border-slate-700 px-2 py-1"
                      />
                      <select
                        value={jack.direction}
                        onChange={(e) => {
                          const next = [...editing.jacks];
                          next[idx] = { ...jack, direction: e.target.value as JackSpec['direction'] };
                          setEditing({ ...editing, jacks: next });
                        }}
                        className="md:col-span-2 rounded bg-slate-900 border border-slate-700 px-2 py-1"
                      >
                        <option value="input">Entrada</option>
                        <option value="output">Salida</option>
                        <option value="bidirectional">Bidireccional / Pasivo I/O</option>
                      </select>
                      <select
                        value={jack.polarity ?? ''}
                        onChange={(e) => {
                          const next = [...editing.jacks];
                          next[idx] = {
                            ...jack,
                            polarity: (e.target.value || undefined) as Polarity | undefined,
                          };
                          setEditing({ ...editing, jacks: next });
                        }}
                        className="md:col-span-2 rounded bg-slate-900 border border-slate-700 px-2 py-1"
                      >
                        <option value="">Sin polaridad</option>
                        {POLARITY_OPTIONS.map((p) => (
                          <option key={p.value} value={p.value}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                      <input
                        value={jack.voltageRange ?? ''}
                        onChange={(e) => {
                          const next = [...editing.jacks];
                          next[idx] = { ...jack, voltageRange: e.target.value || undefined };
                          setEditing({ ...editing, jacks: next });
                        }}
                        placeholder="Rango (ej. 0 a +5V)"
                        className="md:col-span-2 rounded bg-slate-900 border border-slate-700 px-2 py-1"
                      />
                      <input
                        value={jack.description}
                        onChange={(e) => {
                          const next = [...editing.jacks];
                          next[idx] = { ...jack, description: e.target.value };
                          setEditing({ ...editing, jacks: next });
                        }}
                        placeholder="Explicación"
                        className="md:col-span-2 rounded bg-slate-900 border border-slate-700 px-2 py-1"
                      />
                      <button
                        type="button"
                        disabled={editing.jacks.length <= 1}
                        title="Eliminar jack"
                        onClick={() =>
                          setEditing({
                            ...editing,
                            jacks: editing.jacks.filter((_, jIdx) => jIdx !== idx),
                          })
                        }
                        className="md:col-span-1 inline-flex justify-center p-1 text-slate-500 hover:text-rose-400 disabled:opacity-30 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {SIGNAL_TYPE_OPTIONS.map((st) => {
                        const selected = jack.signalTypes.includes(st);
                        return (
                          <button
                            key={st}
                            type="button"
                            onClick={() => {
                              if (selected && jack.signalTypes.length <= 1) return;
                              const nextTypes = selected
                                ? jack.signalTypes.filter((t) => t !== st)
                                : [...jack.signalTypes, st];
                              const next = [...editing.jacks];
                              next[idx] = { ...jack, signalTypes: nextTypes };
                              setEditing({ ...editing, jacks: next });
                            }}
                            className={`px-2 py-0.5 rounded-full border text-[10px] cursor-pointer ${
                              selected
                                ? 'bg-sky-500/20 border-sky-500 text-sky-300'
                                : 'bg-slate-900 border-slate-700 text-slate-400'
                            }`}
                          >
                            {st}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Editable Controls */}
            <div className="space-y-2">
              <div className="flex justify-between items-center">
                <h3 className="text-sm font-medium text-slate-200">Perillas, Switches y Controles</h3>
                <button
                  onClick={() =>
                    setEditing({
                      ...editing,
                      controls: [
                        ...editing.controls,
                        {
                          id: nextUniqueId('ctrl', editing.controls.map((c) => c.id)),
                          label: 'Nuevo Control',
                          type: 'knob',
                          description: 'Función del control.',
                        } as ControlSpec,
                      ],
                    })
                  }
                  className="text-xs text-sky-400 hover:underline cursor-pointer"
                >
                  + Añadir control
                </button>
              </div>
              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {editing.controls.map((ctrl, idx) => (
                  <div key={ctrl.id} className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center bg-slate-950 p-2 rounded-lg border border-slate-800 text-xs">
                    <input
                      value={ctrl.label}
                      onChange={(e) => {
                        const next = [...editing.controls];
                        next[idx] = { ...ctrl, label: e.target.value };
                        setEditing({ ...editing, controls: next });
                      }}
                      placeholder="Nombre"
                      className="md:col-span-3 rounded bg-slate-900 border border-slate-700 px-2 py-1"
                    />
                    <select
                      value={ctrl.type}
                      onChange={(e) => {
                        const next = [...editing.controls];
                        next[idx] = { ...ctrl, type: e.target.value as ControlSpec['type'] };
                        setEditing({ ...editing, controls: next });
                      }}
                      className="md:col-span-2 rounded bg-slate-900 border border-slate-700 px-2 py-1"
                    >
                      {CONTROL_TYPE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <input
                      value={ctrl.range ?? ''}
                      onChange={(e) => {
                        const next = [...editing.controls];
                        next[idx] = { ...ctrl, range: e.target.value || undefined };
                        setEditing({ ...editing, controls: next });
                      }}
                      placeholder="Rango"
                      className="md:col-span-2 rounded bg-slate-900 border border-slate-700 px-2 py-1"
                    />
                    <input
                      value={ctrl.description}
                      onChange={(e) => {
                        const next = [...editing.controls];
                        next[idx] = { ...ctrl, description: e.target.value };
                        setEditing({ ...editing, controls: next });
                      }}
                      placeholder="Explicación"
                      className="md:col-span-4 rounded bg-slate-900 border border-slate-700 px-2 py-1"
                    />
                    <button
                      type="button"
                      title="Eliminar control"
                      onClick={() =>
                        setEditing({
                          ...editing,
                          controls: editing.controls.filter((_, cIdx) => cIdx !== idx),
                        })
                      }
                      className="md:col-span-1 inline-flex justify-center p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <label className="block text-sm">
              <span className="text-xs text-slate-400">Notas prácticas (una por línea)</span>
              <textarea
                rows={3}
                value={notesText}
                onChange={(e) => setNotesText(e.target.value)}
                className="mt-1 w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-slate-100 text-xs"
              />
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => {
                  setEditing(null);
                  setIsCreating(false);
                }}
                className="rounded-lg border border-slate-700 px-4 py-2 text-xs text-slate-300 hover:bg-slate-800 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                onClick={handleSaveEdit}
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 px-4 py-2 text-xs font-medium text-white cursor-pointer"
              >
                <Save className="w-4 h-4" /> Guardar corrección
              </button>
            </div>
          </div>
        ) : activeModule ? (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
              <div>
                <div className="flex items-center gap-2">
                  <BookOpen className="w-5 h-5 text-sky-400" />
                  <h2 className="text-xl font-bold text-slate-100">{activeModule.name}</h2>
                  {activeModule.hp && (
                    <span className="text-xs bg-slate-800 text-slate-300 px-2 py-0.5 rounded-full">
                      {activeModule.hp} HP
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-400 mt-1">
                  {activeModule.manufacturer} · {activeModule.category} · Revisión v{activeModule.revision} ({activeModule.lastReviewed})
                </p>
              </div>

              <button
                onClick={() => {
                  setIsCreating(false);
                  setStatusMsg(null);
                  setErrorMsg(null);
                  setNotesText(activeModule.practicalNotes.join('\n'));
                  setEditing(structuredClone(activeModule));
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3 py-1.5 text-xs text-slate-200 cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" /> Revisar / Corregir ficha
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-3.5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-sky-400 mb-1">Qué hace</h3>
                <p className="text-sm text-slate-200 leading-relaxed">{activeModule.summary}</p>
              </div>
              <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-3.5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-emerald-400 mb-1">Rol en tu sistema</h3>
                <p className="text-sm text-slate-200 leading-relaxed">{activeModule.roleInSystem}</p>
              </div>
            </div>

            <div>
              <h3 className="text-sm font-semibold text-slate-200 mb-2">
                Entradas y Salidas ({activeModule.jacks.length})
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {activeModule.jacks.map((j) => {
                  const badge = getJackDirectionBadge(j);
                  return (
                    <div key={j.id} className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-100">{j.label}</span>
                        <span className={`px-2 py-0.5 rounded border text-[10px] ${badge.cls}`}>
                          {badge.text}
                        </span>
                      </div>
                      {(j.voltageRange || j.polarity) && (
                        <div className="text-[11px] text-amber-300/90 mt-0.5">
                          {[j.voltageRange, j.polarity].filter(Boolean).join(' · ')}
                        </div>
                      )}
                      <p className="text-slate-400 mt-1">{j.description}</p>
                    </div>
                  );
                })}
              </div>
            </div>

            {activeModule.controls.length > 0 && (
              <div>
                <h3 className="text-sm font-semibold text-slate-200 mb-2">
                  Perillas, Switches y Controles ({activeModule.controls.length})
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {activeModule.controls.map((c) => (
                    <div key={c.id} className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-100">{c.label}</span>
                        <span className="text-[10px] text-slate-400 uppercase">{c.type}</span>
                      </div>
                      {c.range && <div className="text-[11px] text-sky-300 mt-0.5">{c.range}</div>}
                      {c.options && <div className="text-[11px] text-sky-300 mt-0.5">Opciones: {c.options.join(' / ')}</div>}
                      <p className="text-slate-400 mt-1">{c.description}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {(activeModule.normalizations.length > 0 || activeModule.practicalNotes.length > 0) && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {activeModule.normalizations.length > 0 && (
                  <div className="rounded-xl border border-amber-900/50 bg-amber-950/20 p-3.5 text-xs space-y-1.5">
                    <h3 className="font-semibold text-amber-300">Conexiones internas (Normalizaciones)</h3>
                    {activeModule.normalizations.map((n, i) => (
                      <p key={i} className="text-slate-300">• {n.note}</p>
                    ))}
                  </div>
                )}
                {activeModule.practicalNotes.length > 0 && (
                  <div className="rounded-xl border border-sky-900/50 bg-sky-950/20 p-3.5 text-xs space-y-1.5">
                    <h3 className="font-semibold text-sky-300">Notas prácticas</h3>
                    {activeModule.practicalNotes.map((note, i) => (
                      <p key={i} className="text-slate-300">• {note}</p>
                    ))}
                  </div>
                )}
              </div>
            )}

            {activeModule.sources.length > 0 && (
              <div className="text-[11px] text-slate-500 pt-2 border-t border-slate-800">
                Fuentes consultadas: {activeModule.sources.join(', ')}
              </div>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
};
