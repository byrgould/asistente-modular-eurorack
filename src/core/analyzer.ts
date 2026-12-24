import type {
  AdvisoryMessage,
  BrokenNormalizationNotice,
  JackSpec,
  ModuleSpec,
  OrderedConnection,
  PatchConnection,
  PatchDocument,
  PatchExplanation,
  RackConfig,
  RackInstance,
  SignalType,
  VerificationResult,
} from './types';

interface ResolvedEndpoint {
  instance?: RackInstance;
  module?: ModuleSpec;
  jack?: JackSpec;
  alias: string;
  jackLabel: string;
}

const STAGE_PRIORITY: Record<OrderedConnection['stage'], number> = {
  'midi-clock': 0,
  'pitch-gate': 1,
  modulation: 2,
  audio: 3,
  utility: 4,
};

const SIGNAL_TO_STAGE: Record<SignalType, OrderedConnection['stage']> = {
  midi: 'midi-clock',
  clock: 'midi-clock',
  'cv-pitch': 'pitch-gate',
  gate: 'pitch-gate',
  trigger: 'pitch-gate',
  'cv-mod': 'modulation',
  audio: 'audio',
  utility: 'utility',
};

const LFO_POLARITY_TIPS: Record<
  string,
  {
    code: string;
    jackMatch: (jackId: string) => boolean;
    requireCvMod?: boolean;
    title: string;
    detail: string;
  }
> = {
  'make-noise-multimod': {
    code: 'LFO_POLARITY_CHECK_MULTIMOD',
    jackMatch: (id) => id.startsWith('out-'),
    title: 'verifica polaridad y rango del LFO interno',
    detail:
      'Según el manual de Make Noise MultiMod (Appendix C, firmware ≥ 0.7.1), cuando Signal IN está vacío puedes alternar el rango/polaridad del LFO interno manteniendo RESET + pulsando SHAPE: Verde (0–10V unipolar), Púrpura (±5V bipolar) o Azul (0–5V unipolar). Si conectas señal externa en Signal IN, las salidas heredan la polaridad y el offset de esa fuente.',
  },
  'doepfer-a-147-2': {
    code: 'LFO_POLARITY_CHECK_A147_2',
    jackMatch: (id) => ['tri-out', 'sine-out', 'saw-out', 'rect-out', 'vca-out'].includes(id),
    title: 'verifica si la salida LFO es bipolar o unipolar positiva',
    detail:
      'En el Doepfer A-147-2, Triangle, Sine y Rectangle son bipolares (~-4V a +4V), excepto Sawtooth que es unipolar positiva (~0V a +8V). Si sales por VCA Out, confirma si lo que entra a VCA In fue desplazado a unipolar o sigue bipolar.',
  },
  'make-noise-maths': {
    code: 'LFO_POLARITY_CHECK_MATHS',
    jackMatch: (id) =>
      /^ch[1-4]-(var|unity)$/.test(id) || ['sum-out', 'inv-sum-out', 'or-out'].includes(id),
    requireCvMod: true,
    title: 'verifica polaridad, offset y si usas Unity o Variable Output',
    detail:
      'En Make Noise Maths, las salidas CH. 1 / CH. 4 Unity Signal Outputs entregan 0–8V unipolar positivo en Cycle (sin pasar por el atenuvertidor ni desconectar el bus SUM/OR), mientras que las CH. 1–4 Variable Outputs (±10V) dependen del atenuvertidor (pueden atenuar o invertir a negativo), de los offsets en CH. 2 (±10V) y CH. 3 (±5V) y de SUM / INV SUM. Revisa los LEDs (+ verde / - rojo) y la polaridad que necesita tu destino.',
  },
};

function resolveEndpoint(
  instanceId: string,
  jackId: string,
  rackMap: Map<string, RackInstance>,
  modules: Map<string, ModuleSpec>,
): ResolvedEndpoint {
  const instance = rackMap.get(instanceId);
  const module = instance ? modules.get(instance.moduleId) : undefined;
  const jack = module?.jacks.find((j) => j.id === jackId);
  return {
    instance,
    module,
    jack,
    alias: instance?.alias ?? instanceId,
    jackLabel: jack?.label ?? jackId,
  };
}

