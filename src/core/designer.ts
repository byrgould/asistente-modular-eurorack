import type {
  AnalyzedPatch,
  ModuleSpec,
  PatchConnection,
  PatchControlState,
  PatchDocument,
  RackConfig,
} from './types';
import { analyzePatch } from './analyzer';

export type DesignPresetId =
  | 'duophonic-vibrato'
  | 'nuss-poly-animation'
  | 'generative-ambient-qpas'
  | 'expressive-touch';

export interface DesignPresetMeta {
  id: DesignPresetId;
  title: string;
  subtitle: string;
  recommendedModules: string[];
}

export const DESIGN_PRESETS: DesignPresetMeta[] = [
  {
    id: 'duophonic-vibrato',
    title: 'Duofonía Cycle Unique (1–2 voces) + Vibrato Positivo con Delay',
    subtitle: 'Dos Mother-32 afinados por µTune con vibrato unipolar positivo simultáneo, intensidad maestra y retardo opcional.',
    recommendedModules: ['mother-32-1', 'mother-32-2', 'mother-32-3', 'utune-1', 'a-147-2-1', 'a-183-2-1', 'a-180-3-1', 'a-166-1', 'a-141-4-1', 'xoh-1'],
  },
  {
    id: 'nuss-poly-animation',
    title: 'Polifonía N.U.S.S. de 8 canales (MultiWAVE + PoliMATHS + QXG + QPAS)',
    subtitle: 'Sistema Make Noise N.U.S.S. sincronizado por Channel Index con filtro estéreo animado y salida a XOH.',
    recommendedModules: ['multiwave-1', 'polimaths-1', 'qxg-1', 'qxg-2', 'multimod-1', 'qpas-1', 'xoh-1', 'maths-1'],
  },
  {
    id: 'generative-ambient-qpas',
    title: 'Textura Ambiental Evolutiva con QPAS + MultiMod',
    subtitle: 'Drones/acordes suaves procesados por los 4 núcleos estéreo de QPAS con modulación desfasada.',
    recommendedModules: ['mother-32-1', 'mother-32-2', 'maths-1', 'multimod-1', 'qpas-1', 'xoh-1'],
  },
  {
    id: 'expressive-touch',
    title: 'Interpretación Táctil Expresiva con PrssPnt',
    subtitle: 'Control manual continuo de presión, puerta momentánea y alternada sobre tono, filtro y nivel.',
    recommendedModules: ['prsspnt-1', 'mother-32-1', 'qpas-1', 'a-147-2-1', 'xoh-1'],
  },
];

export interface DesignRequest {
  presetId: DesignPresetId;
  customGoal?: string;
  rack: RackConfig;
  modules: Map<string, ModuleSpec>;
  activeInstanceIds: string[];
}

const PRESET_MODULE_SLOTS: Record<string, string[]> = {
  'moog-mother-32': ['mother-32-1', 'mother-32-2', 'mother-32-3'],
  'tubbutec-utune': ['utune-1'],
  'make-noise-maths': ['maths-1'],
  'make-noise-multimod': ['multimod-1'],
  'make-noise-multiwave': ['multiwave-1'],
  'make-noise-polimaths': ['polimaths-1'],
  'make-noise-qxg': ['qxg-1', 'qxg-2'],
  'make-noise-qpas': ['qpas-1'],
  'make-noise-xoh': ['xoh-1'],
  'make-noise-prsspnt': ['prsspnt-1'],
  'doepfer-a-147-2': ['a-147-2-1'],
  'doepfer-a-183-2': ['a-183-2-1'],
  'doepfer-a-180-3': ['a-180-3-1'],
  'doepfer-a-141-4': ['a-141-4-1'],
  'doepfer-a-166': ['a-166-1'],
};

const CANONICAL_SLOT_IDS = new Set(Object.values(PRESET_MODULE_SLOTS).flat());

