import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import type { ModuleSpec, PatchDocument, RackConfig } from '../src/core/types';
import { analyzePatch } from '../src/core/analyzer';
import { OfflinePatchDesigner, type DesignPresetId } from '../src/core/designer';
import { adaptPatch, type AdaptationAction } from '../src/core/adapter';
import { exportPatchToMarkdown, exportPatchToMermaid } from '../src/core/exporter';

const ROOT = path.resolve(__dirname, '..');
const modulesMap = new Map<string, ModuleSpec>();
for (const file of fs.readdirSync(path.join(ROOT, 'data', 'modules'))) {
  if (!file.endsWith('.json')) continue;
  const spec = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'data', 'modules', file), 'utf-8'),
  ) as ModuleSpec;
  modulesMap.set(spec.id, spec);
}
const rack = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'data', 'rack.json'), 'utf-8'),
) as RackConfig;

type RackEntry = [instanceId: string, moduleId: string, order?: number];

const PRESET_IDS: DesignPresetId[] = [
  'duophonic-vibrato',
  'nuss-poly-animation',
  'generative-ambient-qpas',
  'expressive-touch',
];

function rackOf(entries: RackEntry[]): RackConfig {
  return {
    schemaVersion: 1,
    name: 'Rack de prueba',
    description: 'Rack con identificadores personalizados',
    instances: entries.map(([instanceId, moduleId, order], index) => ({
      instanceId,
      moduleId,
      alias: instanceId,
      active: true,
      order: order ?? index + 1,
    })),
  };
}

function design(
  presetId: DesignPresetId,
  testRack: RackConfig,
  activeInstanceIds: string[],
) {
  return new OfflinePatchDesigner().design({
    presetId,
    rack: testRack,
    modules: modulesMap,
    activeInstanceIds,
  });
}

function activeIds(config: RackConfig): string[] {
  return config.instances.filter((instance) => instance.active).map((instance) => instance.instanceId);
}

function renamedRackOf(config: RackConfig) {
  const active = config.instances.filter((instance) => instance.active);
  const renamedByCanonical = new Map(
    active.map((instance, index) => [instance.instanceId, `renamed-${index + 1}`]),
  );
  const canonicalByRenamed = new Map(
    [...renamedByCanonical].map(([canonical, renamed]) => [renamed, canonical]),
  );
  const testRack = rackOf(
    [...active]
      .reverse()
      .map(
        (instance): RackEntry => [
          renamedByCanonical.get(instance.instanceId)!,
          instance.moduleId,
          instance.order,
        ],
      ),
  );
  return { testRack, canonicalByRenamed };
}

function expectNoOrphanEndpoints(designed: ReturnType<typeof design>) {
  const active = new Set(designed.activeInstanceIds);
  for (const connection of designed.connections) {
    expect(active.has(connection.from.instanceId)).toBe(true);
    expect(active.has(connection.to.instanceId)).toBe(true);
  }
  for (const controlState of designed.controlStates) {
    expect(active.has(controlState.instanceId)).toBe(true);
  }
  expect(
    designed.verification.advisories.some((advisory) => advisory.code === 'UNKNOWN_ENDPOINT'),
  ).toBe(false);
}

const designBase = () =>
  new OfflinePatchDesigner().design({
    presetId: 'duophonic-vibrato',
    rack,
    modules: modulesMap,
    activeInstanceIds: rack.instances.filter((i) => i.active).map((i) => i.instanceId),
  });

const renameRackAndPatch = (
  base: PatchDocument,
  map: Record<string, string>,
): { rack: RackConfig; patch: PatchDocument } => {
  const renamedRack = structuredClone(rack);
  for (const inst of renamedRack.instances) {
    inst.instanceId = map[inst.instanceId] ?? inst.instanceId;
  }
  const rename = (id: string) => map[id] ?? id;
  const patch: PatchDocument = structuredClone(base);
  patch.activeInstanceIds = patch.activeInstanceIds.map(rename);
  patch.connections = patch.connections.map((c) => ({
    ...c,
    from: { ...c.from, instanceId: rename(c.from.instanceId) },
    to: { ...c.to, instanceId: rename(c.to.instanceId) },
  }));
  patch.controlStates = patch.controlStates.map((cs) => ({
    ...cs,
    instanceId: rename(cs.instanceId),
  }));
  return { rack: renamedRack, patch };
};

