import fs from 'node:fs';
import path from 'node:path';
import type { AnalyzedPatch, ModuleSpec, PatchDocument, RackConfig } from '../core/types';
import { ModuleSpecSchema, PatchDocumentSchema, RackConfigSchema } from '../core/schemas';
import { analyzePatch } from '../core/analyzer';
import { exportPatchToMarkdown } from '../core/exporter';

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]+$/;

export class StorageValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StorageValidationError';
  }
}

export class StorageConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StorageConflictError';
  }
}

function assertSafeId(id: string, kind: string): void {
  if (!SAFE_ID_REGEX.test(id)) {
    throw new StorageValidationError(`Identificador inválido para ${kind}: "${id}"`);
  }
}

function assertUniqueIds(items: Array<{ id: string }>, kind: string, owner: string): void {
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.id)) {
      throw new StorageValidationError(`ID de ${kind} duplicado en ${owner}: "${item.id}"`);
    }
    seen.add(item.id);
  }
}

function writeFileAtomic(filePath: string, content: string): void {
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  try {
    fs.writeFileSync(tmpPath, content, 'utf-8');
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // Preserve the original write/rename error
    }
    throw err;
  }
}

function ensureDir(dir: string): void {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export function loadModules(dataDir: string): Map<string, ModuleSpec> {
  const dir = path.join(dataDir, 'modules');
  ensureDir(dir);
  const map = new Map<string, ModuleSpec>();
  for (const file of fs.readdirSync(dir).sort()) {
    if (!file.endsWith('.json')) continue;
    const raw = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf-8'));
    const parsed = ModuleSpecSchema.parse(raw);
    map.set(parsed.id, parsed);
  }
  return map;
}

export function saveModule(
  dataDir: string,
  spec: ModuleSpec,
  options?: { overwrite?: boolean },
): ModuleSpec {
  assertSafeId(spec.id, 'módulo');
  const validated = ModuleSpecSchema.parse({
    ...spec,
    lastReviewed: new Date().toISOString().slice(0, 10),
  });
  assertUniqueIds(validated.jacks, 'jack', `el módulo "${validated.id}"`);
  assertUniqueIds(validated.controls, 'control', `el módulo "${validated.id}"`);
  const dir = path.join(dataDir, 'modules');
  ensureDir(dir);
  const filePath = path.join(dir, `${validated.id}.json`);
  if (options?.overwrite === false && fs.existsSync(filePath)) {
    throw new StorageConflictError(`Ya existe un módulo con el ID "${validated.id}".`);
  }
  writeFileAtomic(filePath, JSON.stringify(validated, null, 2) + '\n');
  return validated;
}

export function loadRack(dataDir: string): RackConfig {
  const rackPath = path.join(dataDir, 'rack.json');
  const raw = JSON.parse(fs.readFileSync(rackPath, 'utf-8'));
  return RackConfigSchema.parse(raw);
}

export function saveRack(dataDir: string, rack: RackConfig): RackConfig {
  const validated = RackConfigSchema.parse(rack);
  const seenInstances = new Set<string>();
  const modules = loadModules(dataDir);
  for (const inst of validated.instances) {
    if (seenInstances.has(inst.instanceId)) {
      throw new StorageValidationError(`ID de instancia duplicado en el rack: "${inst.instanceId}"`);
    }
    seenInstances.add(inst.instanceId);
    if (!modules.has(inst.moduleId)) {
      throw new StorageValidationError(
        `Módulo desconocido en el rack: "${inst.moduleId}" (instancia "${inst.instanceId}")`,
      );
    }
  }
  const rackPath = path.join(dataDir, 'rack.json');
  writeFileAtomic(rackPath, JSON.stringify(validated, null, 2) + '\n');
  return validated;
}

export function listPatches(dataDir: string): AnalyzedPatch[] {
  const dir = path.join(dataDir, 'patches');
  ensureDir(dir);
  const modules = loadModules(dataDir);
  const rack = loadRack(dataDir);
  const patches: AnalyzedPatch[] = [];

  for (const file of fs.readdirSync(dir).sort()) {
    if (!file.endsWith('.json')) continue;
    const raw = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf-8'));
    const doc = PatchDocumentSchema.parse(raw);
    patches.push(analyzePatch(doc, rack, modules));
  }

  return patches.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function savePatch(
  dataDir: string,
  patch: PatchDocument,
  options?: { overwrite?: boolean },
): AnalyzedPatch {
  assertSafeId(patch.id, 'patch');
  const dir = path.join(dataDir, 'patches');
  ensureDir(dir);

  const doc = PatchDocumentSchema.parse({
    ...patch,
    updatedAt: new Date().toISOString(),
  });

  const jsonPath = path.join(dir, `${doc.id}.json`);
  const mdPath = path.join(dir, `${doc.id}.md`);
  if (options?.overwrite === false && fs.existsSync(jsonPath)) {
    throw new StorageConflictError(`Ya existe un patch con el ID "${doc.id}".`);
  }

  const modules = loadModules(dataDir);
  const rack = loadRack(dataDir);
  const analyzed = analyzePatch(doc, rack, modules);
  const md = exportPatchToMarkdown(analyzed, rack, modules);

  const hadPriorJson = fs.existsSync(jsonPath);
  const priorJson = hadPriorJson ? fs.readFileSync(jsonPath, 'utf-8') : null;

  writeFileAtomic(jsonPath, JSON.stringify(doc, null, 2) + '\n');
  try {
    writeFileAtomic(mdPath, md);
  } catch (err) {
    try {
      if (hadPriorJson && priorJson !== null) {
        writeFileAtomic(jsonPath, priorJson);
      } else if (fs.existsSync(jsonPath)) {
        fs.unlinkSync(jsonPath);
      }
    } catch {
      // Preserve the original Markdown write error
    }
    throw err;
  }

  return analyzed;
}

export function deletePatch(dataDir: string, id: string): boolean {
  assertSafeId(id, 'patch');
  const dir = path.join(dataDir, 'patches');
  const jsonPath = path.join(dir, `${id}.json`);
  const mdPath = path.join(dir, `${id}.md`);
  let existed = false;
  if (fs.existsSync(jsonPath)) {
    fs.unlinkSync(jsonPath);
    existed = true;
  }
  if (fs.existsSync(mdPath)) {
    fs.unlinkSync(mdPath);
    existed = true;
  }
  return existed;
}
