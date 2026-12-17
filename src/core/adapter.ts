import type { AnalyzedPatch, ModuleSpec, PatchDocument, RackConfig, RackInstance } from './types';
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

const MOTHER_MODULE = 'moog-mother-32';
const CANONICAL_MOTHERS = new Set(['mother-32-1', 'mother-32-2', 'mother-32-3']);

function pickInstance(
  rack: RackConfig,
  moduleId: string,
  canonicalId: string,
  reserved: Set<string> = new Set(),
  used: Set<string> = new Set(),
): RackInstance | undefined {
  const active = rack.instances.filter(
    (i) => i.active && i.moduleId === moduleId && !used.has(i.instanceId),
  );
  return (
    active.find((i) => i.instanceId === canonicalId) ??
    active
      .filter((i) => !reserved.has(i.instanceId))
      .sort((a, b) => a.order - b.order)[0]
  );
}

function pickVoices(rack: RackConfig): [RackInstance | undefined, RackInstance | undefined] {
  const voice1 = pickInstance(rack, MOTHER_MODULE, 'mother-32-1', CANONICAL_MOTHERS);
  const used = new Set(voice1 ? [voice1.instanceId] : []);
  const voice2 = pickInstance(rack, MOTHER_MODULE, 'mother-32-2', CANONICAL_MOTHERS, used);
  return [voice1, voice2];
}

/**
 * Adapts an existing patch to hardware substitutions, deactivated modules,
 * or sonic expansions while preserving remaining routing and notes.
 */
