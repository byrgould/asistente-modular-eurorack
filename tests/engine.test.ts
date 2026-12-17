import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import type { ModuleSpec, PatchDocument, RackConfig } from '../src/core/types';
import { analyzePatch } from '../src/core/analyzer';
import { OfflinePatchDesigner } from '../src/core/designer';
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
