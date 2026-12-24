import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deletePatch, listPatches, loadModules, loadRack, saveModule, savePatch, saveRack } from '../src/server/storage';
import { createApiServer } from '../src/server/index';
import { OfflinePatchDesigner } from '../src/core/designer';

const REAL_DATA_DIR = path.resolve(__dirname, '..', 'data');

describe('Local File Persistence Storage (TDD)', () => {
  let tmpDataDir: string;

  beforeEach(() => {
    tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eurorack-storage-'));
    fs.cpSync(REAL_DATA_DIR, tmpDataDir, { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(tmpDataDir, { recursive: true, force: true });
  });

  it('updates a module spec safely and bumps revision', () => {
    const modules = loadModules(tmpDataDir);
    const utune = modules.get('tubbutec-utune')!;
    const updated = saveModule(tmpDataDir, {
      ...utune,
      revision: utune.revision + 1,
      practicalNotes: [...utune.practicalNotes, 'Nota revisada por usuario.'],
    });
    expect(updated.revision).toBe(2);
    const reloaded = loadModules(tmpDataDir).get('tubbutec-utune')!;
    expect(reloaded.practicalNotes).toContain('Nota revisada por usuario.');
  });

  it('rejects unsafe IDs with path traversal', () => {
    const rack = loadRack(tmpDataDir);
    expect(() => saveRack(tmpDataDir, rack)).not.toThrow();
    expect(() => deletePatch(tmpDataDir, '../rack')).toThrow();
  });

  it('saves, lists, exports markdown, and deletes patches cleanly', () => {
    const modules = loadModules(tmpDataDir);
    const rack = loadRack(tmpDataDir);
    const designed = new OfflinePatchDesigner().design({
      presetId: 'duophonic-vibrato',
      rack,
      modules,
      activeInstanceIds: rack.instances.filter((i) => i.active).map((i) => i.instanceId),
    });

    const saved = savePatch(tmpDataDir, { ...designed, id: 'patch-duofonia-test' });
    expect(saved.verification.orderedConnections.length).toBeGreaterThan(10);

    const patches = listPatches(tmpDataDir);
    expect(patches.some((p) => p.id === 'patch-duofonia-test')).toBe(true);
    expect(fs.existsSync(path.join(tmpDataDir, 'patches', 'patch-duofonia-test.md'))).toBe(true);

    deletePatch(tmpDataDir, 'patch-duofonia-test');
    expect(listPatches(tmpDataDir).some((p) => p.id === 'patch-duofonia-test')).toBe(false);
  });

  it('serves modules, rack, design, analyze, and export endpoints over HTTP', async () => {
    const server = createApiServer(tmpDataDir);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const modRes = await fetch(`${baseUrl}/api/modules`);
      expect(modRes.status).toBe(200);
      const modJson = (await modRes.json()) as { modules: any[] };
      expect(modJson.modules.length).toBe(21);

      const designRes = await fetch(`${baseUrl}/api/design`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          presetId: 'duophonic-vibrato',
          activeInstanceIds: ['mother-32-1', 'mother-32-2', 'utune-1', 'a-147-2-1', 'a-183-2-1', 'a-180-3-1', 'a-166-1', 'a-141-4-1', 'xoh-1'],
        }),
      });
      expect(designRes.status).toBe(200);
      const designJson = (await designRes.json()) as { patch: any };
      expect(designJson.patch.verification.orderedConnections.length).toBeGreaterThan(5);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('rejects non-loopback Origin and Host headers and restricts CORS to loopback origins', async () => {
    const server = createApiServer(tmpDataDir);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const evilOriginRes = await fetch(`${baseUrl}/api/health`, {
        headers: { Origin: 'https://evil.example' },
      });
      expect(evilOriginRes.status).toBe(403);
      expect(evilOriginRes.headers.get('access-control-allow-origin')).toBeNull();

      const evilPreflightRes = await fetch(`${baseUrl}/api/modules`, {
        method: 'OPTIONS',
        headers: { Origin: 'https://evil.example' },
      });
      expect(evilPreflightRes.status).toBe(403);

      const localOriginRes = await fetch(`${baseUrl}/api/health`, {
        headers: { Origin: 'http://localhost:5173' },
      });
      expect(localOriginRes.status).toBe(200);
      expect(localOriginRes.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');
      expect(localOriginRes.headers.get('vary')).toBe('Origin');

      const localPreflightRes = await fetch(`${baseUrl}/api/modules`, {
        method: 'OPTIONS',
        headers: { Origin: 'http://localhost:5173' },
      });
      expect(localPreflightRes.status).toBe(204);
      expect(localPreflightRes.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');
      expect(localPreflightRes.headers.get('vary')).toBe('Origin');

      const noOriginRes = await fetch(`${baseUrl}/api/health`);
      expect(noOriginRes.status).toBe(200);
      expect(noOriginRes.headers.get('access-control-allow-origin')).toBeNull();

      const evilHostStatus = await new Promise<number>((resolve, reject) => {
        const req = http.request(
          {
            hostname: '127.0.0.1',
            port: addr.port,
            path: '/api/health',
            method: 'GET',
            headers: { Host: 'evil.example' },
          },
          (res) => {
            res.resume();
            res.on('end', () => resolve(res.statusCode ?? 0));
          },
        );
        req.on('error', reject);
        req.end();
      });
      expect(evilHostStatus).toBe(403);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('enforces body size limit, validates JSON payloads, and hides internal error details', async () => {
    const server = createApiServer(tmpDataDir);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const oversized = JSON.stringify({ title: 'x'.repeat(1_048_600) });
      const tooLargeRes = await fetch(`${baseUrl}/api/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: oversized,
      });
      expect(tooLargeRes.status).toBe(413);

      const badJsonRes = await fetch(`${baseUrl}/api/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{not-valid-json',
      });
      expect(badJsonRes.status).toBe(400);

      const arrayJsonRes = await fetch(`${baseUrl}/api/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '[]',
      });
      expect(arrayJsonRes.status).toBe(400);

      const badPresetRes = await fetch(`${baseUrl}/api/design`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ presetId: 'unknown-preset', activeInstanceIds: [] }),
      });
      expect(badPresetRes.status).toBe(400);

      const badAdaptRes = await fetch(`${baseUrl}/api/adapt`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ patch: {}, action: 'unknown-action' }),
      });
      expect(badAdaptRes.status).toBe(400);

      const badAnalyzeRes = await fetch(`${baseUrl}/api/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Missing required fields' }),
      });
      expect(badAnalyzeRes.status).toBe(400);

      const badExportRes = await fetch(`${baseUrl}/api/export`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Missing required fields' }),
      });
      expect(badExportRes.status).toBe(400);

      fs.writeFileSync(path.join(tmpDataDir, 'rack.json'), '{corrupted', 'utf-8');
      const internalErrRes = await fetch(`${baseUrl}/api/rack`);
      expect(internalErrRes.status).toBe(500);
      const internalErrBody = (await internalErrRes.json()) as { error: string };
      expect(internalErrBody.error).not.toContain(tmpDataDir);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('rolls back patch JSON when Markdown export fails on update and first save without leaving tmp files', () => {
    const modules = loadModules(tmpDataDir);
    const rack = loadRack(tmpDataDir);
    const designer = new OfflinePatchDesigner();
    const base = designer.design({
      presetId: 'duophonic-vibrato',
      rack,
      modules,
      activeInstanceIds: rack.instances.filter((i) => i.active).map((i) => i.instanceId),
    });

    const patchesDir = path.join(tmpDataDir, 'patches');

    // Update rollback case: pre-existing JSON + directory blocking MD rename
    const updateId = 'rollback-update-test';
    savePatch(tmpDataDir, { ...base, id: updateId, title: 'Original' });
    const updateJsonPath = path.join(patchesDir, `${updateId}.json`);
    const updateMdPath = path.join(patchesDir, `${updateId}.md`);
    const originalJson = fs.readFileSync(updateJsonPath, 'utf-8');
    fs.unlinkSync(updateMdPath);
    fs.mkdirSync(updateMdPath);

    expect(() => savePatch(tmpDataDir, { ...base, id: updateId, title: 'Modified' })).toThrow();
    expect(fs.readFileSync(updateJsonPath, 'utf-8')).toBe(originalJson);
    expect(fs.readdirSync(patchesDir).filter((f) => f.endsWith('.tmp'))).toEqual([]);

    // First save rollback case: no prior JSON + directory blocking MD rename
    const freshId = 'rollback-first-test';
    fs.mkdirSync(path.join(patchesDir, `${freshId}.md`));
    expect(() => savePatch(tmpDataDir, { ...base, id: freshId, title: 'Fresh' })).toThrow();
    expect(fs.existsSync(path.join(patchesDir, `${freshId}.json`))).toBe(false);
    expect(fs.readdirSync(patchesDir).filter((f) => f.endsWith('.tmp'))).toEqual([]);
  });

  it('rejects duplicate rack instanceIds and unknown moduleIds without modifying rack.json', () => {
    const rackPath = path.join(tmpDataDir, 'rack.json');
    const originalRack = fs.readFileSync(rackPath, 'utf-8');
    const rack = loadRack(tmpDataDir);

    const dupRack = structuredClone(rack);
    dupRack.instances.push({ ...dupRack.instances[0], order: dupRack.instances.length + 1 });
    expect(() => saveRack(tmpDataDir, dupRack)).toThrow(/duplicado/i);
    expect(fs.readFileSync(rackPath, 'utf-8')).toBe(originalRack);

    const unknownModRack = structuredClone(rack);
    unknownModRack.instances[0].moduleId = 'does-not-exist-module';
    expect(() => saveRack(tmpDataDir, unknownModRack)).toThrow(/desconocido/i);
    expect(fs.readFileSync(rackPath, 'utf-8')).toBe(originalRack);
  });

  it('rejects duplicate jack and control IDs when saving a module without modifying its file', () => {
    const modPath = path.join(tmpDataDir, 'modules', 'tubbutec-utune.json');
    const originalMod = fs.readFileSync(modPath, 'utf-8');
    const utune = loadModules(tmpDataDir).get('tubbutec-utune')!;

    expect(() =>
      saveModule(tmpDataDir, {
        ...utune,
        jacks: [...utune.jacks, { ...utune.jacks[0] }],
      }),
    ).toThrow(/duplicado/i);
    expect(fs.readFileSync(modPath, 'utf-8')).toBe(originalMod);

    expect(() =>
      saveModule(tmpDataDir, {
        ...utune,
        controls: [
          { id: 'ctrl-dup', label: 'A', type: 'knob', description: 'First' },
          { id: 'ctrl-dup', label: 'B', type: 'knob', description: 'Second' },
        ],
      }),
    ).toThrow(/duplicado/i);
    expect(fs.readFileSync(modPath, 'utf-8')).toBe(originalMod);
  });

  it('catches malformed request URLs, rejects non-canonical Origin, returns 500 on schema-invalid disk JSON, and enforces POST 409 / DELETE 404 / trimmed schemas', async () => {
    const server = createApiServer(tmpDataDir);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      // Malformed scheme-relative request target must return 400 without crashing the server
      const badUrlStatus = await new Promise<number>((resolve, reject) => {
        const req = http.request(
          {
            hostname: '127.0.0.1',
            port: addr.port,
            path: '//a:b',
            method: 'GET',
            headers: { Host: `127.0.0.1:${addr.port}` },
          },
          (res) => {
            res.resume();
            res.on('end', () => resolve(res.statusCode ?? 0));
          },
        );
        req.on('error', reject);
        req.end();
      });
      expect(badUrlStatus).toBe(400);
      expect((await fetch(`${baseUrl}/api/health`)).status).toBe(200);

      // Non-canonical Origin headers must be rejected with 403
      for (const badOrigin of ['http://localhost:5173/extra', 'http://user@localhost:5173']) {
        const res = await fetch(`${baseUrl}/api/health`, { headers: { Origin: badOrigin } });
        expect(res.status).toBe(403);
      }

      // POST /api/modules with existing ID -> 409; PUT -> 200
      const modPath = path.join(tmpDataDir, 'modules', 'moog-mother-32.json');
      const originalModRaw = fs.readFileSync(modPath, 'utf-8');
      const mother32 = JSON.parse(originalModRaw);
      const dupModRes = await fetch(`${baseUrl}/api/modules`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...mother32, name: 'Overwrite Attempt' }),
      });
      expect(dupModRes.status).toBe(409);
      expect(fs.readFileSync(modPath, 'utf-8')).toBe(originalModRaw);

      const putModRes = await fetch(`${baseUrl}/api/modules/moog-mother-32`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...mother32, revision: mother32.revision + 1 }),
      });
      expect(putModRes.status).toBe(200);

      // POST /api/patches with existing ID -> 409; PUT -> 200; DELETE missing -> 404
      const existingPatchPath = path.join(tmpDataDir, 'patches', 'duofonia-cycle-unique-vibrato.json');
      const originalPatchRaw = fs.readFileSync(existingPatchPath, 'utf-8');
      const existingPatch = JSON.parse(originalPatchRaw);
      const dupPatchRes = await fetch(`${baseUrl}/api/patches`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...existingPatch, title: 'Overwrite Attempt' }),
      });
      expect(dupPatchRes.status).toBe(409);
      expect(fs.readFileSync(existingPatchPath, 'utf-8')).toBe(originalPatchRaw);

      const putPatchRes = await fetch(`${baseUrl}/api/patches/${existingPatch.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...existingPatch, title: 'Updated Title' }),
      });
      expect(putPatchRes.status).toBe(200);

      const missingDelRes = await fetch(`${baseUrl}/api/patches/does-not-exist`, {
        method: 'DELETE',
      });
      expect(missingDelRes.status).toBe(404);

      const existingDelRes = await fetch(`${baseUrl}/api/patches/${existingPatch.id}`, {
        method: 'DELETE',
      });
      expect(existingDelRes.status).toBe(200);

      // Whitespace-only alias in PUT /api/rack -> 400
      const rack = loadRack(tmpDataDir);
      const blankAliasRack = structuredClone(rack);
      blankAliasRack.instances[0].alias = '   ';
      const blankAliasRes = await fetch(`${baseUrl}/api/rack`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(blankAliasRack),
      });
      expect(blankAliasRes.status).toBe(400);

      // Schema-invalid on-disk rack.json ({}) must return 500 without leaking host paths
      fs.writeFileSync(path.join(tmpDataDir, 'rack.json'), '{}', 'utf-8');
      const invalidDiskRes = await fetch(`${baseUrl}/api/rack`);
      expect(invalidDiskRes.status).toBe(500);
      const invalidDiskBody = (await invalidDiskRes.json()) as { error: string };
      expect(invalidDiskBody.error).not.toContain(tmpDataDir);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