function inferSignalType(
  conn: PatchConnection,
  from: ResolvedEndpoint,
  to: ResolvedEndpoint,
): SignalType {
  if (conn.signalTypeOverride) return conn.signalTypeOverride;

  const fromTypes = from.jack?.signalTypes ?? [];
  const toTypes = to.jack?.signalTypes ?? [];
  const intersection = fromTypes.filter((t) => toTypes.includes(t));

  if (intersection.length > 0) return intersection[0];
  if (fromTypes.length > 0 && from.jack?.polarity !== 'passive') return fromTypes[0];
  if (toTypes.length > 0) return toTypes[0];
  return 'utility';
}

function describeConnection(
  from: ResolvedEndpoint,
  to: ResolvedEndpoint,
  signalType: SignalType,
  note?: string,
): string {
  const signalNames: Record<SignalType, string> = {
    audio: 'audio',
    'cv-pitch': 'CV de afinación (1V/Oct)',
    'cv-mod': 'CV de modulación',
    gate: 'señal Gate',
    trigger: 'pulso Trigger',
    clock: 'reloj (Clock)',
    midi: 'datos MIDI',
    utility: 'señal de utilidad',
  };
  const base = `${from.alias} (${from.jackLabel}) envía ${signalNames[signalType]} hacia ${to.alias} (${to.jackLabel}).`;
  return note ? `${base} Nota: ${note}` : base;
}

/**
 * Analyzes an unordered patch document against the rack and module library.
 * Orders connections into a logical signal flow, emits non-blocking advisories,
 * detects broken internal normalizations, and generates a didactic Spanish explanation.
 */