describe('Eurorack Core Engine (TDD)', () => {
  it('reports unused A-185-2 switches for each patched instance regardless of its ID', () => {
    const original = rack.instances.find((i) => i.moduleId === 'doepfer-a-185-2')!;
    const extra = { ...original, instanceId: 'second-adder' };
    const patch = new OfflinePatchDesigner().design({
      presetId: 'duophonic-vibrato', rack, modules: modulesMap, activeInstanceIds: ['utune-1'],
    });
    const connections = [original, extra].map(({ instanceId }, i) => ({
      id: `voice-${i}`, from: { instanceId: 'utune-1', jackId: `cv-out-${i + 1}` },
      to: { instanceId, jackId: 'in-2' },
    }));
    const result = analyzePatch({ ...patch, connections }, { ...rack, instances: [...rack.instances, extra] }, modulesMap);
    const tips = result.verification.advisories.filter((a) => a.code === 'A185_2_UNUSED_NORM_TIP');
    expect(tips.map((tip) => tip.instanceId)).toEqual([original.instanceId, extra.instanceId]);
    expect(new Set(tips.map((tip) => tip.id)).size).toBe(2);
  });

  it('orders unordered connections logically, detects broken normalizations, and never blocks experimental patches', () => {
    const unorderedPatch: PatchDocument = {
      schemaVersion: 1,
      id: 'test-unordered',
      title: 'Prueba desordenada',
      createdAt: '2026-12-14T17:00:00Z',
      updatedAt: '2026-12-14T17:00:00Z',
      tags: ['test'],
      goal: 'Probar ordenamiento y avisos orientativos',
      personalNotes: 'Entrada intencionalmente desordenada',
      activeInstanceIds: ['mother-32-1', 'utune-1', 'a-147-2-1', 'a-183-2-1', 'xoh-1'],
      connections: [
        // Audio first (should be ordered after pitch/gate and modulation)
        {
          id: 'c-audio',
          from: { instanceId: 'mother-32-1', jackId: 'vca-out' },
          to: { instanceId: 'xoh-1', jackId: 'cha-l' },
        },
        // Modulation second
        {
          id: 'c-mod',
          from: { instanceId: 'a-183-2-1', jackId: 'out-1' },
          to: { instanceId: 'a-147-2-1', jackId: 'vca-in' },
        },
        // Pitch last (should be ordered before modulation and audio)
        {
          id: 'c-pitch',
          from: { instanceId: 'utune-1', jackId: 'cv-out-1' },
          to: { instanceId: 'mother-32-1', jackId: 'vco-1v-oct' },
        },
        // Experimental output -> output (should produce caution, not throw)
        {
          id: 'c-out-out',
          from: { instanceId: 'a-147-2-1', jackId: 'sine-out' },
          to: { instanceId: 'a-147-2-1', jackId: 'tri-out' },
        },
      ],
      controlStates: [
        { instanceId: 'mother-32-1', controlId: 'vca-mode', value: 'EG' },
      ],
    };

    const analyzed = analyzePatch(unorderedPatch, rack, modulesMap);

    expect(analyzed.verification.orderedConnections.map((c) => c.id)).toEqual([
      'c-pitch',
      'c-mod',
      'c-out-out',
      'c-audio',
    ]);

    expect(
      analyzed.verification.advisories.some((a) => a.code === 'OUTPUT_TO_OUTPUT' && a.severity === 'caution'),
    ).toBe(true);

    expect(
      analyzed.verification.brokenNormalizations.some(
        (n) => n.instanceId === 'a-147-2-1' && n.brokenByJack === 'vca-in',
      ),
    ).toBe(true);

    expect(analyzed.explanation.overview.length).toBeGreaterThan(20);
    expect(analyzed.explanation.audioFlow.length).toBe(1);
    expect(analyzed.explanation.pitchAndGateFlow.length).toBe(1);
  });

  it('interprets an input-first cable like its output-first equivalent without rewriting the record', () => {
    const patch = new OfflinePatchDesigner().design({
      presetId: 'expressive-touch', rack, modules: modulesMap, activeInstanceIds: ['mother-32-1', 'xoh-1'],
    });
    const from = { instanceId: 'mother-32-1', jackId: 'vca-out' };
    const to = { instanceId: 'xoh-1', jackId: 'cha-l' };
    const cable = { id: 'voice', from, to, note: 'Left channel' };
    const reversed = { ...cable, from: to, to: from };
    const expected = analyzePatch({ ...patch, connections: [cable] }, rack, modulesMap);
    const actual = analyzePatch({ ...patch, connections: [reversed] }, rack, modulesMap);
    expect(actual.verification.orderedConnections).toEqual(expected.verification.orderedConnections);
    expect(actual.explanation).toEqual(expected.explanation);
    expect(actual.connections[0]).toMatchObject({ from: to, to: from });
  });

  it('keeps settings for active voices but omits the inactive third Mother-32', () => {
    const patch = new OfflinePatchDesigner().design({
      presetId: 'duophonic-vibrato', rack, modules: modulesMap,
      activeInstanceIds: ['mother-32-1', 'mother-32-2', 'utune-1'],
    });

    expect(patch.controlStates).toContainEqual({ instanceId: 'mother-32-1', controlId: 'vca-mode', value: 'EG' });
    expect(patch.controlStates.filter((c) => !patch.activeInstanceIds.includes(c.instanceId))).toEqual([]);
  });

  it('designs an offline patch from an objective and respects active modules', () => {
    const designer = new OfflinePatchDesigner();
    const designed = designer.design({
      presetId: 'duophonic-vibrato',
      rack,
      modules: modulesMap,
      activeInstanceIds: [
        'mother-32-1',
        'mother-32-2',
        'mother-32-3',
        'utune-1',
        'a-147-2-1',
        'a-183-2-1',
        'a-180-3-1',
        'a-141-4-1',
        'a-166-1',
        'maths-1',
        'xoh-1',
      ],
    });

    expect(designed.connections.length).toBeGreaterThanOrEqual(15);
    expect(designed.connections.some((c) => c.to.jackId === 'delay-reset')).toBe(true);
    expect(designed.explanation.pitchAndGateFlow.length).toBeGreaterThan(0);
  });

  it.each(PRESET_IDS)('matches the canonical %s baseline on a renamed rack', (presetId) => {
    const baseline = design(presetId, rack, activeIds(rack));
    const { testRack, canonicalByRenamed } = renamedRackOf(rack);
    const renamed = design(presetId, testRack, activeIds(testRack));

    expect(baseline.connections.length).toBeGreaterThan(0);
    expect(baseline.controlStates.length).toBeGreaterThan(0);
    expectNoOrphanEndpoints(baseline);
    expect(
      renamed.connections.map((connection) => ({
        ...connection,
        from: {
          ...connection.from,
          instanceId: canonicalByRenamed.get(connection.from.instanceId),
        },
        to: {
          ...connection.to,
          instanceId: canonicalByRenamed.get(connection.to.instanceId),
        },
      })),
    ).toEqual(baseline.connections);
    expect(
      renamed.controlStates.map((controlState) => ({
        ...controlState,
        instanceId: canonicalByRenamed.get(controlState.instanceId),
      })),
    ).toEqual(baseline.controlStates);
    expectNoOrphanEndpoints(renamed);
  });

  it('keeps a missing voice absent while resolving an active replacement', () => {
    const testRack = rackOf([
      ['utune-1', 'tubbutec-utune', 1],
      ['utune-active', 'tubbutec-utune', 2],
      ['mother-32-2', 'moog-mother-32', 3],
      ['buffer', 'doepfer-a-180-3', 4],
    ]);
    const patch = design('duophonic-vibrato', testRack, ['utune-active', 'mother-32-2', 'buffer']);

    expect(patch.connections.find((connection) => connection.id === 'dv-p1')).toBeUndefined();
    expect(patch.connections.find((connection) => connection.id === 'dv-p2')).toMatchObject({
      from: { instanceId: 'utune-active', jackId: 'cv-out-2' },
      to: { instanceId: 'mother-32-2', jackId: 'vco-1v-oct' },
    });
    expect(
      patch.connections.filter((connection) => connection.to.jackId === 'vco-1v-oct'),
    ).toHaveLength(1);
    expect(patch.controlStates).toContainEqual({
      instanceId: 'utune-active',
      controlId: 'assign-mode',
      value: 'Cycle Unique',
    });
    expectNoOrphanEndpoints(patch);
  });

  it('adapts an existing patch when replacing or removing an active module', () => {
    const designer = new OfflinePatchDesigner();
    const base = designer.design({
      presetId: 'duophonic-vibrato',
      rack,
      modules: modulesMap,
      activeInstanceIds: rack.instances.filter((i) => i.active).map((i) => i.instanceId),
    });

    const adapted = adaptPatch(base, {
      action: 'add-stereo-filter-qpas',
      rack,
      modules: modulesMap,
    });

    expect(
      adapted.patch.connections.some((c) => c.to.instanceId === 'qpas-1' || c.from.instanceId === 'qpas-1'),
    ).toBe(true);
    expect(adapted.notes.length).toBeGreaterThan(0);
  });

  it('warns for two sources on one passive multiple, not for a separate group', () => {
    const patch = new OfflinePatchDesigner().design({
      presetId: 'duophonic-vibrato', rack, modules: modulesMap, activeInstanceIds: [],
    });
    const cable = (id: string, instanceId: string, jackId: string) => ({
      id, from: { instanceId: `mother-32-${id}`, jackId: 'vca-out' }, to: { instanceId, jackId },
    });
    const warnings = (connections: PatchDocument['connections']) =>
      analyzePatch({ ...patch, connections }, rack, modulesMap).verification.advisories
        .filter((a) => a.code === 'PASSIVE_MULT_MULTI_SOURCE').map((a) => a.connectionId);

    expect(warnings([
      cable('1', 'a-180-2-1', 'grp1-1'), cable('2', 'a-180-2-1', 'grp2-1'),
      cable('3', 'a-180-2-1', 'grp1-2'),
    ])).toEqual(['3']);
    expect(warnings([
      cable('1', 'mother-32-3', 'mult-in'), cable('2', 'mother-32-3', 'mult-in'),
    ])).toEqual(['2']);
  });

  it('warns when sending a VCO or 1V/Oct signal into a passive multiple instead of a buffered multiple', () => {
    const patch = new OfflinePatchDesigner().design({
      presetId: 'duophonic-vibrato', rack, modules: modulesMap, activeInstanceIds: [],
    });
    const critical = (connections: PatchDocument['connections']) =>
      analyzePatch({ ...patch, connections }, rack, modulesMap).verification.advisories
        .filter((a) => a.code === 'PASSIVE_MULT_CRITICAL_SIGNAL')
        .map((a) => a.connectionId);

    expect(
      critical([
        { id: 'vco-passive', from: { instanceId: 'mother-32-1', jackId: 'vco-saw' }, to: { instanceId: 'a-180-2-1', jackId: 'grp1-1' } },
        { id: 'pitch-passive', from: { instanceId: 'utune-1', jackId: 'cv-out-1' }, to: { instanceId: 'a-180-2-1', jackId: 'grp2-1' } },
        { id: 'gate-passive', from: { instanceId: 'utune-1', jackId: 'gate-out-1' }, to: { instanceId: 'a-180-2-1', jackId: 'grp1-2' } },
        { id: 'vco-buf-a180', from: { instanceId: 'mother-32-1', jackId: 'vco-saw' }, to: { instanceId: 'a-180-3-1', jackId: 'in-1' } },
        { id: 'pitch-buf-m32', from: { instanceId: 'utune-1', jackId: 'cv-out-1' }, to: { instanceId: 'mother-32-3', jackId: 'mult-in' } },
      ]),
    ).toEqual(['vco-passive', 'pitch-passive']);
  });

  it('emits LFO polarity and offset verification advisories for MultiMod, A-147-2, and Maths', () => {
    const patch = new OfflinePatchDesigner().design({
      presetId: 'duophonic-vibrato', rack, modules: modulesMap, activeInstanceIds: [],
    });
    const analyzed = analyzePatch(
      {
        ...patch,
        connections: [
          { id: 'mm', from: { instanceId: 'multimod-1', jackId: 'out-1' }, to: { instanceId: 'qpas-1', jackId: 'rad-l-cv' } },
          { id: 'lfo', from: { instanceId: 'a-147-2-1', jackId: 'saw-out' }, to: { instanceId: 'mother-32-1', jackId: 'vcf-cutoff' } },
          { id: 'mth', from: { instanceId: 'maths-1', jackId: 'ch1-unity' }, to: { instanceId: 'mother-32-2', jackId: 'vcf-cutoff' } },
        ],
      },
      rack,
      modulesMap,
    );

    const codes = analyzed.verification.advisories.map((a) => a.code);
    expect(codes).toContain('LFO_POLARITY_CHECK_MULTIMOD');
    expect(codes).toContain('LFO_POLARITY_CHECK_A147_2');
    expect(codes).toContain('LFO_POLARITY_CHECK_MATHS');
  });

  it('completes a partial QPAS stereo pair without duplicating the existing cable', () => {
    const base = new OfflinePatchDesigner().design({
      presetId: 'duophonic-vibrato', rack, modules: modulesMap, activeInstanceIds: ['qpas-1', 'xoh-1'],
    });
    const left = {
      id: 'existing-left', from: { instanceId: 'qpas-1', jackId: 'lp-l' },
      to: { instanceId: 'xoh-1', jackId: 'cha-l' },
    };
    const request = { action: 'add-stereo-filter-qpas' as const, rack, modules: modulesMap };
    const { patch } = adaptPatch({ ...base, connections: [left] }, request);
    expect(patch.connections).toHaveLength(2);
    expect(patch.connections[0]).toEqual(left);
    expect(patch.connections[1]).toMatchObject({
      from: { instanceId: 'qpas-1', jackId: 'lp-r' }, to: { instanceId: 'xoh-1', jackId: 'cha-r' },
    });
    expect(adaptPatch(patch, request).patch.connections).toEqual(patch.connections);
  });

  it('preserves default-rack behavior for the three hardware adaptation actions', () => {
    const base = designBase();

    const qpas = adaptPatch(base, { action: 'add-stereo-filter-qpas', rack, modules: modulesMap });
    expect(qpas.patch.connections.find((c) => c.id === 'dv-aud1')?.to)
      .toEqual({ instanceId: 'qpas-1', jackId: 'in-l' });

    const eg = adaptPatch(base, { action: 'swap-a141-4-for-mother32-eg', rack, modules: modulesMap });
    expect(eg.patch.activeInstanceIds).not.toContain('a-141-4-1');
    expect(eg.patch.connections.find((c) => c.id === 'dv-g1-env')?.to)
      .toEqual({ instanceId: 'mother-32-1', jackId: 'gate-in' });

    const sum = adaptPatch(base, { action: 'swap-vco-mod-for-1voct-sum', rack, modules: modulesMap });
    expect(sum.patch.activeInstanceIds).toEqual(expect.arrayContaining(['a-185-2-1', 'maths-1']));
    expect(sum.patch.connections.filter((c) => c.id.startsWith('adapt-v'))).toHaveLength(6);
  });

  it('adapts all three actions to replaced instance ids resolved by module id', () => {
    const base = designBase();
    const qpas = renameRackAndPatch(base, {
      'qpas-1': 'qpas-main',
      'xoh-1': 'xoh-main',
      'mother-32-1': 'voice-a',
      'mother-32-2': 'voice-b',
      'multimod-1': 'multimod-main',
    });
    const qpasAdapted = adaptPatch(qpas.patch, { action: 'add-stereo-filter-qpas', rack: qpas.rack, modules: modulesMap });
    expect(qpasAdapted.patch.activeInstanceIds).toContain('qpas-main');
    expect(qpasAdapted.patch.activeInstanceIds).not.toContain('qpas-1');
    expect(
      qpasAdapted.patch.connections
        .filter((c) => c.to.instanceId === 'qpas-main' && c.from.jackId === 'vca-out')
        .map((c) => `${c.from.instanceId}:${c.to.jackId}`),
    ).toEqual(['voice-a:in-l', 'voice-b:in-r']);
    expect(qpasAdapted.patch.connections.filter((c) => c.from.instanceId === 'qpas-main' && c.to.instanceId === 'xoh-main')).toHaveLength(2);
    expect(qpasAdapted.patch.connections.filter((c) => c.from.instanceId === 'multimod-main' && c.to.instanceId === 'qpas-main')).toHaveLength(2);
    expect(qpasAdapted.patch.verification.advisories.some((a) => a.code === 'UNKNOWN_ENDPOINT')).toBe(false);

    const eg = renameRackAndPatch(base, { 'a-141-4-1': 'env-main', 'mother-32-1': 'voice-a', 'mother-32-2': 'voice-b' });
    const egAdapted = adaptPatch(eg.patch, { action: 'swap-a141-4-for-mother32-eg', rack: eg.rack, modules: modulesMap });
    expect(egAdapted.patch.activeInstanceIds).not.toContain('env-main');
    expect(egAdapted.patch.connections.some((c) => c.from.instanceId === 'env-main')).toBe(false);
    expect(egAdapted.patch.connections.find((c) => c.id === 'dv-g1-env')?.to).toEqual({ instanceId: 'voice-a', jackId: 'gate-in' });
    expect(egAdapted.patch.connections.find((c) => c.id === 'dv-g2-env')?.to).toEqual({ instanceId: 'voice-b', jackId: 'gate-in' });
    expect(egAdapted.patch.verification.advisories.some((a) => a.code === 'UNKNOWN_ENDPOINT')).toBe(false);

    const sum = renameRackAndPatch(base, {
      'utune-1': 'tune-main',
      'a-180-3-1': 'buf-main',
      'a-185-2-1': 'adder-main',
      'maths-1': 'maths-main',
      'mother-32-1': 'voice-a',
      'mother-32-2': 'voice-b',
      'a-183-2-1': 'offset-main',
    });
    const sumAdapted = adaptPatch(sum.patch, { action: 'swap-vco-mod-for-1voct-sum', rack: sum.rack, modules: modulesMap });
    expect(sumAdapted.patch.activeInstanceIds).toEqual(expect.arrayContaining(['adder-main', 'maths-main']));
    expect(sumAdapted.patch.activeInstanceIds).not.toContain('a-185-2-1');
    expect(sumAdapted.patch.connections.some((c) => c.from.instanceId === 'buf-main' && c.to.jackId === 'vco-mod')).toBe(false);
    expect(
      sumAdapted.patch.connections
        .filter((c) => c.id.startsWith('adapt-v'))
        .map((c) => `${c.from.instanceId}:${c.from.jackId}->${c.to.instanceId}:${c.to.jackId}`),
    ).toEqual([
      'tune-main:cv-out-1->adder-main:in-2',
      'buf-main:out-1a->adder-main:in-3',
      'adder-main:out-pos-1->voice-a:vco-1v-oct',
      'tune-main:cv-out-2->maths-main:ch2-in',
      'buf-main:out-1b->maths-main:ch3-in',
      'maths-main:sum-out->voice-b:vco-1v-oct',
    ]);
    expect(sumAdapted.patch.verification.advisories.some((a) => a.code === 'UNKNOWN_ENDPOINT')).toBe(false);
  });

  it('leaves the patch unchanged with Spanish notes when required modules are missing or inactive', () => {
    const base = designBase();
    base.updatedAt = '2025-01-01T00:00:00.000Z';
    const remove = (id: string) => (r: RackConfig) => {
      r.instances = r.instances.filter((i) => i.instanceId !== id);
    };
    const disable = (id: string) => (r: RackConfig) => {
      r.instances.find((i) => i.instanceId === id)!.active = false;
    };
    const cases: Array<{
      action: AdaptationAction;
      edit: (r: RackConfig) => void;
      name: string;
      reason: RegExp;
    }> = [
      { action: 'add-stereo-filter-qpas', edit: remove('qpas-1'), name: 'QPAS', reason: /falta/i },
      { action: 'add-stereo-filter-qpas', edit: disable('qpas-1'), name: 'QPAS', reason: /desactivad/i },
      { action: 'swap-a141-4-for-mother32-eg', edit: remove('a-141-4-1'), name: 'A-141-4', reason: /falta/i },
      { action: 'swap-vco-mod-for-1voct-sum', edit: remove('maths-1'), name: 'Maths', reason: /falta/i },
      { action: 'swap-vco-mod-for-1voct-sum', edit: disable('maths-1'), name: 'Maths', reason: /desactivad/i },
    ];

    for (const testCase of cases) {
      const rackCopy = structuredClone(rack);
      testCase.edit(rackCopy);
      const adapted = adaptPatch(base, { action: testCase.action, rack: rackCopy, modules: modulesMap });
      expect(adapted.patch.connections).toEqual(base.connections);
      expect(adapted.patch.activeInstanceIds).toEqual(base.activeInstanceIds);
      expect(adapted.patch.title).toBe(base.title);
      expect(adapted.patch.updatedAt).toBe(base.updatedAt);
      expect(adapted.notes.join(' ')).toContain(testCase.name);
      expect(adapted.notes.join(' ')).toContain('rack');
      expect(adapted.notes.join(' ')).toMatch(testCase.reason);
    }
  });

  it('resolves voices by canonical id then order and reserves canonical Mother instances', () => {
    const base = designBase();
    const gateTargets = (adapted: ReturnType<typeof adaptPatch>) =>
      adapted.patch.connections
        .filter((c) => c.to.jackId === 'gate-in')
        .map((c) => `${c.id}->${c.to.instanceId}`);

    const reordered = structuredClone(rack);
    reordered.instances.find((i) => i.instanceId === 'mother-32-1')!.order = 9;
    reordered.instances.find((i) => i.instanceId === 'mother-32-2')!.order = 1;
    const canonical = adaptPatch(base, { action: 'swap-a141-4-for-mother32-eg', rack: reordered, modules: modulesMap });
    expect(gateTargets(canonical)).toEqual(['dv-g1-env->mother-32-1', 'dv-g2-env->mother-32-2']);

    const custom = renameRackAndPatch(base, {
      'mother-32-1': 'voice-late',
      'mother-32-2': 'voice-early',
    });
    custom.rack.instances.find((i) => i.instanceId === 'voice-late')!.order = 9;
    custom.rack.instances.find((i) => i.instanceId === 'voice-early')!.order = 2;
    const ordered = adaptPatch(custom.patch, { action: 'swap-a141-4-for-mother32-eg', rack: custom.rack, modules: modulesMap });
    expect(gateTargets(ordered)).toEqual(['dv-g1-env->voice-early', 'dv-g2-env->voice-late']);

    const shifted = structuredClone(rack);
    shifted.instances.find((i) => i.instanceId === 'mother-32-1')!.active = false;
    const noShift = adaptPatch(base, { action: 'swap-a141-4-for-mother32-eg', rack: shifted, modules: modulesMap });
    expect(noShift.patch.connections).toEqual(base.connections);
    expect(noShift.patch.activeInstanceIds).toEqual(base.activeInstanceIds);
    expect(noShift.notes.join(' ')).toMatch(/Voz 1/);

    const noThird = structuredClone(rack);
    noThird.instances.find((i) => i.instanceId === 'mother-32-2')!.active = false;
    const oneVoice = adaptPatch(base, { action: 'swap-a141-4-for-mother32-eg', rack: noThird, modules: modulesMap });
    expect(oneVoice.patch.connections).toEqual(base.connections);
    expect(oneVoice.patch.activeInstanceIds).toEqual(base.activeInstanceIds);
    expect(oneVoice.notes.join(' ')).toMatch(/Voz 2/);
  });

  it('preserves unrelated wiring and controls when adding QPAS with a replaced Maths', () => {
    const base = designBase();
    const patch: PatchDocument = {
      ...base,
      controlStates: [
        ...base.controlStates,
        { instanceId: 'maths-1', controlId: 'ch1-cycle-btn', value: 'ON' },
      ],
    };
    const rackCopy = structuredClone(rack);
    rackCopy.instances.find((i) => i.instanceId === 'maths-1')!.instanceId = 'maths-alt';

    const adapted = adaptPatch(patch, {
      action: 'add-stereo-filter-qpas',
      rack: rackCopy,
      modules: modulesMap,
    });

    expect(adapted.patch.connections.find((c) => c.id === 'dv-off-mon')?.to).toEqual({
      instanceId: 'maths-1',
      jackId: 'ch2-in',
    });
    expect(adapted.patch.controlStates).toEqual(patch.controlStates);
  });

  it('exports patch to Markdown and valid Mermaid diagram', () => {
    const designer = new OfflinePatchDesigner();
    const base = designer.design({
      presetId: 'expressive-touch',
      rack,
      modules: modulesMap,
      activeInstanceIds: ['mother-32-1', 'prsspnt-1', 'qpas-1', 'xoh-1', 'maths-1'],
    });

    const mermaid = exportPatchToMermaid(base, rack, modulesMap);
    expect(mermaid).toContain('flowchart LR');

    const md = exportPatchToMarkdown(base, rack, modulesMap);
    expect(md).toContain(`# ${base.title}`);
    expect(md).toContain('```mermaid');
  });

  it('escapes Mermaid labels, preserves arrows, avoids node ID collisions, and escapes Markdown table cells', () => {
    const designer = new OfflinePatchDesigner();
    const base = designer.design({
      presetId: 'expressive-touch',
      rack,
      modules: modulesMap,
      activeInstanceIds: ['mother-32-1', 'xoh-1'],
    });

    const rackCopy = structuredClone(rack);
    const m1 = rackCopy.instances.find((i) => i.instanceId === 'mother-32-1')!;
    m1.alias = 'Mother "1" | `tick` <tag> Line1\nLine2';
    rackCopy.instances.push({
      instanceId: 'mod-1',
      moduleId: 'moog-mother-32',
      alias: 'Dash Mod',
      active: true,
      order: 99,
    });
    rackCopy.instances.push({
      instanceId: 'mod_1',
      moduleId: 'make-noise-xoh',
      alias: 'Underscore Mod',
      active: true,
      order: 100,
    });

    const patchWithCollision = analyzePatch(
      {
        ...base,
        title: 'Title\nSecondLine',
        createdAt: '2026-01-01\n# InjectedCreated',
        updatedAt: '2026-01-02\r# InjectedUpdated',
        tags: ['alpha\nbeta'],
        goal: 'Goal\nLine2',
        connections: [
          {
            id: 'c1',
            from: { instanceId: 'mother-32-1', jackId: 'vca-out' },
            to: { instanceId: 'xoh-1', jackId: 'cha-l' },
            note: 'Note | with\nnewline',
          },
          {
            id: 'c2',
            from: { instanceId: 'mod-1', jackId: 'vca-out' },
            to: { instanceId: 'mod_1', jackId: 'cha-r' },
          },
        ],
      },
      rackCopy,
      modulesMap,
    );

    const mermaid = exportPatchToMermaid(patchWithCollision, rackCopy, modulesMap);
    expect(mermaid).toContain('mother_32_1["Mother \'1\' / \'tick\' tag Line1 Line2"]');
    expect(mermaid).toContain('vca-out → cha-l');
    expect(mermaid).not.toContain('vca-out - cha-l');
    expect(mermaid).toContain('mod_1["Dash Mod"]');
    expect(mermaid).toContain('mod_1_2["Underscore Mod"]');
    expect(mermaid).not.toContain('Line1\nLine2');

    const md = exportPatchToMarkdown(patchWithCollision, rackCopy, modulesMap);
    expect(md).toContain('# Title SecondLine');
    expect(md).toContain('- **Fecha de creación:** 2026-01-01 # InjectedCreated');
    expect(md).toContain('- **Última actualización:** 2026-01-02 # InjectedUpdated');
    expect(md).toContain('- **Etiquetas:** alpha beta');
    expect(md).toContain('- **Objetivo:** Goal Line2');
    expect(md).toContain('Mother "1" \\| `tick` <tag> Line1 Line2 (vca-out)');
    expect(md).toContain('Note \\| with newline');
  });

  it('orients reversed bidirectional passive multiple cables and avoids A-180-3 cv-pitch false positives', () => {
    const base = {
      schemaVersion: 1 as const,
      id: 'passive-mult-bidirectional',
      title: 'Passive Mult Bidirectional',
      createdAt: '2026-12-23T00:00:00.000Z',
      updatedAt: '2026-12-23T00:00:00.000Z',
      tags: [],
      goal: '',
      personalNotes: '',
      activeInstanceIds: ['utune-1', 'a-180-2-1', 'a-180-3-1', 'mother-32-1'],
      connections: [
        {
          id: 'rev-pitch',
          from: { instanceId: 'a-180-2-1', jackId: 'grp1-1' },
          to: { instanceId: 'utune-1', jackId: 'cv-out-1' },
        },
        {
          id: 'rev-second-source',
          from: { instanceId: 'a-180-2-1', jackId: 'grp1-2' },
          to: { instanceId: 'mother-32-1', jackId: 'vco-saw' },
        },
      ],
      controlStates: [],
    };

    const analyzed = analyzePatch(base, rack, modulesMap);
    const revPitch = analyzed.verification.orderedConnections.find((c) => c.id === 'rev-pitch')!;
    expect(revPitch.from).toEqual({ instanceId: 'utune-1', jackId: 'cv-out-1' });
    expect(revPitch.to).toEqual({ instanceId: 'a-180-2-1', jackId: 'grp1-1' });
    expect(revPitch.inferredSignalType).toBe('cv-pitch');
    expect(
      analyzed.verification.advisories.some(
        (a) => a.code === 'PASSIVE_MULT_CRITICAL_SIGNAL' && a.connectionId === 'rev-pitch',
      ),
    ).toBe(true);
    expect(
      analyzed.verification.advisories.some(
        (a) => a.code === 'PASSIVE_MULT_MULTI_SOURCE' && a.connectionId === 'rev-second-source',
      ),
    ).toBe(true);

    const bufferedChain = analyzePatch(
      {
        ...base,
        connections: [
          {
            id: 'buf-generic',
            from: { instanceId: 'a-180-3-1', jackId: 'out-1a' },
            to: { instanceId: 'a-180-2-1', jackId: 'grp2-1' },
          },
          {
            id: 'buf-pitch-override',
            from: { instanceId: 'a-180-3-1', jackId: 'out-1b' },
            to: { instanceId: 'a-180-2-1', jackId: 'grp2-2' },
            signalTypeOverride: 'cv-pitch',
          },
          {
            id: 'm32-mult-generic',
            from: { instanceId: 'mother-32-1', jackId: 'mult-1' },
            to: { instanceId: 'a-180-2-1', jackId: 'grp2-3' },
          },
          {
            id: 'input-to-bidir',
            from: { instanceId: 'mother-32-1', jackId: 'gate-in' },
            to: { instanceId: 'a-180-2-1', jackId: 'grp2-4' },
          },
          {
            id: 'input-to-unknown',
            from: { instanceId: 'mother-32-1', jackId: 'gate-in' },
            to: { instanceId: 'missing-mod', jackId: 'missing-jack' },
          },
        ],
      },
      rack,
      modulesMap,
    );
    expect(
      bufferedChain.verification.advisories.some(
        (a) => a.code === 'PASSIVE_MULT_CRITICAL_SIGNAL' && a.connectionId === 'buf-generic',
      ),
    ).toBe(false);
    expect(
      bufferedChain.verification.advisories.some(
        (a) => a.code === 'PASSIVE_MULT_CRITICAL_SIGNAL' && a.connectionId === 'buf-pitch-override',
      ),
    ).toBe(true);
    expect(
      bufferedChain.verification.advisories.some(
        (a) => a.code === 'PASSIVE_MULT_CRITICAL_SIGNAL' && a.connectionId === 'm32-mult-generic',
      ),
    ).toBe(false);
    const inputToBidir = bufferedChain.verification.orderedConnections.find(
      (c) => c.id === 'input-to-bidir',
    )!;
    expect(inputToBidir.from).toEqual({ instanceId: 'a-180-2-1', jackId: 'grp2-4' });
    expect(inputToBidir.to).toEqual({ instanceId: 'mother-32-1', jackId: 'gate-in' });
    const inputToUnknown = bufferedChain.verification.orderedConnections.find(
      (c) => c.id === 'input-to-unknown',
    )!;
    expect(inputToUnknown.from).toEqual({ instanceId: 'mother-32-1', jackId: 'gate-in' });
    expect(inputToUnknown.to).toEqual({ instanceId: 'missing-mod', jackId: 'missing-jack' });
  });

  it('keeps QPAS and 1V/Oct adaptations idempotent and cleans A-141-4 orphans completely', () => {
    const designer = new OfflinePatchDesigner();
    const base = designer.design({
      presetId: 'duophonic-vibrato',
      rack,
      modules: modulesMap,
      activeInstanceIds: rack.instances.filter((i) => i.active).map((i) => i.instanceId),
    });

    const qpasOnce = adaptPatch(base, {
      action: 'add-stereo-filter-qpas',
      rack,
      modules: modulesMap,
    });
    const qpasTwice = adaptPatch(qpasOnce.patch, {
      action: 'add-stereo-filter-qpas',
      rack,
      modules: modulesMap,
    });
    expect(qpasTwice.patch.title).toBe(qpasOnce.patch.title);
    expect(qpasTwice.patch.title.match(/\(con QPAS\)/g)?.length).toBe(1);
    expect(qpasTwice.patch.connections.length).toBe(qpasOnce.patch.connections.length);

    const sumOnce = adaptPatch(base, {
      action: 'swap-vco-mod-for-1voct-sum',
      rack,
      modules: modulesMap,
    });
    const sumTwice = adaptPatch(sumOnce.patch, {
      action: 'swap-vco-mod-for-1voct-sum',
      rack,
      modules: modulesMap,
    });
    expect(sumTwice.patch.connections.length).toBe(sumOnce.patch.connections.length);

    const withA141Extra = {
      ...base,
      connections: [
        ...base.connections,
        {
          id: 'extra-a141-cv',
          from: { instanceId: 'maths-1', jackId: 'ch1-out' },
          to: { instanceId: 'a-141-4-1', jackId: 'cv-in' },
        },
      ],
      controlStates: [
        ...base.controlStates,
        { instanceId: 'a-141-4-1', controlId: 'attack-1', value: '12:00' },
      ],
    };
    const swapped = adaptPatch(withA141Extra, {
      action: 'swap-a141-4-for-mother32-eg',
      rack,
      modules: modulesMap,
    });
    expect(swapped.patch.connections.some((c) => c.to.instanceId === 'a-141-4-1')).toBe(false);
    expect(swapped.patch.connections.some((c) => c.from.instanceId === 'a-141-4-1')).toBe(false);
    expect(swapped.patch.controlStates.some((cs) => cs.instanceId === 'a-141-4-1')).toBe(false);
  });

  it('tracks Doepfer A-166 Unit 2 normalizations when u2-in2 is patched', () => {
    const analyzed = analyzePatch(
      {
        schemaVersion: 1,
        id: 'a166-u2-norm',
        title: 'A-166 Unit 2 Normalization',
        createdAt: '2026-12-23T00:00:00.000Z',
        updatedAt: '2026-12-23T00:00:00.000Z',
        tags: [],
        goal: '',
        personalNotes: '',
        activeInstanceIds: ['mother-32-1', 'a-166-1'],
        connections: [
          {
            id: 'u2-break-2',
            from: { instanceId: 'mother-32-1', jackId: 'gate-out' },
            to: { instanceId: 'a-166-1', jackId: 'u2-in2' },
          },
          {
            id: 'u2-break-3',
            from: { instanceId: 'mother-32-1', jackId: 'gate-out' },
            to: { instanceId: 'a-166-1', jackId: 'u2-in3' },
          },
        ],
        controlStates: [],
      },
      rack,
      modulesMap,
    );
    expect(
      analyzed.verification.brokenNormalizations.some(
        (n) => n.instanceId === 'a-166-1' && n.brokenByJack === 'u2-in2',
      ),
    ).toBe(true);
    expect(
      analyzed.verification.brokenNormalizations.some(
        (n) => n.instanceId === 'a-166-1' && n.brokenByJack === 'u2-in3',
      ),
    ).toBe(true);
  });

  it('refines LFO polarity advisories across 0-Coast, MultiWAVE, PoliMATHS, Maths, and input-to-input cables', () => {
    const baseDoc = {
      schemaVersion: 1 as const,
      id: 'lfo-polarity-refinements',
      title: 'LFO Polarity Refinements',
      createdAt: '2026-12-24T00:00:00.000Z',
      updatedAt: '2026-12-24T00:00:00.000Z',
      tags: [],
      goal: '',
      personalNotes: '',
      activeInstanceIds: [
        '0-coast-1',
        'multiwave-1',
        'polimaths-1',
        'maths-1',
        'mother-32-1',
        'a-147-2-1',
        'arp-odyssey-1',
        'a-180-2-1',
      ],
      controlStates: [],
    };

    const analyzed = analyzePatch(
      {
        ...baseDoc,
        connections: [
          {
            id: '0c-midib',
            from: { instanceId: '0-coast-1', jackId: 'midi-b-cv' },
            to: { instanceId: 'mother-32-1', jackId: 'vcf-cutoff' },
          },
          {
            id: 'mw-index',
            from: { instanceId: 'multiwave-1', jackId: 'ch-index-out' },
            to: { instanceId: 'polimaths-1', jackId: 'span-cv' },
          },
          {
            id: 'pm-index',
            from: { instanceId: 'polimaths-1', jackId: 'ch-index-out' },
            to: { instanceId: 'mother-32-1', jackId: 'vcf-res' },
          },
          {
            id: 'i2i-lfo',
            from: { instanceId: 'mother-32-1', jackId: 'lfo-rate' },
            to: { instanceId: 'a-147-2-1', jackId: 'lfo-cv' },
          },
          {
            id: 'maths-pitch-sum',
            from: { instanceId: 'maths-1', jackId: 'sum-out' },
            to: { instanceId: 'mother-32-1', jackId: 'vco-1v-oct' },
          },
          {
            id: 'arp-to-passive',
            from: { instanceId: 'arp-odyssey-1', jackId: 'cv-out' },
            to: { instanceId: 'a-180-2-1', jackId: 'grp1-1' },
          },
        ],
      },
      rack,
      modulesMap,
    );

    const midiB = analyzed.verification.orderedConnections.find((c) => c.id === '0c-midib')!;
    expect(midiB.inferredSignalType).toBe('cv-mod');
    expect(
      analyzed.verification.advisories.some(
        (a) => a.code === 'LFO_POLARITY_CHECK_GENERIC' && a.instanceId === '0-coast-1',
      ),
    ).toBe(true);
    expect(
      analyzed.verification.advisories.some(
        (a) => a.code === 'LFO_POLARITY_CHECK_GENERIC' && a.instanceId === 'multiwave-1',
      ),
    ).toBe(false);
    expect(
      analyzed.verification.advisories.some(
        (a) => a.code === 'LFO_POLARITY_CHECK_GENERIC' && a.instanceId === 'polimaths-1',
      ),
    ).toBe(false);
    expect(
      analyzed.verification.advisories.some(
        (a) => a.code === 'INPUT_TO_INPUT' && a.connectionId === 'i2i-lfo',
      ),
    ).toBe(true);
    expect(
      analyzed.verification.advisories.some(
        (a) => a.code === 'LFO_POLARITY_CHECK_GENERIC' && a.instanceId === 'mother-32-1',
      ),
    ).toBe(false);
    expect(
      analyzed.verification.advisories.some(
        (a) => a.code === 'LFO_POLARITY_CHECK_MATHS' && a.instanceId === 'maths-1',
      ),
    ).toBe(false);
    expect(
      analyzed.verification.advisories.some(
        (a) => a.code === 'PASSIVE_MULT_CRITICAL_SIGNAL' && a.connectionId === 'arp-to-passive',
      ),
    ).toBe(true);

    const slopeAndMathsAndPoli = analyzePatch(
      {
        ...baseDoc,
        connections: [
          {
            id: '0c-slope',
            from: { instanceId: '0-coast-1', jackId: 'slope-out' },
            to: { instanceId: 'mother-32-1', jackId: 'vcf-cutoff' },
          },
          {
            id: 'pm-out1',
            from: { instanceId: 'polimaths-1', jackId: 'out-1' },
            to: { instanceId: 'mother-32-1', jackId: 'vca-cv' },
          },
          {
            id: 'maths-mod',
            from: { instanceId: 'maths-1', jackId: 'ch1-var' },
            to: { instanceId: 'mother-32-1', jackId: 'vcf-cutoff' },
          },
        ],
      },
      rack,
      modulesMap,
    );
    expect(
      slopeAndMathsAndPoli.verification.advisories.some(
        (a) => a.code === 'LFO_POLARITY_CHECK_GENERIC' && a.instanceId === '0-coast-1',
      ),
    ).toBe(true);
    expect(
      slopeAndMathsAndPoli.verification.advisories.some(
        (a) => a.code === 'LFO_POLARITY_CHECK_GENERIC' && a.instanceId === 'polimaths-1',
      ),
    ).toBe(true);
    expect(
      slopeAndMathsAndPoli.verification.advisories.some(
        (a) => a.code === 'LFO_POLARITY_CHECK_MATHS' && a.instanceId === 'maths-1',
      ),
    ).toBe(true);

    // remove-inactive-modules regression test
    const rackWithInactive = structuredClone(rack);
    rackWithInactive.instances.find((i) => i.instanceId === '0-coast-1')!.active = false;
    const cleaned = adaptPatch(
      {
        ...baseDoc,
        connections: [
          {
            id: 'keep-me',
            from: { instanceId: 'arp-odyssey-1', jackId: 'cv-out' },
            to: { instanceId: 'mother-32-1', jackId: 'vco-1v-oct' },
          },
          {
            id: 'drop-me',
            from: { instanceId: '0-coast-1', jackId: 'slope-out' },
            to: { instanceId: 'mother-32-1', jackId: 'vcf-cutoff' },
          },
        ],
        controlStates: [
          { instanceId: '0-coast-1', controlId: 'slope-cycle', value: 'ON' },
          { instanceId: 'mother-32-1', controlId: 'vca-mode', value: 'EG' },
        ],
      },
      { action: 'remove-inactive-modules', rack: rackWithInactive, modules: modulesMap },
    );
    expect(cleaned.patch.connections.map((c) => c.id)).toEqual(['keep-me']);
    expect(cleaned.patch.controlStates.map((cs) => cs.instanceId)).toEqual(['mother-32-1']);
    expect(cleaned.patch.activeInstanceIds).not.toContain('0-coast-1');
  });
});
