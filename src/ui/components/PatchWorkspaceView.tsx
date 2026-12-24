import React, { Suspense, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  Info,
  Lightbulb,
  Plus,
  Save,
  Sliders,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import type {
  AnalyzedPatch,
  ControlSpec,
  JackSpec,
  ModuleSpec,
  OrderedConnection,
  PatchConnection,
  PatchControlState,
  PatchDocument,
  RackConfig,
  RackInstance,
} from '../../core/types';
import { analyzePatch } from '../../core/analyzer';
import { DESIGN_PRESETS, type DesignPresetId } from '../../core/designer';
import type { AdaptationAction } from '../../core/adapter';
import { api } from '../api';

const PatchDiagram = React.lazy(() =>
  import('./PatchDiagram').then((m) => ({ default: m.PatchDiagram })),
);

function toPatchDocument(patch: PatchDocument): PatchDocument {
  return {
    schemaVersion: patch.schemaVersion,
    id: patch.id,
    title: patch.title,
    createdAt: patch.createdAt,
    updatedAt: patch.updatedAt,
    tags: patch.tags,
    goal: patch.goal,
    personalNotes: patch.personalNotes,
    activeInstanceIds: patch.activeInstanceIds,
    connections: patch.connections,
    controlStates: patch.controlStates,
  };
}

function jackDirectionShortLabel(jack: JackSpec): string {
  if (jack.direction === 'output') return 'Salida';
  if (jack.direction === 'input') return 'Entrada';
  return jack.polarity === 'passive' ? 'Pasivo' : 'Bidireccional';
}

interface PatchWorkspaceViewProps {
  rack: RackConfig;
  modules: ModuleSpec[];
  initialPatch?: AnalyzedPatch | null;
  savedPatchIds?: string[];
  theme?: 'dark' | 'light';
  isVisible?: boolean;
  onPatchSaved: (saved: AnalyzedPatch) => void;
  onClearWorkspace?: () => void;
}

function parseTags(raw: string): string[] {
  return raw
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
}

const EMPTY_DOC = (rack: RackConfig): PatchDocument => {
  const now = new Date().toISOString();
  return {
    schemaVersion: 1,
    id: `patch-${Date.now()}`,
    title: 'Nuevo Patch Experimental',
    createdAt: now,
    updatedAt: now,
    tags: [],
    goal: '',
    personalNotes: '',
    activeInstanceIds: rack.instances.filter((i) => i.active).map((i) => i.instanceId),
    connections: [],
    controlStates: [],
  };
};

interface CableEditorProps {
  activeInstances: RackInstance[];
  rackMap: Map<string, RackInstance>;
  connections: PatchConnection[];
  orderedConnections?: OrderedConnection[];
  fromInstance: string;
  fromJack: string;
  fromJacks: JackSpec[];
  toInstance: string;
  toJack: string;
  toJacks: JackSpec[];
  connNote: string;
  onFromInstanceChange: (instanceId: string) => void;
  onFromJackChange: (jackId: string) => void;
  onToInstanceChange: (instanceId: string) => void;
  onToJackChange: (jackId: string) => void;
  onConnNoteChange: (note: string) => void;
  onAddConnection: () => void;
  onRemoveConnection: (connectionId: string) => void;
}

const CableEditor: React.FC<CableEditorProps> = ({
  activeInstances,
  rackMap,
  connections,
  orderedConnections,
  fromInstance,
  fromJack,
  fromJacks,
  toInstance,
  toJack,
  toJacks,
  connNote,
  onFromInstanceChange,
  onFromJackChange,
  onToInstanceChange,
  onToJackChange,
  onConnNoteChange,
  onAddConnection,
  onRemoveConnection,
}) => (
  <>
    <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
      <div>
        <h3 className="text-sm font-semibold text-slate-100">
          Agregar cable (en cualquier orden)
        </h3>
        <p className="text-xs text-slate-400">
          No necesitas seguir el orden de la señal ni saber de voltajes; el sistema ordenará e interpretará las conexiones por ti.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
        <div className="space-y-2 bg-slate-950/70 p-3 rounded-lg border border-slate-800">
          <span className="font-semibold text-amber-300 block">Desde (Origen)</span>
          <select
            value={fromInstance}
            onChange={(e) => onFromInstanceChange(e.target.value)}
            className="w-full rounded bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-slate-100"
          >
            {activeInstances.map((i) => (
              <option key={i.instanceId} value={i.instanceId}>
                {i.alias}
              </option>
            ))}
          </select>
          <select
            value={fromJack || fromJacks[0]?.id || ''}
            onChange={(e) => onFromJackChange(e.target.value)}
            className="w-full rounded bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-slate-100"
          >
            {fromJacks.map((j) => (
              <option key={j.id} value={j.id}>
                {j.label} ({jackDirectionShortLabel(j)})
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-2 bg-slate-950/70 p-3 rounded-lg border border-slate-800">
          <span className="font-semibold text-emerald-300 block">Hacia (Destino)</span>
          <select
            value={toInstance}
            onChange={(e) => onToInstanceChange(e.target.value)}
            className="w-full rounded bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-slate-100"
          >
            {activeInstances.map((i) => (
              <option key={i.instanceId} value={i.instanceId}>
                {i.alias}
              </option>
            ))}
          </select>
          <select
            value={toJack || toJacks[0]?.id || ''}
            onChange={(e) => onToJackChange(e.target.value)}
            className="w-full rounded bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-slate-100"
          >
            {toJacks.map((j) => (
              <option key={j.id} value={j.id}>
                {j.label} ({jackDirectionShortLabel(j)})
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="flex gap-2">
        <input
          value={connNote}
          onChange={(e) => onConnNoteChange(e.target.value)}
          placeholder="Nota opcional del cable (ej. para que vibre la voz 1)..."
          className="flex-1 rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-xs text-slate-100"
        />
        <button
          onClick={onAddConnection}
          className="inline-flex items-center gap-1 rounded-lg bg-sky-600 hover:bg-sky-500 px-4 py-1.5 text-xs font-medium text-white cursor-pointer"
        >
          <Plus className="w-4 h-4" /> Conectar cable
        </button>
      </div>
    </div>

    {/* Connection list */}
    <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-2">
      <h3 className="text-sm font-semibold text-slate-200">
        Cables registrados ({connections.length})
      </h3>
      {connections.length === 0 ? (
        <p className="text-xs text-slate-500">
          Aún no hay cables. Agrega conexiones arriba o diseña un patch base en la pestaña 4.
        </p>
      ) : (
        <div className="space-y-1.5 max-h-[380px] overflow-y-auto pr-1">
          {(orderedConnections ?? connections).map((c, idx) => {
            const fromInst = rackMap.get(c.from.instanceId);
            const toInst = rackMap.get(c.to.instanceId);
            const stepNumber = 'stepNumber' in c && typeof c.stepNumber === 'number' ? c.stepNumber : idx + 1;
            const explanation = 'explanation' in c && typeof c.explanation === 'string' ? c.explanation : undefined;
            return (
              <div
                key={c.id}
                className="flex items-center justify-between gap-2 rounded-lg bg-slate-950/70 border border-slate-800 px-3 py-2 text-xs"
              >
                <div className="space-y-0.5">
                  <div className="text-slate-100 font-medium">
                    <span className="text-sky-400 mr-1.5">#{stepNumber}</span>
                    {fromInst?.alias ?? c.from.instanceId} ({c.from.jackId}) →{' '}
                    {toInst?.alias ?? c.to.instanceId} ({c.to.jackId})
                  </div>
                  {explanation && <div className="text-[11px] text-slate-400">{explanation}</div>}
                </div>
                <button
                  onClick={() => onRemoveConnection(c.id)}
                  className="text-slate-500 hover:text-rose-400 p-1 cursor-pointer"
                  title="Quitar cable"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  </>
);

interface ControlEditorProps {
  activeInstances: RackInstance[];
  rackMap: Map<string, RackInstance>;
  controlStates: PatchControlState[];
  ctrlInstance: string;
  ctrlId: string;
  ctrlList: ControlSpec[];
  ctrlValue: string;
  onCtrlInstanceChange: (instanceId: string) => void;
  onCtrlIdChange: (controlId: string) => void;
  onCtrlValueChange: (value: string) => void;
  onAddControlState: () => void;
  onRemoveControlState: (index: number) => void;
}

const ControlEditor: React.FC<ControlEditorProps> = ({
  activeInstances,
  rackMap,
  controlStates,
  ctrlInstance,
  ctrlId,
  ctrlList,
  ctrlValue,
  onCtrlInstanceChange,
  onCtrlIdChange,
  onCtrlValueChange,
  onAddControlState,
  onRemoveControlState,
}) => (
  <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
    <div className="flex items-center gap-2">
      <Sliders className="w-4 h-4 text-amber-400" />
      <h3 className="text-sm font-semibold text-slate-100">Estado de perillas y switches</h3>
    </div>

    <div className="space-y-2 text-xs">
      <select
        value={ctrlInstance}
        onChange={(e) => onCtrlInstanceChange(e.target.value)}
        className="w-full rounded bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-slate-100"
      >
        {activeInstances.map((i) => (
          <option key={i.instanceId} value={i.instanceId}>
            {i.alias}
          </option>
        ))}
      </select>

      <select
        value={ctrlId || ctrlList[0]?.id || ''}
        onChange={(e) => onCtrlIdChange(e.target.value)}
        className="w-full rounded bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-slate-100"
      >
        {ctrlList.map((k) => (
          <option key={k.id} value={k.id}>
            {k.label}
          </option>
        ))}
      </select>

      <div className="flex gap-2">
        <input
          value={ctrlValue}
          onChange={(e) => onCtrlValueChange(e.target.value)}
          placeholder="Posición (ej. 12:00, Full CW, EG, Cycle Unique)"
          className="flex-1 rounded bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-slate-100"
        />
        <button
          onClick={onAddControlState}
          className="rounded-lg bg-amber-600 hover:bg-amber-500 px-3 py-1.5 text-xs font-medium text-white cursor-pointer"
        >
          Fijar
        </button>
      </div>
    </div>

    <div className="space-y-1.5 max-h-[300px] overflow-y-auto pt-2">
      {controlStates.map((cs, i) => {
        const inst = rackMap.get(cs.instanceId);
        return (
          <div
            key={i}
            className="flex items-center justify-between text-xs bg-slate-950/70 border border-slate-800 rounded px-2.5 py-1.5"
          >
            <span>
              <span className="text-slate-300">{inst?.alias ?? cs.instanceId}</span> ·{' '}
              <span className="text-slate-400">{cs.controlId}:</span>{' '}
              <span className="text-amber-300 font-medium">{cs.value}</span>
            </span>
            <button
              onClick={() => onRemoveControlState(i)}
              className="text-slate-500 hover:text-rose-400 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  </div>
);

export const PatchWorkspaceView: React.FC<PatchWorkspaceViewProps> = ({
  rack,
  modules,
  initialPatch,
  savedPatchIds = [],
  theme = 'dark',
  isVisible = true,
  onPatchSaved,
  onClearWorkspace,
}) => {
  const modulesMap = useMemo(() => new Map(modules.map((m) => [m.id, m])), [modules]);
  const rackMap = useMemo(() => new Map(rack.instances.map((i) => [i.instanceId, i])), [rack]);
  const activeInstances = useMemo(() => rack.instances.filter((i) => i.active), [rack]);

  const [doc, setDoc] = useState<PatchDocument>(() =>
    initialPatch ? toPatchDocument(initialPatch) : EMPTY_DOC(rack),
  );
  const [tagsText, setTagsText] = useState(() => (initialPatch?.tags ?? []).join(', '));
  const [activeTab, setActiveTab] = useState<'connections' | 'diagram' | 'explanation' | 'design'>('connections');
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [adaptationNotes, setAdaptationNotes] = useState<string[]>([]);

  // Free-order cable form state
  const [fromInstance, setFromInstance] = useState(activeInstances[0]?.instanceId ?? '');
  const [fromJack, setFromJack] = useState('');
  const [toInstance, setToInstance] = useState(activeInstances[1]?.instanceId ?? activeInstances[0]?.instanceId ?? '');
  const [toJack, setToJack] = useState('');
  const [connNote, setConnNote] = useState('');

  // Control state form
  const [ctrlInstance, setCtrlInstance] = useState(activeInstances[0]?.instanceId ?? '');
  const [ctrlId, setCtrlId] = useState('');
  const [ctrlValue, setCtrlValue] = useState('');

  // Designer state
  const [presetId, setPresetId] = useState<DesignPresetId>('duophonic-vibrato');
  const [customGoal, setCustomGoal] = useState('');

  useEffect(() => {
    const activeIds = new Set(activeInstances.map((i) => i.instanceId));
    const fallback = activeInstances[0]?.instanceId ?? '';
    if (!activeIds.has(fromInstance)) {
      setFromInstance(fallback);
      setFromJack('');
    }
    if (!activeIds.has(toInstance)) {
      setToInstance(activeInstances[1]?.instanceId ?? fallback);
      setToJack('');
    }
    if (!activeIds.has(ctrlInstance)) {
      setCtrlInstance(fallback);
      setCtrlId('');
    }
  }, [activeInstances, fromInstance, toInstance, ctrlInstance]);

  const analyzed = useMemo<AnalyzedPatch | null>(
    () =>
      doc.connections.length > 0 || doc.controlStates.length > 0
        ? analyzePatch(doc, rack, modulesMap)
        : null,
    [doc, rack, modulesMap],
  );

  const getJacksForInstance = (instanceId: string) => {
    const inst = rackMap.get(instanceId);
    const mod = inst ? modulesMap.get(inst.moduleId) : undefined;
    return mod?.jacks ?? [];
  };

  const getControlsForInstance = (instanceId: string) => {
    const inst = rackMap.get(instanceId);
    const mod = inst ? modulesMap.get(inst.moduleId) : undefined;
    return mod?.controls ?? [];
  };

  const fromJacks = getJacksForInstance(fromInstance);
  const toJacks = getJacksForInstance(toInstance);
  const ctrlList = getControlsForInstance(ctrlInstance);

  const effectiveFromJack = fromJacks.some((j) => j.id === fromJack)
    ? fromJack
    : (fromJacks[0]?.id ?? '');
  const effectiveToJack = toJacks.some((j) => j.id === toJack)
    ? toJack
    : (toJacks[0]?.id ?? '');
  const effectiveCtrlId = ctrlList.some((c) => c.id === ctrlId)
    ? ctrlId
    : (ctrlList[0]?.id ?? '');

  const addConnection = () => {
    if (!fromInstance || !toInstance || !effectiveFromJack || !effectiveToJack) return;

    const newConn: PatchConnection = {
      id: `conn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      from: { instanceId: fromInstance, jackId: effectiveFromJack },
      to: { instanceId: toInstance, jackId: effectiveToJack },
      note: connNote.trim() || undefined,
    };

    setConnNote('');
    setAdaptationNotes([]);
    setDoc((prev) => ({
      ...prev,
      connections: [...prev.connections, newConn],
    }));
  };

  const removeConnection = (connId: string) => {
    setDoc((prev) => ({
      ...prev,
      connections: prev.connections.filter((c) => c.id !== connId),
    }));
  };

  const removeControlState = (index: number) => {
    setDoc((prev) => ({
      ...prev,
      controlStates: prev.controlStates.filter((_, idx) => idx !== index),
    }));
  };

  const addControlState = () => {
    if (!ctrlInstance || !effectiveCtrlId || !ctrlValue.trim()) return;
    const entry: PatchControlState = {
      instanceId: ctrlInstance,
      controlId: effectiveCtrlId,
      value: ctrlValue.trim(),
    };
    setCtrlValue('');
    setDoc((prev) => ({
      ...prev,
      controlStates: [
        ...prev.controlStates.filter(
          (c) => !(c.instanceId === entry.instanceId && c.controlId === entry.controlId),
        ),
        entry,
      ],
    }));
  };

  const isSavedPatch = savedPatchIds.includes(doc.id);

  const buildCopyId = (title: string): string => {
    const slug =
      title
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 64)
        .replace(/-+$/g, '') || 'patch-copia';
    const taken = new Set([...savedPatchIds, doc.id]);
    if (!taken.has(slug)) return slug;
    let suffix = 2;
    while (taken.has(`${slug}-${suffix}`)) {
      suffix++;
    }
    return `${slug}-${suffix}`;
  };

  const handleSave = async () => {
    if (busy) return;
    const trimmedTitle = doc.title.trim();
    if (!trimmedTitle) {
      setErrorBanner('El título del patch no puede estar vacío.');
      return;
    }

    setBusy(true);
    setErrorBanner(null);
    setStatusBanner(null);
    try {
      const parsedTags = parseTags(tagsText);
      const isExisting = isSavedPatch && /^[a-zA-Z0-9_-]+$/.test(doc.id);
      const cleanId = isExisting ? doc.id : buildCopyId(trimmedTitle);
      const payload: PatchDocument = {
        ...doc,
        id: cleanId,
        title: trimmedTitle,
        tags: parsedTags,
        activeInstanceIds: isExisting ? doc.activeInstanceIds : activeInstances.map((i) => i.instanceId),
      };
      const res = isExisting ? await api.updatePatch(payload) : await api.savePatch(payload);
      setDoc(toPatchDocument(res.patch));
      setTagsText(res.patch.tags.join(', '));
      onPatchSaved(res.patch);
      setStatusBanner(`Patch guardado como "${cleanId}.json" y exportado a "${cleanId}.md" en data/patches/.`);
    } catch (err: unknown) {
      setErrorBanner(err instanceof Error ? err.message : 'No se pudo guardar el patch.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAsCopy = async () => {
    if (busy) return;
    const trimmedTitle = doc.title.trim();
    if (!trimmedTitle) {
      setErrorBanner('El título del patch no puede estar vacío.');
      return;
    }

    setBusy(true);
    setErrorBanner(null);
    setStatusBanner(null);
    try {
      const now = new Date().toISOString();
      const copyTitle =
        isSavedPatch && trimmedTitle === initialPatch?.title.trim()
          ? `${trimmedTitle} (copia)`
          : trimmedTitle;
      const copyId = buildCopyId(copyTitle);
      const res = await api.savePatch({
        ...doc,
        id: copyId,
        title: copyTitle,
        tags: parseTags(tagsText),
        activeInstanceIds: activeInstances.map((i) => i.instanceId),
        createdAt: now,
      });
      setDoc(toPatchDocument(res.patch));
      setTagsText(res.patch.tags.join(', '));
      onPatchSaved(res.patch);
      setStatusBanner(
        `Copia nueva guardada como "${copyId}.json" y "${copyId}.md" en data/patches/ (sin sobrescribir el original).`,
      );
    } catch (err: unknown) {
      setErrorBanner(err instanceof Error ? err.message : 'No se pudo guardar la copia.');
    } finally {
      setBusy(false);
    }
  };

  const handleDesign = async () => {
    if (busy) return;
    setBusy(true);
    setErrorBanner(null);
    setStatusBanner(null);
    try {
      const res = await api.designPatch({
        presetId,
        customGoal: customGoal.trim() || undefined,
        activeInstanceIds: activeInstances.map((i) => i.instanceId),
      });
      setDoc(toPatchDocument(res.patch));
      setTagsText(res.patch.tags.join(', '));
      setAdaptationNotes([]);
      onClearWorkspace?.();
      setActiveTab('explanation');
      setStatusBanner('Patch diseñado automáticamente usando los módulos activos de tu rack.');
    } catch (err: unknown) {
      setErrorBanner(err instanceof Error ? err.message : 'No se pudo diseñar el patch.');
    } finally {
      setBusy(false);
    }
  };

  const handleAdapt = async (action: AdaptationAction) => {
    if (busy) return;
    setBusy(true);
    setErrorBanner(null);
    setStatusBanner(null);
    try {
      const res = await api.adaptPatch({
        patch: { ...doc, tags: parseTags(tagsText) },
        action,
      });
      setDoc(toPatchDocument(res.patch));
      setTagsText(res.patch.tags.join(', '));
      setAdaptationNotes(res.notes);
      setStatusBanner('Patch adaptado. Revisa las notas de adaptación y guarda si deseas conservar esta versión.');
    } catch (err: unknown) {
      setErrorBanner(err instanceof Error ? err.message : 'No se pudo adaptar el patch.');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadMarkdown = async () => {
    setErrorBanner(null);
    try {
      const res = await api.exportPatch({ ...doc, tags: parseTags(tagsText) });
      const blob = new Blob([res.markdown], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${doc.id || 'patch'}.md`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      setErrorBanner(
        err instanceof Error ? err.message : 'No se pudo exportar el archivo Markdown.',
      );
    }
  };

  return (
    <div className="space-y-5">
      {/* Top metadata bar */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <input
            value={doc.title}
            onChange={(e) => setDoc({ ...doc, title: e.target.value })}
            placeholder="Nombre del patch..."
            className="text-lg font-bold bg-transparent border-b border-slate-700 focus:border-sky-500 focus:outline-none text-slate-100 flex-1 min-w-[260px] pb-1"
          />
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => {
                const fresh = EMPTY_DOC(rack);
                setDoc(fresh);
                setTagsText('');
                setAdaptationNotes([]);
                setErrorBanner(null);
                onClearWorkspace?.();
                setStatusBanner('Nuevo lienzo limpio listo para registrar conexiones en cualquier orden.');
              }}
              className="rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3 py-1.5 text-xs text-slate-200 cursor-pointer"
            >
              Limpiar / Nuevo
            </button>
            <button
              onClick={handleDownloadMarkdown}
              disabled={doc.connections.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 px-3 py-1.5 text-xs text-slate-200 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Descargar Markdown
            </button>
            {(isSavedPatch || doc.connections.length > 0) && (
              <button
                onClick={handleSaveAsCopy}
                disabled={busy}
                title="Guarda un archivo nuevo en el Cuaderno sin sobrescribir el patch original"
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-700/70 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 px-3 py-1.5 text-xs font-medium text-emerald-300 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" /> Guardar como copia
              </button>
            )}
            <button
              onClick={handleSave}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 px-4 py-1.5 text-xs font-medium text-white cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" /> {isSavedPatch ? 'Actualizar y Verificar' : 'Guardar y Verificar'}
            </button>
          </div>
        </div>

        <p className="text-[11px] text-slate-400">
          {isSavedPatch ? (
            <>
              Editando <code className="text-slate-300">{doc.id}.json</code>: <strong>Actualizar y Verificar</strong> sobrescribe este patch; si cambiaste el nombre o quieres conservar el original, usa <strong>Guardar como copia</strong>.
            </>
          ) : (
            'Patch nuevo sin guardar aún en el Cuaderno.'
          )}
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <input
            value={doc.goal}
            onChange={(e) => setDoc({ ...doc, goal: e.target.value })}
            placeholder="Objetivo sonoro o idea artística (opcional)..."
            className="rounded-lg bg-slate-950 border border-slate-800 px-3 py-2 text-slate-200"
          />
          <input
            value={tagsText}
            onChange={(e) => setTagsText(e.target.value)}
            onBlur={() => setDoc((prev) => ({ ...prev, tags: parseTags(tagsText) }))}
            placeholder="Etiquetas separadas por coma (ej. duofonia, vibrato, investigacion)"
            className="rounded-lg bg-slate-950 border border-slate-800 px-3 py-2 text-slate-200"
          />
        </div>

        <textarea
          rows={2}
          value={doc.personalNotes}
          onChange={(e) => setDoc({ ...doc, personalNotes: e.target.value })}
          placeholder="Notas personales de laboratorio (hallazgos, ajustes finos, impresiones sonoras)..."
          className="w-full rounded-lg bg-slate-950 border border-slate-800 px-3 py-2 text-xs text-slate-200"
        />
      </div>

      {errorBanner && (
        <div className="rounded-lg border border-rose-700/60 bg-rose-950/30 px-4 py-2 text-xs text-rose-300">
          {errorBanner}
        </div>
      )}

      {statusBanner && (
        <div className="rounded-lg border border-sky-700/60 bg-sky-950/50 px-4 py-2 text-xs text-sky-200">
          {statusBanner}
        </div>
      )}

      {/* Mode navigation tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-2">
        {[
          { id: 'connections', label: `1. Cables y Controles (${doc.connections.length})` },
          { id: 'diagram', label: '2. Diagrama Visual' },
          { id: 'explanation', label: '3. Verificación y Explicación' },
          { id: 'design', label: '4. Diseñar / Adaptar Patch' },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as any)}
            className={`rounded-lg px-3.5 py-2 text-xs font-medium cursor-pointer transition ${
              activeTab === tab.id
                ? 'bg-sky-600 text-white'
                : 'bg-slate-900 text-slate-300 border border-slate-800 hover:border-slate-700'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB 1: Free-order connections & controls */}
      {activeTab === 'connections' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 space-y-4">
            <CableEditor
              activeInstances={activeInstances}
              rackMap={rackMap}
              connections={doc.connections}
              orderedConnections={analyzed?.verification.orderedConnections}
              fromInstance={fromInstance}
              fromJack={effectiveFromJack}
              fromJacks={fromJacks}
              toInstance={toInstance}
              toJack={effectiveToJack}
              toJacks={toJacks}
              connNote={connNote}
              onFromInstanceChange={(instanceId) => {
                setFromInstance(instanceId);
                setFromJack('');
              }}
              onFromJackChange={setFromJack}
              onToInstanceChange={(instanceId) => {
                setToInstance(instanceId);
                setToJack('');
              }}
              onToJackChange={setToJack}
              onConnNoteChange={setConnNote}
              onAddConnection={addConnection}
              onRemoveConnection={removeConnection}
            />
          </div>

          {/* Control positions */}
          <div className="lg:col-span-5 space-y-4">
            <ControlEditor
              activeInstances={activeInstances}
              rackMap={rackMap}
              controlStates={doc.controlStates}
              ctrlInstance={ctrlInstance}
              ctrlId={effectiveCtrlId}
              ctrlList={ctrlList}
              ctrlValue={ctrlValue}
              onCtrlInstanceChange={(instanceId) => {
                setCtrlInstance(instanceId);
                setCtrlId('');
              }}
              onCtrlIdChange={setCtrlId}
              onCtrlValueChange={setCtrlValue}
              onAddControlState={addControlState}
              onRemoveControlState={removeControlState}
            />
          </div>
        </div>
      )}

      {/* TAB 2: Interactive Diagram */}
      {activeTab === 'diagram' && isVisible && (
        <div className="space-y-3">
          {analyzed ? (
            <Suspense
              fallback={
                <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-8 text-center text-sm text-slate-400">
                  Cargando diagrama interactivo...
                </div>
              }
            >
              <PatchDiagram patch={analyzed} rack={rack} modules={modulesMap} theme={theme} />
            </Suspense>
          ) : (
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-8 text-center text-sm text-slate-400">
              Agrega conexiones en la pestaña 1 o diseña un patch en la pestaña 4 para generar el diagrama visual.
            </div>
          )}
        </div>
      )}

      {/* TAB 3: Verification & Didactic Explanation */}
      {activeTab === 'explanation' && (
        <div className="space-y-4">
          {!analyzed ? (
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-8 text-center text-sm text-slate-400">
              Aún no hay conexiones analizadas.
            </div>
          ) : (
            <>
              <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-4 space-y-2">
                <div className="flex items-center gap-2 text-emerald-400 font-semibold text-sm">
                  <CheckCircle2 className="w-4 h-4" /> Explicación general del patch
                </div>
                <p className="text-sm text-slate-200 leading-relaxed">{analyzed.explanation.overview}</p>
              </div>

              {analyzed.verification.advisories.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-sm font-semibold text-slate-200">
                    Avisos orientativos ({analyzed.verification.advisories.length})
                  </h3>
                  {analyzed.verification.advisories.map((adv) => (
                    <div
                      key={adv.id}
                      className={`rounded-xl border p-3 text-xs flex gap-2.5 items-start ${
                        adv.severity === 'caution'
                          ? 'border-amber-700/70 bg-amber-950/30 text-amber-100'
                          : adv.severity === 'tip'
                            ? 'border-sky-700/70 bg-sky-950/30 text-sky-100'
                            : 'border-slate-700 bg-slate-900 text-slate-200'
                      }`}
                    >
                      {adv.severity === 'caution' ? (
                        <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                      ) : adv.severity === 'tip' ? (
                        <Lightbulb className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                      ) : (
                        <Info className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                      )}
                      <div>
                        <div className="font-semibold">{adv.title}</div>
                        <div className="opacity-90 mt-0.5">{adv.detail}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
                    Flujo de Notas, Pitch y Gates
                  </h4>
                  {analyzed.explanation.pitchAndGateFlow.length === 0 ? (
                    <p className="text-xs text-slate-500">Sin rutas de Pitch/Gate registradas.</p>
                  ) : (
                    analyzed.explanation.pitchAndGateFlow.map((l, i) => (
                      <p key={i} className="text-xs text-slate-300 leading-relaxed">{l}</p>
                    ))
                  )}
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-amber-400">
                    Flujo de Modulación
                  </h4>
                  {analyzed.explanation.modulationFlow.length === 0 ? (
                    <p className="text-xs text-slate-500">Sin modulaciones registradas.</p>
                  ) : (
                    analyzed.explanation.modulationFlow.map((l, i) => (
                      <p key={i} className="text-xs text-slate-300 leading-relaxed">{l}</p>
                    ))
                  )}
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-cyan-400">
                    Flujo de Audio
                  </h4>
                  {analyzed.explanation.audioFlow.length === 0 ? (
                    <p className="text-xs text-slate-500">Sin rutas de audio registradas.</p>
                  ) : (
                    analyzed.explanation.audioFlow.map((l, i) => (
                      <p key={i} className="text-xs text-slate-300 leading-relaxed">{l}</p>
                    ))
                  )}
                </div>
              </div>

              {analyzed.explanation.learningHighlights.length > 0 && (
                <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-1.5">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-purple-400">
                    Comportamiento interno y normalizaciones afectadas
                  </h4>
                  {analyzed.explanation.learningHighlights.map((h, i) => (
                    <p key={i} className="text-xs text-slate-300">• {h}</p>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* TAB 4: Offline Designer & Patch Adapter */}
      {activeTab === 'design' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-sky-400" />
              <div>
                <h3 className="text-base font-semibold text-slate-100">Diseñar patch a solicitud (Offline)</h3>
                <p className="text-xs text-slate-400">
                  Construye un patch completo adaptado automáticamente a los módulos que tienes activos en tu rack.
                </p>
              </div>
            </div>

            <div className="space-y-2">
              {DESIGN_PRESETS.map((p) => (
                <button
                  key={p.id}
                  onClick={() => setPresetId(p.id)}
                  className={`w-full text-left rounded-xl p-3 border cursor-pointer transition ${
                    presetId === p.id
                      ? 'border-sky-500 bg-sky-950/30'
                      : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                  }`}
                >
                  <div className="text-sm font-medium text-slate-100">{p.title}</div>
                  <div className="text-xs text-slate-400 mt-0.5">{p.subtitle}</div>
                </button>
              ))}
            </div>

            <input
              value={customGoal}
              onChange={(e) => setCustomGoal(e.target.value)}
              placeholder="Objetivo personal opcional para documentar este diseño..."
              className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-slate-100"
            />

            <button
              onClick={handleDesign}
              disabled={busy}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-50 py-2.5 text-sm font-medium text-white cursor-pointer"
            >
              <Sparkles className="w-4 h-4" /> Generar patch con mi rack activo
            </button>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Wand2 className="w-5 h-5 text-amber-400" />
              <div>
                <h3 className="text-base font-semibold text-slate-100">Adaptar patch actual</h3>
                <p className="text-xs text-slate-400">
                  Transforma el patch cargado sustituyendo módulos o añadiendo etapas de procesamiento.
                </p>
              </div>
            </div>

            <div className="space-y-2.5">
              <button
                onClick={() => handleAdapt('add-stereo-filter-qpas')}
                disabled={busy || doc.connections.length === 0}
                className="w-full text-left rounded-xl border border-slate-800 bg-slate-950/70 hover:border-amber-500/60 disabled:opacity-40 p-3 cursor-pointer"
              >
                <div className="text-sm font-medium text-slate-100">Pasar voces por filtro estéreo Make Noise QPAS</div>
                <div className="text-xs text-slate-400">
                  Inserta QPAS antes de XOH y añade modulación estéreo de MultiMod sobre Radiate L/R.
                </div>
              </button>

              <button
                onClick={() => handleAdapt('swap-a141-4-for-mother32-eg')}
                disabled={busy || doc.connections.length === 0}
                className="w-full text-left rounded-xl border border-slate-800 bg-slate-950/70 hover:border-amber-500/60 disabled:opacity-40 p-3 cursor-pointer"
              >
                <div className="text-sm font-medium text-slate-100">Sustituir Doepfer A-141-4 por envolventes internas de Mother-32</div>
                <div className="text-xs text-slate-400">
                  Libera el Quad VCADSR y conecta los Gates directamente a los Mother-32 #1 y #2.
                </div>
              </button>

              <button
                onClick={() => handleAdapt('swap-vco-mod-for-1voct-sum')}
                disabled={busy || doc.connections.length === 0}
                className="w-full text-left rounded-xl border border-slate-800 bg-slate-950/70 hover:border-amber-500/60 disabled:opacity-40 p-3 cursor-pointer"
              >
                <div className="text-sm font-medium text-slate-100">Mover vibrato de VCO MOD a suma directa 1V/Oct (A-185-2 + Maths)</div>
                <div className="text-xs text-slate-400">
                  Útil si prefieres sumar el vibrato directamente en las entradas 1V/OCT de ambos osciladores.
                </div>
              </button>

              <button
                onClick={() => handleAdapt('remove-inactive-modules')}
                disabled={busy || doc.connections.length === 0}
                className="w-full text-left rounded-xl border border-slate-800 bg-slate-950/70 hover:border-amber-500/60 disabled:opacity-40 p-3 cursor-pointer"
              >
                <div className="text-sm font-medium text-slate-100">Limpiar módulos desactivados en el rack</div>
                <div className="text-xs text-slate-400">
                  Elimina conexiones huérfanas si desactivaste algún módulo en el Gestor de Rack.
                </div>
              </button>
            </div>

            {adaptationNotes.length > 0 && (
              <div className="rounded-xl border border-amber-700/60 bg-amber-950/30 p-3 text-xs space-y-1 text-amber-100">
                <div className="font-semibold">Cambios aplicados:</div>
                {adaptationNotes.map((n, i) => (
                  <p key={i}>• {n}</p>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