function resolvePresetSlots(rack: RackConfig, active: Set<string>): Map<string, string> {
  const resolved = new Map<string, string>();
  const used = new Set<string>();

  // Keep canonical IDs in their own slots when the installed module matches.
  for (const instance of rack.instances) {
    const slots = PRESET_MODULE_SLOTS[instance.moduleId];
    if (slots?.includes(instance.instanceId) && active.has(instance.instanceId)) {
      resolved.set(instance.instanceId, instance.instanceId);
      used.add(instance.instanceId);
    }
  }

  // Fill remaining slots with the remaining active same-model modules in rack order.
  const available = rack.instances
    .map((instance, index) => ({ instance, index }))
    .filter(({ instance }) => active.has(instance.instanceId) && !used.has(instance.instanceId))
    .sort((a, b) => a.instance.order - b.instance.order || a.index - b.index);

  for (const [moduleId, slots] of Object.entries(PRESET_MODULE_SLOTS)) {
    for (const slot of slots) {
      if (resolved.has(slot)) continue;
      const matchIndex = available.findIndex(({ instance }) => instance.moduleId === moduleId);
      if (matchIndex === -1) continue;
      const [match] = available.splice(matchIndex, 1);
      resolved.set(slot, match.instance.instanceId);
    }
  }

  return resolved;
}

export interface DesignerProvider {
  readonly id: string;
  readonly label: string;
  design(request: DesignRequest): AnalyzedPatch;
}

/**
 * Deterministic 100% offline patch designer that builds composable patches
 * adapted to the user's active rack modules.
 */
export class OfflinePatchDesigner implements DesignerProvider {
  readonly id = 'offline-deterministic';
  readonly label = 'Motor Determinista Offline';

