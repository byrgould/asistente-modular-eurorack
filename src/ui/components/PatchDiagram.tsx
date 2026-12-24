import React, { useMemo } from 'react';
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import type {
  AnalyzedPatch,
  ModuleSpec,
  OrderedConnection,
  RackConfig,
  SignalType,
} from '../../core/types';

interface ModuleNodeData extends Record<string, unknown> {
  alias: string;
  manufacturer: string;
  stageLabel: string;
  jacksInUse: Array<{
    jackId: string;
    label: string;
    direction: 'input' | 'output' | 'bidirectional';
    hasIn: boolean;
    hasOut: boolean;
  }>;
  controls: Array<{ label: string; value: string }>;
}

const SIGNAL_STYLES: Record<SignalType, { color: string; label: string; dashed?: boolean }> = {
  audio: { color: '#06b6d4', label: 'Audio' },
  'cv-pitch': { color: '#10b981', label: 'CV Pitch (1V/Oct)' },
  'cv-mod': { color: '#f59e0b', label: 'CV Modulación', dashed: true },
  gate: { color: '#ec4899', label: 'Gate' },
  trigger: { color: '#a855f7', label: 'Trigger' },
  clock: { color: '#8b5cf6', label: 'Clock', dashed: true },
  midi: { color: '#3b82f6', label: 'MIDI' },
  utility: { color: '#94a3b8', label: 'Utilidad' },
};

const STAGE_COLUMN: Record<OrderedConnection['stage'], number> = {
  'midi-clock': 0,
  'pitch-gate': 1,
  modulation: 2,
  utility: 2,
  audio: 3,
};

