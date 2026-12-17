import type { AnalyzedPatch, ModuleSpec, PatchDocument, RackConfig } from './types';
import { analyzePatch } from './analyzer';

export type AdaptationAction =
  | 'add-stereo-filter-qpas'
  | 'swap-a141-4-for-mother32-eg'
  | 'swap-vco-mod-for-1voct-sum'
  | 'remove-inactive-modules';

export interface AdaptationRequest {
  action: AdaptationAction;
  rack: RackConfig;
  modules: Map<string, ModuleSpec>;
}

export interface AdaptationResult {
  patch: AnalyzedPatch;
  notes: string[];
}

/**
 * Adapts an existing patch to hardware substitutions, deactivated modules,
 * or sonic expansions while preserving remaining routing and notes.
 */
export function adaptPatch(patch: PatchDocument, req: AdaptationRequest): AdaptationResult {
  const clone: PatchDocument = structuredClone(patch);
  clone.updatedAt = new Date().toISOString();
  const notes: string[] = [];

  if (req.action === 'add-stereo-filter-qpas') {
    const activeSet = new Set(clone.activeInstanceIds);
    activeSet.add('qpas-1');
    clone.activeInstanceIds = Array.from(activeSet);

    // Reroute Mother-32 audio outputs going straight to XOH through QPAS
    const rerouted = clone.connections.map((c) => {
      if (
        (c.from.instanceId === 'mother-32-1' || c.from.instanceId === 'mother-32-2') &&
        c.from.jackId === 'vca-out' &&
        c.to.instanceId === 'xoh-1'
      ) {
        const targetJack = c.from.instanceId === 'mother-32-1' ? 'in-l' : 'in-r';
        notes.push(
          `Audio de ${c.from.instanceId} redirigido desde XOH hacia Make Noise QPAS (${targetJack}).`,
        );
        return {
          ...c,
          to: { instanceId: 'qpas-1', jackId: targetJack },
        };
      }
      return c;
    });

    const addedOutputs: string[] = [];
    for (const side of ['l', 'r']) {
      const target = `cha-${side}`;
      const occupied = rerouted.some((c) => c.to.instanceId === 'xoh-1' && (
        c.to.jackId === target || (c.from.instanceId === 'qpas-1' && c.from.jackId.endsWith(`-${side}`))
      ));
      if (occupied) continue;
      const note = `Salida Paso Bajo ${side === 'l' ? 'izquierda' : 'derecha'} hacia XOH.`;
      rerouted.push({
        id: `adapt-qpas-${side}-${Date.now()}`,
        from: { instanceId: 'qpas-1', jackId: `lp-${side}` },
        to: { instanceId: 'xoh-1', jackId: target },
        note,
      });
      addedOutputs.push(note);
    }
    if (addedOutputs.length === 2) notes.push('Conectadas las salidas estéreo LP de QPAS hacia XOH ChA L/R.');
    else if (addedOutputs.length === 1) notes.push(addedOutputs[0]);

    if (activeSet.has('multimod-1')) {
      rerouted.push(
        {
          id: `adapt-mm-radl-${Date.now()}`,
          from: { instanceId: 'multimod-1', jackId: 'out-1' },
          to: { instanceId: 'qpas-1', jackId: 'rad-l-cv' },
        },
        {
          id: `adapt-mm-radr-${Date.now()}`,
          from: { instanceId: 'multimod-1', jackId: 'out-8' },
          to: { instanceId: 'qpas-1', jackId: 'rad-r-cv' },
        },
      );
      notes.push('Añadida modulación estéreo de MultiMod sobre Radiate L/R en QPAS.');
    }

    clone.connections = rerouted;
    clone.title = `${clone.title} (con QPAS)`;
  } else if (req.action === 'swap-a141-4-for-mother32-eg') {
    clone.activeInstanceIds = clone.activeInstanceIds.filter((id) => id !== 'a-141-4-1');
    const updated = clone.connections
      .filter((c) => c.from.instanceId !== 'a-141-4-1')
      .map((c) => {
        if (c.to.instanceId === 'a-141-4-1' && c.to.jackId === 'gate-1') {
          notes.push('Gate 1 redirigido directamente a Mother-32 #1 GATE (envolvente interna).');
          return { ...c, to: { instanceId: 'mother-32-1', jackId: 'gate-in' } };
        }
        if (c.to.instanceId === 'a-141-4-1' && c.to.jackId === 'gate-2') {
          notes.push('Gate 2 redirigido directamente a Mother-32 #2 GATE (envolvente interna).');
          return { ...c, to: { instanceId: 'mother-32-2', jackId: 'gate-in' } };
        }
        return c;
      });
    clone.connections = updated;
    notes.push('Se retiró el Doepfer A-141-4; ajusta Attack, Decay y Sustain idénticos en ambos Mother-32.');
  } else if (req.action === 'swap-vco-mod-for-1voct-sum') {
    const activeSet = new Set(clone.activeInstanceIds);
    activeSet.add('a-185-2-1');
    activeSet.add('maths-1');
    clone.activeInstanceIds = Array.from(activeSet);

    const filtered = clone.connections.filter(
      (c) =>
        !(
          c.from.instanceId === 'a-180-3-1' &&
          (c.to.jackId === 'vco-mod' || c.to.jackId === 'vco-1v-oct')
        ) &&
        !(
          c.from.instanceId === 'utune-1' &&
          (c.from.jackId === 'cv-out-1' || c.from.jackId === 'cv-out-2') &&
          c.to.jackId === 'vco-1v-oct'
        ) &&
        !(c.from.instanceId === 'a-183-2-1' && c.to.instanceId === 'maths-1' && c.to.jackId === 'ch2-in'),
    );

    filtered.push(
      {
        id: `adapt-v1-p-${Date.now()}`,
        from: { instanceId: 'utune-1', jackId: 'cv-out-1' },
        to: { instanceId: 'a-185-2-1', jackId: 'in-2' },
      },
      {
        id: `adapt-v1-vib-${Date.now()}`,
        from: { instanceId: 'a-180-3-1', jackId: 'out-1a' },
        to: { instanceId: 'a-185-2-1', jackId: 'in-3' },
      },
      {
        id: `adapt-v1-sum-${Date.now()}`,
        from: { instanceId: 'a-185-2-1', jackId: 'out-pos-1' },
        to: { instanceId: 'mother-32-1', jackId: 'vco-1v-oct' },
      },
      {
        id: `adapt-v2-p-${Date.now()}`,
        from: { instanceId: 'utune-1', jackId: 'cv-out-2' },
        to: { instanceId: 'maths-1', jackId: 'ch2-in' },
      },
      {
        id: `adapt-v2-vib-${Date.now()}`,
        from: { instanceId: 'a-180-3-1', jackId: 'out-1b' },
        to: { instanceId: 'maths-1', jackId: 'ch3-in' },
      },
      {
        id: `adapt-v2-sum-${Date.now()}`,
        from: { instanceId: 'maths-1', jackId: 'sum-out' },
        to: { instanceId: 'mother-32-2', jackId: 'vco-1v-oct' },
      },
    );

    clone.connections = filtered;
    notes.push(
      'Vibrato movido de VCO MOD hacia suma directa en VCO 1V/OCT (Voz 1 por A-185-2, Voz 2 por Maths SUM).',
      'IMPORTANTE: deja In 1 e In 4 del A-185-2 en centro (0) y calibra el atenuverter CH. 2 de Maths por octavas.',
    );
  } else {
    // remove-inactive-modules
    const rackActive = new Set(req.rack.instances.filter((i) => i.active).map((i) => i.instanceId));
    const before = clone.connections.length;
    clone.connections = clone.connections.filter(
      (c) => rackActive.has(c.from.instanceId) && rackActive.has(c.to.instanceId),
    );
    clone.controlStates = clone.controlStates.filter((cs) => rackActive.has(cs.instanceId));
    clone.activeInstanceIds = clone.activeInstanceIds.filter((id) => rackActive.has(id));
    const removed = before - clone.connections.length;
    notes.push(
      removed > 0
        ? `Se limpiaron ${removed} conexiones que pertenecían a módulos desactivados en el rack.`
        : 'Todas las conexiones pertenecen a módulos activos en tu rack.',
    );
  }

  return {
    patch: analyzePatch(clone, req.rack, req.modules),
    notes,
  };
}