export function analyzePatch(
  patch: PatchDocument,
  rack: RackConfig,
  modules: Map<string, ModuleSpec>,
): PatchDocument & { verification: VerificationResult; explanation: PatchExplanation } {
  const rackMap = new Map(rack.instances.map((i) => [i.instanceId, i]));
  const advisories: AdvisoryMessage[] = [];
  const passiveMultipleSources = new Map<string, number>();

  const enriched = patch.connections.map((record, idx) => {
    const first = resolveEndpoint(record.from.instanceId, record.from.jackId, rackMap, modules);
    const second = resolveEndpoint(record.to.instanceId, record.to.jackId, rackMap, modules);
    const reversed =
      (first.jack?.direction === 'input' &&
        (second.jack?.direction === 'output' || second.jack?.direction === 'bidirectional')) ||
      (first.jack?.direction === 'bidirectional' && second.jack?.direction === 'output');
    const from = reversed ? second : first;
    const to = reversed ? first : second;
    const conn = reversed ? { ...record, from: record.to, to: record.from } : record;
    const inferredSignalType = inferSignalType(conn, from, to);
    const stage = SIGNAL_TO_STAGE[inferredSignalType];

    // Check missing definitions
    if (!from.instance || !from.jack || !to.instance || !to.jack) {
      advisories.push({
        id: `adv-missing-${conn.id}`,
        severity: 'caution',
        code: 'UNKNOWN_ENDPOINT',
        title: 'Conexión con módulo o jack no encontrado',
        detail: `Revisa la conexión ${from.alias} (${from.jackLabel}) → ${to.alias} (${to.jackLabel}); alguno de los identificadores no coincide con el inventario actual.`,
        connectionId: conn.id,
      });
    } else {
      // Output to output
      if (from.jack.direction === 'output' && to.jack.direction === 'output') {
        advisories.push({
          id: `adv-o2o-${conn.id}`,
          severity: 'caution',
          code: 'OUTPUT_TO_OUTPUT',
          title: 'Dos salidas conectadas entre sí',
          detail: `${from.alias} (${from.jackLabel}) y ${to.alias} (${to.jackLabel}) son ambas salidas. En Eurorack conviene evitar conectar salidas activas entre sí salvo que uses un mezclador o atenuador pasivo intermedio.`,
          connectionId: conn.id,
        });
      }

      // Input to input
      if (from.jack.direction === 'input' && to.jack.direction === 'input') {
        advisories.push({
          id: `adv-i2i-${conn.id}`,
          severity: 'caution',
          code: 'INPUT_TO_INPUT',
          title: 'Dos entradas conectadas sin fuente de señal',
          detail: `${from.alias} (${from.jackLabel}) y ${to.alias} (${to.jackLabel}) son ambas entradas; ninguna está generando señal.`,
          connectionId: conn.id,
        });
      }

      // Self loop info
      if (conn.from.instanceId === conn.to.instanceId && conn.from.jackId === conn.to.jackId) {
        advisories.push({
          id: `adv-self-${conn.id}`,
          severity: 'info',
          code: 'SELF_LOOP',
          title: 'Mismo jack conectado a sí mismo',
          detail: `Verifica si realmente querías registrar el mismo jack en origen y destino (${from.alias} · ${from.jackLabel}).`,
          connectionId: conn.id,
        });
      }

      // Multiple multi-source check (passive groups and buffered splitter inputs)
      const isPassiveMultTarget =
        to.jack.polarity === 'passive' &&
        (to.jack.direction === 'bidirectional' || to.jack.direction === 'input');
      const isBufferedMultInput =
        (to.module?.id === 'doepfer-a-180-3' && (to.jack.id === 'in-1' || to.jack.id === 'in-2')) ||
        (to.module?.id === 'moog-mother-32' && to.jack.id === 'mult-in');

      if ((isPassiveMultTarget || isBufferedMultInput) && from.jack.direction === 'output') {
        const groupKey = `${to.instance.instanceId}:${isPassiveMultTarget ? (to.jack.group ?? to.jack.id) : to.jack.id}`;
        const prev = passiveMultipleSources.get(groupKey) ?? 0;
        passiveMultipleSources.set(groupKey, prev + 1);
        if (prev >= 1) {
          advisories.push({
            id: `adv-pmult-${conn.id}`,
            severity: 'caution',
            code: 'PASSIVE_MULT_MULTI_SOURCE',
            title: isPassiveMultTarget
              ? 'Múltiples salidas en un mismo múltiple pasivo'
              : 'Múltiples salidas en entrada de múltiple buferizado',
            detail: isPassiveMultTarget
              ? `${to.alias} (${to.jack.group ?? to.jackLabel}) está recibiendo más de una salida a la vez. Un múltiple pasivo no mezcla de forma segura: usa un sumador o mezclador (como A-185-2, A-135-2 o Maths).`
              : `${to.alias} (${to.jackLabel}) está recibiendo más de una salida a la vez. Un múltiple buferizado solo divide una señal de entrada hacia sus salidas; para mezclar usa un sumador o mezclador (como A-185-2, A-135-2 o Maths).`,
            connectionId: conn.id,
          });
        }
      }

      // Passive vs buffered multiple signal suitability check
      const isGenericBufferedSplitterOutput =
        (from.module?.id === 'doepfer-a-180-3' && from.jack.direction === 'output') ||
        (from.module?.id === 'moog-mother-32' &&
          (from.jack.id === 'mult-1' || from.jack.id === 'mult-2'));
      const isCriticalForPassiveMult =
        conn.signalTypeOverride === 'cv-pitch' ||
        (!isGenericBufferedSplitterOutput && inferredSignalType === 'cv-pitch') ||
        from.jack.group === 'VCO' ||
        from.jack.group === 'Oscillator' ||
        from.jack.id.startsWith('vco-') ||
        from.jack.id.startsWith('osc-') ||
        (from.module?.id === 'make-noise-multiwave' && from.jack.signalTypes.includes('audio'));
      if (isPassiveMultTarget && from.jack.direction === 'output' && isCriticalForPassiveMult) {
        advisories.push({
          id: `adv-pmult-sig-${conn.id}`,
          severity: 'caution',
          code: 'PASSIVE_MULT_CRITICAL_SIGNAL',
          title: 'Señal de VCO o Pitch 1V/Oct en un múltiple pasivo',
          detail: `${from.alias} (${from.jackLabel}) entra al múltiple pasivo ${to.alias} (${to.jackLabel}). Los múltiples pasivos (como el A-180-2) son ideales para Gates, Triggers o Clocks, pero provocan caída de voltaje e interacción por impedancia en salidas de VCO o CV 1V/Oct. Usa un múltiple buferizado de tu rack: Doepfer A-180-3 o el bloque [MULT, MULT 1, MULT 2] de los Moog Mother-32.`,
          connectionId: conn.id,
        });
      }

      // Bipolar LFO into unipolar-positive input tip
      if (
        from.jack.polarity === 'bipolar' &&
        to.jack.polarity === 'unipolar-positive' &&
        inferredSignalType === 'cv-mod'
      ) {
        advisories.push({
          id: `adv-pol-${conn.id}`,
          severity: 'tip',
          code: 'BIPOLAR_TO_UNIPOLAR_HINT',
          title: 'Señal bipolar entrando a un destino unipolar positivo',
          detail: `${from.alias} (${from.jackLabel}) oscila en negativo y positivo, mientras ${to.alias} (${to.jackLabel}) espera voltajes positivos. La mitad negativa podría ignorarse o recortarse en 0V (a menos que sea intencional como rectificación).`,
          connectionId: conn.id,
        });
      }

      // Specific hardware learning tips
      if (
        from.module?.id === 'tubbutec-utune' &&
        from.jack.id.startsWith('gate-out') &&
        to.module?.id === 'doepfer-a-147-2' &&
        to.jack.id === 'delay-reset'
      ) {
        advisories.push({
          id: `adv-dlyrst-${conn.id}`,
          severity: 'tip',
          code: 'A147_2_DELAY_RESET_LEVEL',
          title: 'Verifica el nivel de Gate hacia Delay Reset del A-147-2',
          detail: `Delay Reset del A-147-2 exige al menos ~6 Vpp. Si tu µTune tiene el jumper interno en 5V, pasa primero el Gate por el Doepfer A-166 Logic para elevarlo a +12V.`,
          connectionId: conn.id,
        });
      }
    }

    return {
      conn,
      from,
      to,
      inferredSignalType,
      stage,
      originalIndex: idx,
    };
  });

  // Sort logically by stage priority, then preserve stable relative order
  enriched.sort((a, b) => {
    const diff = STAGE_PRIORITY[a.stage] - STAGE_PRIORITY[b.stage];
    return diff !== 0 ? diff : a.originalIndex - b.originalIndex;
  });

  const orderedConnections: OrderedConnection[] = enriched.map((item, i) => ({
    ...item.conn,
    stage: item.stage,
    inferredSignalType: item.inferredSignalType,
    stepNumber: i + 1,
    explanation: describeConnection(item.from, item.to, item.inferredSignalType, item.conn.note),
  }));

  // Detect broken normalizations
  const patchedJacksByInstance = new Map<string, Set<string>>();
  for (const c of patch.connections) {
    if (!patchedJacksByInstance.has(c.from.instanceId)) {
      patchedJacksByInstance.set(c.from.instanceId, new Set());
    }
    if (!patchedJacksByInstance.has(c.to.instanceId)) {
      patchedJacksByInstance.set(c.to.instanceId, new Set());
    }
    patchedJacksByInstance.get(c.from.instanceId)!.add(c.from.jackId);
    patchedJacksByInstance.get(c.to.instanceId)!.add(c.to.jackId);
  }

  const brokenNormalizations: BrokenNormalizationNotice[] = [];
  for (const [instanceId, jackSet] of patchedJacksByInstance.entries()) {
    const inst = rackMap.get(instanceId);
    const mod = inst ? modules.get(inst.moduleId) : undefined;
    if (!inst || !mod) continue;

    for (const norm of mod.normalizations) {
      if (jackSet.has(norm.brokenBy)) {
        brokenNormalizations.push({
          instanceId,
          moduleAlias: inst.alias,
          sourceJack: norm.sourceJack,
          targetJack: norm.targetJack,
          brokenByJack: norm.brokenBy,
          note: norm.note,
        });
      }
    }
  }

  // Control state advisories (e.g. Mother-32 VCA MODE = ON + VCA CV patched)
  for (const cs of patch.controlStates) {
    const inst = rackMap.get(cs.instanceId);
    const mod = inst ? modules.get(inst.moduleId) : undefined;
    if (!inst || !mod) continue;

    if (
      mod.id === 'moog-mother-32' &&
      cs.controlId === 'vca-mode' &&
      cs.value.toUpperCase() === 'ON' &&
      patchedJacksByInstance.get(cs.instanceId)?.has('vca-cv')
    ) {
      advisories.push({
        id: `adv-m32-vca-${cs.instanceId}`,
        severity: 'tip',
        code: 'MOTHER32_VCA_ON_DRONE_TIP',
        title: `${inst.alias}: VCA MODE está en ON mientras usas VCA CV`,
        detail:
          'En Mother-32, VCA MODE = ON mantiene el VCA abierto continuamente. Si quieres que la voz quede en silencio cuando no hay nota, cambia VCA MODE a EG.',
        instanceId: cs.instanceId,
      });
    }
  }

  // Check if A-185-2 is used and remind about unused switch normalization
  for (const [instanceId, usedJacks] of patchedJacksByInstance) {
    if (rackMap.get(instanceId)?.moduleId !== 'doepfer-a-185-2') continue;
    const missingInputs = ['in-1', 'in-2', 'in-3', 'in-4'].filter((id) => !usedJacks.has(id));
    if (missingInputs.length > 0) {
      advisories.push({
        id: instanceId === 'a-185-2-1' ? 'adv-a185-2-norm' : `adv-a185-2-norm-${instanceId}`,
        severity: 'info',
        code: 'A185_2_UNUSED_NORM_TIP',
        title: 'Doepfer A-185-2: revisa los interruptores de entradas vacías',
        detail:
          'Cada entrada sin cable del A-185-2 suma o resta +1V si su interruptor no está en el centro (0). Déjalos en 0 salvo que quieras transponer por octavas.',
        instanceId,
      });
    }
  }

  // LFO / modulation polarity & offset verification reminders per source module
  const warnedLfoSources = new Set<string>();

  for (const oc of orderedConnections) {
    const srcInst = rackMap.get(oc.from.instanceId);
    const srcMod = srcInst ? modules.get(srcInst.moduleId) : undefined;
    const srcJack = srcMod?.jacks.find((j) => j.id === oc.from.jackId);
    if (!srcInst || !srcMod || !srcJack || srcJack.direction !== 'output') continue;

    const rule = LFO_POLARITY_TIPS[srcMod.id];
    if (
      rule &&
      rule.jackMatch(oc.from.jackId) &&
      (!rule.requireCvMod || oc.inferredSignalType === 'cv-mod')
    ) {
      if (warnedLfoSources.has(srcInst.instanceId)) continue;
      warnedLfoSources.add(srcInst.instanceId);
      advisories.push({
        id: `adv-lfo-pol-${srcInst.instanceId}`,
        severity: 'tip',
        code: rule.code,
        title: `${srcInst.alias}: ${rule.title}`,
        detail: rule.detail,
        instanceId: srcInst.instanceId,
      });
      continue;
    }

    if (
      oc.inferredSignalType === 'cv-mod' &&
      !warnedLfoSources.has(srcInst.instanceId) &&
      (oc.from.jackId.includes('lfo') ||
        oc.from.jackId === 'midi-b-cv' ||
        (srcMod.id === 'make-noise-0-coast' && oc.from.jackId === 'slope-out') ||
        (srcMod.id === 'make-noise-polimaths' && oc.from.jackId.startsWith('out-')))
    ) {
      warnedLfoSources.add(srcInst.instanceId);
      advisories.push({
        id: `adv-lfo-pol-${srcInst.instanceId}`,
        severity: 'tip',
        code: 'LFO_POLARITY_CHECK_GENERIC',
        title: `${srcInst.alias}: verifica si la modulación es bipolar o unipolar`,
        detail:
          'Comprueba si esta salida de LFO o modulación oscila en bipolar (±V, sube y baja alrededor de la nota/parámetro base) o unipolar (positivo/negativo) según el comportamiento que esperas en el destino.',
        instanceId: srcInst.instanceId,
      });
    }
  }

  const byStage: Record<OrderedConnection['stage'], number> = {
    'midi-clock': 0,
    'pitch-gate': 0,
    modulation: 0,
    audio: 0,
    utility: 0,
  };
  for (const oc of orderedConnections) {
    byStage[oc.stage] += 1;
  }

  const verification: VerificationResult = {
    orderedConnections,
    advisories,
    brokenNormalizations,
    summaryCounts: {
      totalConnections: orderedConnections.length,
      byStage,
      cautions: advisories.filter((a) => a.severity === 'caution').length,
      tips: advisories.filter((a) => a.severity === 'tip').length,
    },
  };

  const explanation = buildExplanation(patch, rackMap, modules, orderedConnections, brokenNormalizations);

  return {
    ...patch,
    verification,
    explanation,
  };
}