export function adaptPatch(patch: PatchDocument, req: AdaptationRequest): AdaptationResult {
  const clone: PatchDocument = structuredClone(patch);
  const notes: string[] = [];

  function missingHardware(required: [string, string, RackInstance | undefined][]): AdaptationResult {
    for (const [moduleId, name, instance] of required) {
      if (instance) continue;
      const inactive = req.rack.instances.some((i) => i.moduleId === moduleId && !i.active);
      notes.push(`No se aplicó la acción: ${inactive ? `${name} está desactivado` : `falta ${name}`} en el rack.`);
    }
    return { patch: analyzePatch(clone, req.rack, req.modules), notes };
  }

  if (req.action === 'add-stereo-filter-qpas') {
    const qpas = pickInstance(req.rack, 'make-noise-qpas', 'qpas-1');
    const xoh = pickInstance(req.rack, 'make-noise-xoh', 'xoh-1');
    if (!qpas || !xoh) {
      return missingHardware([
        ['make-noise-qpas', 'Make Noise QPAS', qpas],
        ['make-noise-xoh', 'Make Noise XOH', xoh],
      ]);
    }

    const [voice1, voice2] = pickVoices(req.rack);
    const multimod = pickInstance(req.rack, 'make-noise-multimod', 'multimod-1');
    const activeSet = new Set(clone.activeInstanceIds);
    activeSet.add(qpas.instanceId);
    clone.activeInstanceIds = Array.from(activeSet);

    const voices: Array<[RackInstance | undefined, string, string]> = [
      [voice1, 'Voz 1', 'in-l'],
      [voice2, 'Voz 2', 'in-r'],
    ];
    const rerouted = clone.connections.map((c) => {
      const voice = voices.find(
        ([v]) =>
          v?.instanceId === c.from.instanceId &&
          c.from.jackId === 'vca-out' &&
          c.to.instanceId === xoh.instanceId,
      );
      if (!voice) return c;
      notes.push(
        `Audio de ${c.from.instanceId} redirigido desde XOH hacia Make Noise QPAS (${voice[2]}).`,
      );
      return { ...c, to: { instanceId: qpas.instanceId, jackId: voice[2] } };
    });
    for (const [voice, role] of [[voice1, 'Voz 1'], [voice2, 'Voz 2']] as const) {
      if (!voice) {
        notes.push(`No se redirigió el audio de la ${role}: Moog Mother-32 no activo en el rack.`);
      }
    }

    const hasXohOutputFromQpas = rerouted.some(
      (c) => c.from.instanceId === qpas.instanceId && c.to.instanceId === xoh.instanceId,
    );
    if (!hasXohOutputFromQpas) {
      rerouted.push(
        {
          id: `adapt-qpas-l-${Date.now()}`,
          from: { instanceId: qpas.instanceId, jackId: 'lp-l' },
          to: { instanceId: xoh.instanceId, jackId: 'cha-l' },
          note: 'Salida Paso Bajo izquierda hacia XOH.',
        },
        {
          id: `adapt-qpas-r-${Date.now()}`,
          from: { instanceId: qpas.instanceId, jackId: 'lp-r' },
          to: { instanceId: xoh.instanceId, jackId: 'cha-r' },
          note: 'Salida Paso Bajo derecha hacia XOH.',
        },
      );
      notes.push('Conectadas las salidas estéreo LP de QPAS hacia XOH ChA L/R.');
    }

    if (multimod && activeSet.has(multimod.instanceId)) {
      rerouted.push(
        {
          id: `adapt-mm-radl-${Date.now()}`,
          from: { instanceId: multimod.instanceId, jackId: 'out-1' },
          to: { instanceId: qpas.instanceId, jackId: 'rad-l-cv' },
        },
        {
          id: `adapt-mm-radr-${Date.now()}`,
          from: { instanceId: multimod.instanceId, jackId: 'out-8' },
          to: { instanceId: qpas.instanceId, jackId: 'rad-r-cv' },
        },
      );
      notes.push('Añadida modulación estéreo de MultiMod sobre Radiate L/R en QPAS.');
    }

    clone.connections = rerouted;
    clone.title = `${clone.title} (con QPAS)`;
  } else if (req.action === 'swap-a141-4-for-mother32-eg') {
    const a141 = pickInstance(req.rack, 'doepfer-a-141-4', 'a-141-4-1');
    const [voice1, voice2] = pickVoices(req.rack);
    if (!a141 || !voice1 || !voice2) {
      return missingHardware([
        ['doepfer-a-141-4', 'Doepfer A-141-4', a141],
        [MOTHER_MODULE, 'Moog Mother-32 (Voz 1)', voice1],
        [MOTHER_MODULE, 'Moog Mother-32 (Voz 2)', voice2],
      ]);
    }

    const sourceId = a141.instanceId;
    clone.activeInstanceIds = clone.activeInstanceIds.filter((id) => id !== sourceId);
    clone.connections = clone.connections
      .filter((c) => c.from.instanceId !== sourceId)
      .map((c) => {
        if (c.to.instanceId === sourceId && c.to.jackId === 'gate-1') {
          notes.push('Gate 1 redirigido directamente a Mother-32 #1 GATE (envolvente interna).');
          return { ...c, to: { instanceId: voice1.instanceId, jackId: 'gate-in' } };
        }
        if (c.to.instanceId === sourceId && c.to.jackId === 'gate-2') {
          notes.push('Gate 2 redirigido directamente a Mother-32 #2 GATE (envolvente interna).');
          return { ...c, to: { instanceId: voice2.instanceId, jackId: 'gate-in' } };
        }
        return c;
      });
    notes.push('Se retiró el Doepfer A-141-4; ajusta Attack, Decay y Sustain idénticos en ambos Mother-32.');
  } else if (req.action === 'swap-vco-mod-for-1voct-sum') {
    const utune = pickInstance(req.rack, 'tubbutec-utune', 'utune-1');
    const a1803 = pickInstance(req.rack, 'doepfer-a-180-3', 'a-180-3-1');
    const a185 = pickInstance(req.rack, 'doepfer-a-185-2', 'a-185-2-1');
    const maths = pickInstance(req.rack, 'make-noise-maths', 'maths-1');
    const a183 = pickInstance(req.rack, 'doepfer-a-183-2', 'a-183-2-1');
    const [voice1, voice2] = pickVoices(req.rack);
    if (!utune || !a1803 || !a185 || !maths || !voice1 || !voice2) {
      return missingHardware([
        ['tubbutec-utune', 'Tubbutec µTune', utune],
        ['doepfer-a-180-3', 'Doepfer A-180-3', a1803],
        ['doepfer-a-185-2', 'Doepfer A-185-2', a185],
        ['make-noise-maths', 'Make Noise Maths', maths],
        [MOTHER_MODULE, 'Moog Mother-32 (Voz 1)', voice1],
        [MOTHER_MODULE, 'Moog Mother-32 (Voz 2)', voice2],
      ]);
    }

    const activeSet = new Set(clone.activeInstanceIds);
    activeSet.add(a185.instanceId);
    activeSet.add(maths.instanceId);
    clone.activeInstanceIds = Array.from(activeSet);

    const filtered = clone.connections.filter(
      (c) =>
        !(
          c.from.instanceId === a1803.instanceId &&
          (c.to.jackId === 'vco-mod' || c.to.jackId === 'vco-1v-oct')
        ) &&
        !(
          c.from.instanceId === utune.instanceId &&
          (c.from.jackId === 'cv-out-1' || c.from.jackId === 'cv-out-2') &&
          c.to.jackId === 'vco-1v-oct'
        ) &&
        !(
          a183 &&
          c.from.instanceId === a183.instanceId &&
          c.to.instanceId === maths.instanceId &&
          c.to.jackId === 'ch2-in'
        ),
    );

    filtered.push(
      {
        id: `adapt-v1-p-${Date.now()}`,
        from: { instanceId: utune.instanceId, jackId: 'cv-out-1' },
        to: { instanceId: a185.instanceId, jackId: 'in-2' },
      },
      {
        id: `adapt-v1-vib-${Date.now()}`,
        from: { instanceId: a1803.instanceId, jackId: 'out-1a' },
        to: { instanceId: a185.instanceId, jackId: 'in-3' },
      },
      {
        id: `adapt-v1-sum-${Date.now()}`,
        from: { instanceId: a185.instanceId, jackId: 'out-pos-1' },
        to: { instanceId: voice1.instanceId, jackId: 'vco-1v-oct' },
      },
      {
        id: `adapt-v2-p-${Date.now()}`,
        from: { instanceId: utune.instanceId, jackId: 'cv-out-2' },
        to: { instanceId: maths.instanceId, jackId: 'ch2-in' },
      },
      {
        id: `adapt-v2-vib-${Date.now()}`,
        from: { instanceId: a1803.instanceId, jackId: 'out-1b' },
        to: { instanceId: maths.instanceId, jackId: 'ch3-in' },
      },
      {
        id: `adapt-v2-sum-${Date.now()}`,
        from: { instanceId: maths.instanceId, jackId: 'sum-out' },
        to: { instanceId: voice2.instanceId, jackId: 'vco-1v-oct' },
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

  clone.updatedAt = new Date().toISOString();
  return {
    patch: analyzePatch(clone, req.rack, req.modules),
    notes,
  };
}
