import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import type { ModuleSpec, PatchDocument, RackConfig } from '../src/core/types';
import { analyzePatch } from '../src/core/analyzer';
import { OfflinePatchDesigner, type DesignPresetId } from '../src/core/designer';
import { adaptPatch } from '../src/core/adapter';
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

describe('Eurorack Core Engine (TDD)', () => {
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
});
