import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import type { ModuleSpec, PatchDocument, RackConfig } from '../src/core/types';
import { analyzePatch } from '../src/core/analyzer';
import { OfflinePatchDesigner } from '../src/core/designer';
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
});
