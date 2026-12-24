import React, { Suspense, useMemo, useState } from 'react';
import { Calendar, Download, FolderOpen, Search, Tag, Trash2 } from 'lucide-react';
import type { AnalyzedPatch, ModuleSpec, RackConfig } from '../../core/types';
import { analyzePatch } from '../../core/analyzer';
import { api } from '../api';

const PatchDiagram = React.lazy(() =>
  import('./PatchDiagram').then((m) => ({ default: m.PatchDiagram })),
);

interface NotebookViewProps {
  patches: AnalyzedPatch[];
  rack: RackConfig;
  modules: ModuleSpec[];
  theme?: 'dark' | 'light';
  onLoadInWorkspace: (patch: AnalyzedPatch) => void;
  onDeletePatch: (id: string) => Promise<void>;
}

export const NotebookView: React.FC<NotebookViewProps> = ({
  patches,
  rack,
  modules,
  theme = 'dark',
  onLoadInWorkspace,
  onDeletePatch,
}) => {
  const modulesMap = useMemo(() => new Map(modules.map((m) => [m.id, m])), [modules]);
  const [search, setSearch] = useState('');
  const [tagFilter, setTagFilter] = useState('ALL');
  const [selectedId, setSelectedId] = useState<string>(patches[0]?.id ?? '');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const allTags = useMemo(() => {
    const s = new Set<string>();
    patches.forEach((p) => p.tags.forEach((t) => s.add(t)));
    return ['ALL', ...Array.from(s)];
  }, [patches]);

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return patches.filter((p) => {
      if (tagFilter !== 'ALL' && !p.tags.includes(tagFilter)) return false;
      return (
        p.title.toLowerCase().includes(q) ||
        p.goal.toLowerCase().includes(q) ||
        p.personalNotes.toLowerCase().includes(q) ||
        p.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [patches, search, tagFilter]);

  const active = useMemo(
    () => filtered.find((p) => p.id === selectedId) ?? filtered[0] ?? null,
    [filtered, selectedId],
  );

  const analyzedActive = useMemo(
    () => (active ? analyzePatch(active, rack, modulesMap) : null),
    [active, rack, modulesMap],
  );

  const handleExportMd = async (patch: AnalyzedPatch) => {
    setErrorMsg(null);
    try {
      const res = await api.exportPatch(patch);
      const blob = new Blob([res.markdown], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${patch.id}.md`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudo exportar el archivo Markdown.',
      );
    }
  };

  const handleDelete = async (patch: AnalyzedPatch) => {
    if (deletingId) return;
    if (
      !window.confirm(
        `¿Eliminar el patch "${patch.title}" (${patch.id}) del Cuaderno? Esta acción borra los archivos .json y .md.`,
      )
    ) {
      return;
    }
    setDeletingId(patch.id);
    setErrorMsg(null);
    try {
      await onDeletePatch(patch.id);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo eliminar el patch.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <div className="lg:col-span-4 space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar en el cuaderno..."
            className="w-full rounded-lg bg-slate-900 border border-slate-700 pl-9 pr-3 py-2 text-sm text-slate-100"
          />
        </div>

        <div className="flex flex-wrap gap-1.5">
          {allTags.map((tag) => (
            <button
              key={tag}
              onClick={() => setTagFilter(tag)}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs border cursor-pointer ${
                tagFilter === tag
                  ? 'bg-sky-500/20 border-sky-500 text-sky-300'
                  : 'bg-slate-900 border-slate-700 text-slate-400'
              }`}
            >
              {tag !== 'ALL' && <Tag className="w-3 h-3" />}
              {tag === 'ALL' ? 'Todas' : tag}
            </button>
          ))}
        </div>

        <div className="space-y-2 max-h-[580px] overflow-y-auto pr-1">
          {filtered.length === 0 ? (
            <p className="text-xs text-slate-500 p-3">No hay patches que coincidan con el filtro.</p>
          ) : (
            filtered.map((p) => (
              <button
                key={p.id}
                onClick={() => setSelectedId(p.id)}
                className={`w-full text-left rounded-xl p-3 border cursor-pointer ${
                  active?.id === p.id
                    ? 'border-sky-500 bg-slate-800/90'
                    : 'border-slate-800 bg-slate-900/70 hover:border-slate-700'
                }`}
              >
                <div className="font-medium text-sm text-slate-100">{p.title}</div>
                <div className="flex items-center gap-2 text-[11px] text-slate-400 mt-1">
                  <Calendar className="w-3 h-3" />
                  <span>{p.updatedAt.slice(0, 10)}</span>
                  <span>· {p.connections.length} cables</span>
                </div>
              </button>
            ))
          )}
        </div>
      </div>

      <div className="lg:col-span-8">
        {errorMsg && (
          <div className="mb-3 rounded-lg border border-rose-700/60 bg-rose-950/30 px-4 py-2 text-xs text-rose-300">
            {errorMsg}
          </div>
        )}
        {active ? (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
              <div>
                <h2 className="text-xl font-bold text-slate-100">{active.title}</h2>
                <p className="text-xs text-slate-400 mt-1">
                  ID: <code className="text-slate-300">{active.id}</code> · Actualizado:{' '}
                  {active.updatedAt.slice(0, 10)} · Etiquetas:{' '}
                  {active.tags.length > 0 ? active.tags.join(', ') : 'ninguna'}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => onLoadInWorkspace(active)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 px-3 py-1.5 text-xs font-medium text-white cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5" /> Editar / Adaptar
                </button>
                <button
                  onClick={() => handleExportMd(active)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3 py-1.5 text-xs text-slate-200 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> Exportar .md
                </button>
                <button
                  onClick={() => handleDelete(active)}
                  disabled={deletingId === active.id}
                  aria-label="Eliminar patch"
                  title="Eliminar patch"
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-900/60 bg-rose-950/30 hover:bg-rose-900/50 disabled:opacity-40 px-2.5 py-1.5 text-xs text-rose-300 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {active.goal && (
              <div className="text-sm text-slate-200 bg-slate-950/60 border border-slate-800 rounded-xl p-3">
                <span className="text-xs uppercase tracking-wider text-sky-400 block mb-1">Objetivo artístico</span>
                {active.goal}
              </div>
            )}

            {active.personalNotes && (
              <div className="text-xs text-amber-100 bg-amber-950/20 border border-amber-900/50 rounded-xl p-3">
                <span className="font-semibold text-amber-300 block mb-1">Notas personales de laboratorio</span>
                {active.personalNotes}
              </div>
            )}

            {analyzedActive && (
              <Suspense
                fallback={
                  <div className="h-[360px] rounded-xl border border-slate-800 bg-slate-950/60 flex items-center justify-center text-xs text-slate-400">
                    Cargando diagrama interactivo...
                  </div>
                }
              >
                <PatchDiagram patch={analyzedActive} rack={rack} modules={modulesMap} theme={theme} />
              </Suspense>
            )}
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-8 text-center text-sm text-slate-400">
            Selecciona un patch del cuaderno para ver su documentación y diagrama.
          </div>
        )}
      </div>
    </div>
  );
};
