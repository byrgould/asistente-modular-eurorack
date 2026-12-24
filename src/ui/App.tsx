import { useEffect, useState } from 'react';
import { BookMarked, BookOpen, Cpu, Moon, SlidersHorizontal, Sun } from 'lucide-react';
import type { AnalyzedPatch, ModuleSpec, RackConfig } from '../core/types';
import { api } from './api';
import { ModuleLibraryView } from './components/ModuleLibraryView';
import { RackManagerView } from './components/RackManagerView';
import { PatchWorkspaceView } from './components/PatchWorkspaceView';
import { NotebookView } from './components/NotebookView';

type AppSection = 'workspace' | 'library' | 'rack' | 'notebook';

export function App() {
  const [section, setSection] = useState<AppSection>('workspace');
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      return localStorage.getItem('eurorack-theme') === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });
  const [modules, setModules] = useState<ModuleSpec[]>([]);
  const [rack, setRack] = useState<RackConfig | null>(null);
  const [patches, setPatches] = useState<AnalyzedPatch[]>([]);
  const [workspacePatch, setWorkspacePatch] = useState<AnalyzedPatch | null>(null);
  const [workspaceLoadKey, setWorkspaceLoadKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAll = async () => {
    try {
      setLoading(true);
      const [mRes, rRes, pRes] = await Promise.all([
        api.getModules(),
        api.getRack(),
        api.getPatches(),
      ]);
      setModules(mRes.modules);
      setRack(rRes.rack);
      setPatches(pRes.patches);
      if (!workspacePatch && pRes.patches.length > 0) {
        setWorkspacePatch(pRes.patches[0]);
      }
      setError(null);
    } catch (err: any) {
      setError(err?.message ?? 'No se pudo conectar con el servidor local (puerto 3001).');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('eurorack-theme', theme);
    } catch {
      // Ignore storage errors in restricted contexts
    }
  }, [theme]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center text-slate-300 text-sm">
        Cargando inventario de módulos y cuaderno de laboratorio...
      </div>
    );
  }

  if (error || !rack) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-6 text-center space-y-3">
        <div className="text-rose-400 font-semibold">No se pudo iniciar la aplicación</div>
        <p className="text-sm text-slate-400 max-w-md">{error}</p>
        <p className="text-xs text-slate-500">Ejecuta `npm run dev` en la carpeta del proyecto.</p>
      </div>
    );
  }

  const navItems: Array<{ id: AppSection; label: string; icon: any }> = [
    { id: 'workspace', label: 'Taller de Patches', icon: SlidersHorizontal },
    { id: 'library', label: `Biblioteca (${modules.length})`, icon: BookOpen },
    { id: 'rack', label: `Mi Rack (${rack.instances.filter((i) => i.active).length})`, icon: Cpu },
    { id: 'notebook', label: `Cuaderno (${patches.length})`, icon: BookMarked },
  ];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      <header className="border-b border-slate-800 bg-slate-900/70 backdrop-blur sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-base md:text-lg font-bold tracking-tight text-slate-100">
              Asistente Modular Eurorack
            </h1>
            <p className="text-[11px] text-slate-400">
              Consulta, diseño, verificación y cuaderno de investigación artística
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <nav className="flex flex-wrap gap-1.5">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    onClick={() => setSection(item.id)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer transition ${
                      section === item.id
                        ? 'bg-sky-600 text-white shadow'
                        : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {item.label}
                  </button>
                );
              })}
            </nav>

            <button
              type="button"
              onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              aria-pressed={theme === 'light'}
              title={theme === 'dark' ? 'Cambiar a tema claro de alto contraste' : 'Volver a tema oscuro'}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 hover:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 cursor-pointer transition"
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5 text-amber-300" /> : <Moon className="w-3.5 h-3.5 text-sky-400" />}
              {theme === 'dark' ? 'Tema claro' : 'Tema oscuro'}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 py-6">
        <div className={section === 'workspace' ? '' : 'hidden'}>
          <PatchWorkspaceView
            key={workspaceLoadKey}
            rack={rack}
            modules={modules}
            initialPatch={workspacePatch}
            savedPatchIds={patches.map((p) => p.id)}
            theme={theme}
            isVisible={section === 'workspace'}
            onPatchSaved={(saved) => {
              setPatches((prev) => [saved, ...prev.filter((p) => p.id !== saved.id)]);
              setWorkspacePatch(saved);
            }}
            onClearWorkspace={() => setWorkspacePatch(null)}
          />
        </div>

        {section === 'library' && (
          <ModuleLibraryView
            modules={modules}
            onSaveModule={async (spec) => {
              const res = await api.updateModule(spec);
              setModules((prev) => prev.map((m) => (m.id === res.module.id ? res.module : m)));
            }}
            onCreateModule={async (spec) => {
              const res = await api.createModule(spec);
              setModules((prev) =>
                prev.some((m) => m.id === res.module.id)
                  ? prev.map((m) => (m.id === res.module.id ? res.module : m))
                  : [...prev, res.module],
              );
            }}
          />
        )}

        {section === 'rack' && (
          <RackManagerView
            rack={rack}
            modules={modules}
            onSaveRack={async (nextRack) => {
              const res = await api.saveRack(nextRack);
              setRack(res.rack);
            }}
          />
        )}

        {section === 'notebook' && (
          <NotebookView
            patches={patches}
            rack={rack}
            modules={modules}
            theme={theme}
            onLoadInWorkspace={(p) => {
              setWorkspacePatch(p);
              setWorkspaceLoadKey((k) => k + 1);
              setSection('workspace');
            }}
            onDeletePatch={async (id) => {
              await api.deletePatch(id);
              setPatches((prev) => prev.filter((p) => p.id !== id));
              if (workspacePatch?.id === id) {
                setWorkspacePatch(null);
                setWorkspaceLoadKey((k) => k + 1);
              }
            }}
          />
        )}
      </main>
    </div>
  );
}

export default App;