  design(request: DesignRequest): AnalyzedPatch {
    const active = new Set(request.activeInstanceIds);
    const now = new Date().toISOString();

    let title = '';
    let goal = request.customGoal?.trim() ?? '';
    let tags: string[] = [];
    let personalNotes = '';
    const connections: PatchConnection[] = [];
    const controlStates: PatchControlState[] = [];

    const slotInstances = resolvePresetSlots(request.rack, active);
    const has = (id: string) =>
      CANONICAL_SLOT_IDS.has(id) ? slotInstances.has(id) : active.has(id);

    if (request.presetId === 'duophonic-vibrato') {
      title = 'Duofonía Cycle Unique + Vibrato Unipolar Positivo con Delay';
      goal =
        goal ||
        'Polifonía de 1 a 2 voces por MIDI DIN en µTune (Cycle Unique) con vibrato unipolar positivo simultáneo, intensidad controlable y retardo opcional.';
      tags = ['duofonia', 'cycle-unique', 'vibrato', 'microtonal', 'mother-32'];

      // Pitch direct 1V/Oct
      if (has('utune-1') && has('mother-32-1')) {
        connections.push({
          id: 'dv-p1',
          from: { instanceId: 'utune-1', jackId: 'cv-out-1' },
          to: { instanceId: 'mother-32-1', jackId: 'vco-1v-oct' },
          note: 'Pitch 1V/Oct directo para Voz 1.',
        });
      }
      if (has('utune-1') && has('mother-32-2')) {
        connections.push({
          id: 'dv-p2',
          from: { instanceId: 'utune-1', jackId: 'cv-out-2' },
          to: { instanceId: 'mother-32-2', jackId: 'vco-1v-oct' },
          note: 'Pitch 1V/Oct directo para Voz 2.',
        });
      }

      // Gates -> Mother-32 passive mults -> A-141-4 (or direct EG fallback) + A-166 OR
      if (has('utune-1') && has('mother-32-1')) {
        connections.push({
          id: 'dv-g1-m',
          from: { instanceId: 'utune-1', jackId: 'gate-out-1' },
          to: { instanceId: 'mother-32-1', jackId: 'mult-in' },
        });
        if (has('a-141-4-1')) {
          connections.push(
            {
              id: 'dv-g1-env',
              from: { instanceId: 'mother-32-1', jackId: 'mult-1' },
              to: { instanceId: 'a-141-4-1', jackId: 'gate-1' },
            },
            {
              id: 'dv-env1-vca',
              from: { instanceId: 'a-141-4-1', jackId: 'out-1' },
              to: { instanceId: 'mother-32-1', jackId: 'vca-cv' },
            },
          );
        } else {
          connections.push({
            id: 'dv-g1-direct',
            from: { instanceId: 'mother-32-1', jackId: 'mult-1' },
            to: { instanceId: 'mother-32-1', jackId: 'gate-in' },
            note: 'Usa envolvente interna porque A-141-4 está desactivado.',
          });
        }
        if (has('a-166-1')) {
          connections.push({
            id: 'dv-g1-logic',
            from: { instanceId: 'mother-32-1', jackId: 'mult-2' },
            to: { instanceId: 'a-166-1', jackId: 'u1-in1' },
          });
        }
      }

      if (has('utune-1') && has('mother-32-2')) {
        connections.push({
          id: 'dv-g2-m',
          from: { instanceId: 'utune-1', jackId: 'gate-out-2' },
          to: { instanceId: 'mother-32-2', jackId: 'mult-in' },
        });
        if (has('a-141-4-1')) {
          connections.push(
            {
              id: 'dv-g2-env',
              from: { instanceId: 'mother-32-2', jackId: 'mult-1' },
              to: { instanceId: 'a-141-4-1', jackId: 'gate-2' },
            },
            {
              id: 'dv-env2-vca',
              from: { instanceId: 'a-141-4-1', jackId: 'out-2' },
              to: { instanceId: 'mother-32-2', jackId: 'vca-cv' },
            },
          );
        } else {
          connections.push({
            id: 'dv-g2-direct',
            from: { instanceId: 'mother-32-2', jackId: 'mult-1' },
            to: { instanceId: 'mother-32-2', jackId: 'gate-in' },
          });
        }
        if (has('a-166-1')) {
          connections.push({
            id: 'dv-g2-logic',
            from: { instanceId: 'mother-32-2', jackId: 'mult-2' },
            to: { instanceId: 'a-166-1', jackId: 'u1-in2' },
          });
        }
      }

      if (has('a-166-1') && has('a-147-2-1')) {
        connections.push({
          id: 'dv-or-dly',
          from: { instanceId: 'a-166-1', jackId: 'u1-or' },
          to: { instanceId: 'a-147-2-1', jackId: 'delay-reset' },
          note: 'Asegura pulso 0V/+12V sin importar si el µTune está en 5V o 12V.',
        });
      }

      // Unipolar positive LFO BEFORE A-147-2 VCA
      if (has('a-147-2-1') && has('a-183-2-1')) {
        connections.push(
          {
            id: 'dv-sine-off',
            from: { instanceId: 'a-147-2-1', jackId: 'sine-out' },
            to: { instanceId: 'a-183-2-1', jackId: 'in' },
          },
          {
            id: 'dv-off-vcain',
            from: { instanceId: 'a-183-2-1', jackId: 'out-1' },
            to: { instanceId: 'a-147-2-1', jackId: 'vca-in' },
            note: 'Unipolar positivo (0 a +4V) ANTES del VCA del retardo.',
          },
        );
        if (has('maths-1')) {
          connections.push({
            id: 'dv-off-mon',
            from: { instanceId: 'a-183-2-1', jackId: 'out-2' },
            to: { instanceId: 'maths-1', jackId: 'ch2-in' },
            note: 'Monitor visual de 0V usando los LEDs del bus SUM de Maths.',
          });
        }
      }

      // Master depth -> Buffered Mult -> VCO MOD
      const depthSource =
        has('a-147-2-1') && has('mother-32-3')
          ? (() => {
              connections.push({
                id: 'dv-vca-m32c',
                from: { instanceId: 'a-147-2-1', jackId: 'vca-out' },
                to: { instanceId: 'mother-32-3', jackId: 'mix-2' },
              });
              return { instanceId: 'mother-32-3', jackId: 'vc-mix-out' };
            })()
          : { instanceId: 'a-147-2-1', jackId: 'vca-out' };

      if (has('a-180-3-1')) {
        connections.push({
          id: 'dv-depth-buf',
          from: depthSource,
          to: { instanceId: 'a-180-3-1', jackId: 'in-1' },
        });
        if (has('mother-32-1')) {
          connections.push({
            id: 'dv-buf-m1',
            from: { instanceId: 'a-180-3-1', jackId: 'out-1a' },
            to: { instanceId: 'mother-32-1', jackId: 'vco-mod' },
          });
        }
        if (has('mother-32-2')) {
          connections.push({
            id: 'dv-buf-m2',
            from: { instanceId: 'a-180-3-1', jackId: 'out-1b' },
            to: { instanceId: 'mother-32-2', jackId: 'vco-mod' },
          });
        }
      }

      if (has('xoh-1')) {
        if (has('mother-32-1')) {
          connections.push({
            id: 'dv-aud1',
            from: { instanceId: 'mother-32-1', jackId: 'vca-out' },
            to: { instanceId: 'xoh-1', jackId: 'cha-l' },
          });
        }
        if (has('mother-32-2')) {
          connections.push({
            id: 'dv-aud2',
            from: { instanceId: 'mother-32-2', jackId: 'vca-out' },
            to: { instanceId: 'xoh-1', jackId: 'chb-l' },
          });
        }
      }

      controlStates.push(
        { instanceId: 'utune-1', controlId: 'assign-mode', value: 'Cycle Unique' },
        { instanceId: 'utune-1', controlId: 'note-routing', value: 'DIN -> CV' },
        { instanceId: 'mother-32-1', controlId: 'vca-mode', value: 'EG' },
        { instanceId: 'mother-32-1', controlId: 'vco-mod-source', value: 'EG/VCO MOD' },
        { instanceId: 'mother-32-1', controlId: 'vco-mod-dest', value: 'FREQ' },
        { instanceId: 'mother-32-1', controlId: 'vco-mod-amount', value: 'Full CW' },
        { instanceId: 'mother-32-2', controlId: 'vca-mode', value: 'EG' },
        { instanceId: 'mother-32-2', controlId: 'vco-mod-source', value: 'EG/VCO MOD' },
        { instanceId: 'mother-32-2', controlId: 'vco-mod-dest', value: 'FREQ' },
        { instanceId: 'mother-32-2', controlId: 'vco-mod-amount', value: 'Full CW' },
        { instanceId: 'mother-32-3', controlId: 'vc-mix-knob', value: '10:00 (Intensidad Maestra)' },
        { instanceId: 'a-183-2-1', controlId: 'mode', value: 'Att.' },
        { instanceId: 'a-183-2-1', controlId: 'level', value: '12:00 (50% -> ±2V)' },
        { instanceId: 'a-183-2-1', controlId: 'offset', value: '+2V (sin LED rojo en Maths)' },
        { instanceId: 'a-147-2-1', controlId: 'vca-mode', value: 'VCA' },
        { instanceId: 'a-147-2-1', controlId: 'delay-knob', value: 'Full CW (a tiempo) o CCW (retrasado)' },
      );

      personalNotes =
        'Filtros sin modular por ahora. Para vibrato 0 ms sin mover la perilla Delay, conecta Maths CH. 3 Variable Out (+5V en CW) hacia A-147-2 VCA CV.';
    } else if (request.presetId === 'nuss-poly-animation') {
      title = 'Polifonía N.U.S.S. de 8 Voces con MultiMod y QPAS';
      goal = goal || 'Sistema N.U.S.S. completo sincronizado por Channel Index y modulación espacial en QPAS.';
      tags = ['nuss', 'polifonia', 'wavetable', 'qxg', 'qpas'];

      if (has('multiwave-1') && has('polimaths-1')) {
        connections.push({
          id: 'np-ci',
          from: { instanceId: 'multiwave-1', jackId: 'ch-index-out' },
          to: { instanceId: 'polimaths-1', jackId: 'span-cv' },
          note: 'Sincroniza el canal activo de PoliMATHS con cada voz activada de MultiWAVE.',
        });
      }
      if (has('maths-1') && has('multiwave-1')) {
        connections.push({
          id: 'np-clk',
          from: { instanceId: 'maths-1', jackId: 'ch1-eor' },
          to: { instanceId: 'multiwave-1', jackId: 'activate-in' },
          note: 'Reloj generativo desde Maths CH. 1 en Cycle.',
        });
      }
      if (has('qxg-1') && has('qxg-2')) {
        connections.push(
          { id: 'np-qxg-l', from: { instanceId: 'qxg-1', jackId: 'mix-l' }, to: { instanceId: 'qxg-2', jackId: 'aux-l' } },
          { id: 'np-qxg-r', from: { instanceId: 'qxg-1', jackId: 'mix-r' }, to: { instanceId: 'qxg-2', jackId: 'aux-r' } },
        );
      }
      const qxgOutInstance = has('qxg-2') ? 'qxg-2' : 'qxg-1';
      if (has(qxgOutInstance) && has('qpas-1')) {
        connections.push(
          { id: 'np-qpas-l', from: { instanceId: qxgOutInstance, jackId: 'mix-l' }, to: { instanceId: 'qpas-1', jackId: 'in-l' } },
          { id: 'np-qpas-r', from: { instanceId: qxgOutInstance, jackId: 'mix-r' }, to: { instanceId: 'qpas-1', jackId: 'in-r' } },
        );
      }
      if (has('multimod-1') && has('qpas-1')) {
        connections.push(
          { id: 'np-mm-f', from: { instanceId: 'multimod-1', jackId: 'out-1' }, to: { instanceId: 'qpas-1', jackId: 'freq1-cv' } },
          { id: 'np-mm-rl', from: { instanceId: 'multimod-1', jackId: 'out-2' }, to: { instanceId: 'qpas-1', jackId: 'rad-l-cv' } },
          { id: 'np-mm-rr', from: { instanceId: 'multimod-1', jackId: 'out-8' }, to: { instanceId: 'qpas-1', jackId: 'rad-r-cv' } },
        );
      }
      if (has('qpas-1') && has('xoh-1')) {
        connections.push(
          { id: 'np-xoh-l', from: { instanceId: 'qpas-1', jackId: 'sp-l' }, to: { instanceId: 'xoh-1', jackId: 'cha-l' } },
          { id: 'np-xoh-r', from: { instanceId: 'qpas-1', jackId: 'sp-r' }, to: { instanceId: 'xoh-1', jackId: 'cha-r' } },
        );
      }
      controlStates.push(
        { instanceId: 'polimaths-1', controlId: 'mode-btn', value: 'Channel Index (White)' },
        { instanceId: 'polimaths-1', controlId: 'span', value: '12:00' },
        { instanceId: 'maths-1', controlId: 'ch1-cycle-btn', value: 'ON' },
      );
      personalNotes = 'Asume conexión trasera N.U.S.S. entre MultiWAVE, PoliMATHS y los dos QXG (si no la usas, parchea los canales 1-4 frontalmente).';
    } else if (request.presetId === 'generative-ambient-qpas') {
      title = 'Drone Ambiental Estéreo en QPAS + MultiMod';
      goal = goal || 'Paisaje sonoro evolutivo con dos Mother-32 en drone filtrados en estéreo por QPAS.';
      tags = ['ambient', 'drone', 'qpas', 'multimod', 'estereo'];

      if (has('mother-32-1') && has('qpas-1')) {
        connections.push({
          id: 'ga-m1-l',
          from: { instanceId: 'mother-32-1', jackId: 'vco-saw' },
          to: { instanceId: 'qpas-1', jackId: 'in-l' },
        });
      }
      if (has('mother-32-2') && has('qpas-1')) {
        connections.push({
          id: 'ga-m2-r',
          from: { instanceId: 'mother-32-2', jackId: 'vco-pulse' },
          to: { instanceId: 'qpas-1', jackId: 'in-r' },
        });
      }
      if (has('maths-1') && has('multimod-1')) {
        connections.push({
          id: 'ga-maths-mm',
          from: { instanceId: 'maths-1', jackId: 'ch1-var' },
          to: { instanceId: 'multimod-1', jackId: 'signal-in' },
        });
      }
      if (has('multimod-1') && has('qpas-1')) {
        connections.push(
          { id: 'ga-mm-f', from: { instanceId: 'multimod-1', jackId: 'out-1' }, to: { instanceId: 'qpas-1', jackId: 'freq1-cv' } },
          { id: 'ga-mm-rl', from: { instanceId: 'multimod-1', jackId: 'out-3' }, to: { instanceId: 'qpas-1', jackId: 'rad-l-cv' } },
          { id: 'ga-mm-rr', from: { instanceId: 'multimod-1', jackId: 'out-6' }, to: { instanceId: 'qpas-1', jackId: 'rad-r-cv' } },
        );
      }
      if (has('qpas-1') && has('xoh-1')) {
        connections.push(
          { id: 'ga-out-l', from: { instanceId: 'qpas-1', jackId: 'lp-l' }, to: { instanceId: 'xoh-1', jackId: 'cha-l' } },
          { id: 'ga-out-r', from: { instanceId: 'qpas-1', jackId: 'lp-r' }, to: { instanceId: 'xoh-1', jackId: 'cha-r' } },
        );
      }
      controlStates.push(
        { instanceId: 'maths-1', controlId: 'ch1-cycle-btn', value: 'ON' },
        { instanceId: 'multimod-1', controlId: 'spread', value: '2:00' },
        { instanceId: 'multimod-1', controlId: 'phase', value: '1:00' },
      );
      personalNotes = 'Prueba conectar EOR de Maths en los jacks !!¡¡ de QPAS para pinguear los picos resonantes.';
    } else {
      // expressive-touch
      title = 'Control Táctil Expresivo con PrssPnt';
      goal = goal || 'Usar Make Noise PrssPnt para articular notas, abrir el filtro y dosificar vibrato con un dedo.';
      tags = ['prsspnt', 'expresivo', 'tactil', 'performance'];

      if (has('prsspnt-1') && has('mother-32-1')) {
        connections.push(
          {
            id: 'et-gate',
            from: { instanceId: 'prsspnt-1', jackId: 'touch-gate-out' },
            to: { instanceId: 'mother-32-1', jackId: 'gate-in' },
          },
          {
            id: 'et-press-vcf',
            from: { instanceId: 'prsspnt-1', jackId: 'pressure-out' },
            to: { instanceId: 'mother-32-1', jackId: 'vcf-cutoff' },
          },
        );
        if (has('a-147-2-1')) {
          connections.push(
            {
              id: 'et-smooth-vca',
              from: { instanceId: 'prsspnt-1', jackId: 'smooth-touch-out' },
              to: { instanceId: 'a-147-2-1', jackId: 'vca-cv' },
              note: 'A mayor presión y Slew, entra más vibrato suavemente.',
            },
            {
              id: 'et-vib',
              from: { instanceId: 'a-147-2-1', jackId: 'vca-out' },
              to: { instanceId: 'mother-32-1', jackId: 'vco-mod' },
            },
          );
        }
        if (has('xoh-1')) {
          connections.push({
            id: 'et-aud',
            from: { instanceId: 'mother-32-1', jackId: 'vca-out' },
            to: { instanceId: 'xoh-1', jackId: 'cha-l' },
          });
        }
      }
      controlStates.push(
        { instanceId: 'mother-32-1', controlId: 'vca-mode', value: 'EG' },
        { instanceId: 'mother-32-1', controlId: 'vco-mod-source', value: 'EG/VCO MOD' },
        { instanceId: 'mother-32-1', controlId: 'vco-mod-dest', value: 'FREQ' },
        { instanceId: 'mother-32-1', controlId: 'vco-mod-amount', value: '10:00' },
        { instanceId: 'prsspnt-1', controlId: 'slew', value: '1:00' },
      );
      personalNotes = 'Usa Toggled Gate Out para encender o apagar otra voz o efecto alternando con toques rápidos.';
    }

    for (let index = connections.length - 1; index >= 0; index--) {
      const connection = connections[index];
      const source = slotInstances.get(connection.from.instanceId);
      const target = slotInstances.get(connection.to.instanceId);
      if (!source || !target) {
        connections.splice(index, 1);
        continue;
      }
      connection.from.instanceId = source;
      connection.to.instanceId = target;
    }
    for (let index = controlStates.length - 1; index >= 0; index--) {
      const instanceId = slotInstances.get(controlStates[index].instanceId);
      if (instanceId) controlStates[index].instanceId = instanceId;
      else controlStates.splice(index, 1);
    }

    const doc: PatchDocument = {
      schemaVersion: 1,
      id: `design-${request.presetId}-${Date.now()}`,
      title,
      createdAt: now,
      updatedAt: now,
      tags,
      goal,
      personalNotes,
      activeInstanceIds: request.activeInstanceIds,
      connections,
      controlStates,
    };

    return analyzePatch(doc, request.rack, request.modules);
  }
}