function buildExplanation(
  patch: PatchDocument,
  rackMap: Map<string, RackInstance>,
  modules: Map<string, ModuleSpec>,
  ordered: OrderedConnection[],
  brokenNormalizations: BrokenNormalizationNotice[],
): PatchExplanation {
  const uniqueInstances = new Set<string>();
  for (const c of ordered) {
    uniqueInstances.add(c.from.instanceId);
    uniqueInstances.add(c.to.instanceId);
  }

  const moduleNames = Array.from(uniqueInstances).map((id) => rackMap.get(id)?.alias ?? id);
  const overview =
    ordered.length === 0
      ? 'Aún no hay conexiones registradas en este patch.'
      : `Este patch conecta ${ordered.length} cables entre ${moduleNames.length} módulos (${moduleNames.join(', ')}).${patch.goal ? ` Objetivo: ${patch.goal}` : ''}`;

  const pitchAndGateFlow = ordered
    .filter((c) => c.stage === 'midi-clock' || c.stage === 'pitch-gate')
    .map((c) => `${c.stepNumber}. ${c.explanation}`);

  const modulationFlow = ordered
    .filter((c) => c.stage === 'modulation' || c.stage === 'utility')
    .map((c) => `${c.stepNumber}. ${c.explanation}`);

  const audioFlow = ordered
    .filter((c) => c.stage === 'audio')
    .map((c) => `${c.stepNumber}. ${c.explanation}`);

  const controlNotes = patch.controlStates.map((cs) => {
    const inst = rackMap.get(cs.instanceId);
    const mod = inst ? modules.get(inst.moduleId) : undefined;
    const ctrl = mod?.controls.find((k) => k.id === cs.controlId);
    const base = `${inst?.alias ?? cs.instanceId} → ${ctrl?.label ?? cs.controlId}: ${cs.value}`;
    return cs.note ? `${base} (${cs.note})` : base;
  });

  const learningHighlights = brokenNormalizations.map(
    (b) => `Normalización interna en ${b.moduleAlias}: ${b.note}`,
  );

  if (audioFlow.length === 0 && ordered.length > 0) {
    learningHighlights.push(
      'No hay cables de audio explícitos registrados aún (por ejemplo hacia XOH o QPAS); si escuchas directo desde la salida VCA de un Mother-32, puedes añadirla para documentar la cadena completa.',
    );
  }

  return {
    overview,
    audioFlow,
    pitchAndGateFlow,
    modulationFlow,
    controlNotes,
    learningHighlights,
  };
}