function ModuleCardNode({ data }: NodeProps<Node<ModuleNodeData>>) {
  return (
    <div className="min-w-[230px] max-w-[270px] rounded-xl border border-slate-700 bg-slate-900/95 shadow-xl text-xs">
      <div className="border-b border-slate-700/80 bg-slate-800/80 px-3 py-2 rounded-t-xl">
        <div className="font-semibold text-slate-100 truncate">{data.alias}</div>
        <div className="text-[10px] text-slate-400 flex justify-between">
          <span>{data.manufacturer}</span>
          <span className="text-sky-400">{data.stageLabel}</span>
        </div>
      </div>

      <div className="p-2.5 space-y-1.5">
        {data.jacksInUse.map((j) => (
          <div
            key={j.jackId}
            className="relative flex items-center justify-between rounded bg-slate-950/70 px-2 py-1 text-[11px]"
          >
            {j.hasIn && (
              <Handle
                type="target"
                position={Position.Left}
                id={`in-${j.jackId}`}
                className="!w-2.5 !h-2.5 !bg-emerald-400 !border-slate-600"
              />
            )}
            <span className="text-slate-200 truncate px-1">{j.label}</span>
            <span className="text-[9px] uppercase tracking-wider text-slate-500">
              {j.direction === 'output' ? 'OUT' : j.direction === 'input' ? 'IN' : 'I/O'}
            </span>
            {j.hasOut && (
              <Handle
                type="source"
                position={Position.Right}
                id={`out-${j.jackId}`}
                className="!w-2.5 !h-2.5 !bg-amber-400 !border-slate-600"
              />
            )}
          </div>
        ))}

        {data.controls.length > 0 && (
          <div className="mt-2 border-t border-slate-800 pt-1.5 space-y-0.5">
            <div className="text-[10px] font-medium text-slate-400">Controles:</div>
            {data.controls.slice(0, 4).map((c, idx) => (
              <div key={idx} className="flex justify-between text-[10px] text-slate-300 gap-2">
                <span className="truncate text-slate-400">{c.label}:</span>
                <span className="font-medium text-amber-300 truncate">{c.value}</span>
              </div>
            ))}
            {data.controls.length > 4 && (
              <div className="text-[10px] text-slate-500">+{data.controls.length - 4} más...</div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

const nodeTypes = { moduleCard: ModuleCardNode };

interface PatchDiagramProps {
  patch: AnalyzedPatch;
  rack: RackConfig;
  modules: Map<string, ModuleSpec>;
  theme?: 'dark' | 'light';
}

export const PatchDiagram: React.FC<PatchDiagramProps> = ({
  patch,
  rack,
  modules,
  theme = 'dark',
}) => {
  const { nodes, baseEdges } = useMemo(() => {
    const rackMap = new Map(rack.instances.map((i) => [i.instanceId, i]));
    const usedIds = new Set<string>();
    const instanceColumn = new Map<string, number>();

    for (const c of patch.verification.orderedConnections) {
      usedIds.add(c.from.instanceId);
      usedIds.add(c.to.instanceId);
      const colFrom = STAGE_COLUMN[c.stage];
      const colTo = Math.min(3, colFrom + 1);
      if (!instanceColumn.has(c.from.instanceId)) instanceColumn.set(c.from.instanceId, colFrom);
      instanceColumn.set(c.to.instanceId, Math.max(instanceColumn.get(c.to.instanceId) ?? 0, colTo));
    }

    const colBuckets = new Map<number, string[]>();
    for (const id of usedIds) {
      const col = instanceColumn.get(id) ?? 1;
      if (!colBuckets.has(col)) colBuckets.set(col, []);
      colBuckets.get(col)!.push(id);
    }

    const builtNodes: Node<ModuleNodeData>[] = [];
    for (const [col, ids] of colBuckets.entries()) {
      let currentY = 0;
      ids.forEach((instanceId) => {
        const inst = rackMap.get(instanceId);
        const mod = inst ? modules.get(inst.moduleId) : undefined;
        const jackMap = new Map<string, ModuleNodeData['jacksInUse'][number]>();

        const upsertJack = (jackId: string, usage: 'from' | 'to') => {
          const j = mod?.jacks.find((x) => x.id === jackId);
          const dir = j?.direction ?? (usage === 'from' ? 'output' : 'input');
          const existing = jackMap.get(jackId);
          if (existing) {
            existing.hasIn = existing.hasIn || usage === 'to' || dir === 'input' || dir === 'bidirectional';
            existing.hasOut = existing.hasOut || usage === 'from' || dir === 'output' || dir === 'bidirectional';
            return;
          }
          jackMap.set(jackId, {
            jackId,
            label: j?.label ?? jackId,
            direction: dir,
            hasIn: usage === 'to' || dir === 'input' || dir === 'bidirectional',
            hasOut: usage === 'from' || dir === 'output' || dir === 'bidirectional',
          });
        };

        for (const c of patch.verification.orderedConnections) {
          if (c.from.instanceId === instanceId) upsertJack(c.from.jackId, 'from');
          if (c.to.instanceId === instanceId) upsertJack(c.to.jackId, 'to');
        }

        const ctrlList = patch.controlStates
          .filter((cs) => cs.instanceId === instanceId)
          .map((cs) => {
            const ctrl = mod?.controls.find((k) => k.id === cs.controlId);
            return { label: ctrl?.label ?? cs.controlId, value: cs.value };
          });

        const jacksInUse = Array.from(jackMap.values());
        const visibleControls = Math.min(ctrlList.length, 4);
        const estimatedHeight =
          96 +
          jacksInUse.length * 32 +
          (visibleControls > 0 ? 28 + visibleControls * 18 + (ctrlList.length > 4 ? 16 : 0) : 0);

        const stageNames = ['Control / MIDI', 'Pitch / Gate', 'Modulación', 'Audio / Salida'];
        builtNodes.push({
          id: instanceId,
          type: 'moduleCard',
          position: { x: col * 320, y: currentY },
          data: {
            alias: inst?.alias ?? instanceId,
            manufacturer: mod?.manufacturer ?? 'Eurorack',
            stageLabel: stageNames[col] ?? 'Módulo',
            jacksInUse,
            controls: ctrlList,
          },
        });
        currentY += Math.max(190, estimatedHeight) + 28;
      });
    }

    const builtEdges: Edge[] = patch.verification.orderedConnections.map((c) => {
      const st = SIGNAL_STYLES[c.inferredSignalType];
      return {
        id: c.id,
        source: c.from.instanceId,
        sourceHandle: `out-${c.from.jackId}`,
        target: c.to.instanceId,
        targetHandle: `in-${c.to.jackId}`,
        label: `#${c.stepNumber} ${st.label}`,
        animated: c.inferredSignalType === 'clock' || c.inferredSignalType === 'audio',
        style: {
          stroke: st.color,
          strokeWidth: c.inferredSignalType === 'audio' ? 2.6 : 1.8,
          strokeDasharray: st.dashed ? '6 4' : undefined,
        },
        markerEnd: { type: MarkerType.ArrowClosed, color: st.color },
      };
    });

    return { nodes: builtNodes, baseEdges: builtEdges };
  }, [patch, rack, modules]);

  const edges = useMemo<Edge[]>(
    () =>
      baseEdges.map((edge) => ({
        ...edge,
        labelStyle: {
          fill: theme === 'light' ? '#0f172a' : '#e2e8f0',
          fontSize: 10,
          fontWeight: 500,
        },
        labelBgStyle: {
          fill: theme === 'light' ? '#ffffff' : '#0f172a',
          fillOpacity: 0.9,
        },
      })),
    [baseEdges, theme],
  );

  if (nodes.length === 0) {
    return (
      <div className="h-[360px] rounded-xl border border-dashed border-slate-700 flex items-center justify-center text-slate-400 text-sm">
        Agrega al menos una conexión para visualizar el diagrama interactivo.
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-3 text-xs bg-slate-900/70 border border-slate-800 rounded-lg px-3 py-2">
        {Object.entries(SIGNAL_STYLES).map(([key, st]) => (
          <span key={key} className="inline-flex items-center gap-1.5 text-slate-300">
            <span className="w-3 h-1 rounded-full inline-block" style={{ backgroundColor: st.color }} />
            {st.label}
          </span>
        ))}
      </div>
      <div className="h-[520px] w-full rounded-xl border border-slate-800 bg-slate-950 overflow-hidden">
        <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} colorMode={theme} fitView>
          <Background color={theme === 'light' ? '#cbd5e1' : '#1e293b'} gap={20} />
          <Controls />
        </ReactFlow>
      </div>
    </div>
  );
};
