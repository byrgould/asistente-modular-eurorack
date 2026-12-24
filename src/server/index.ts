import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ZodError, z } from 'zod';
import {
  StorageConflictError,
  deletePatch,
  listPatches,
  loadModules,
  loadRack,
  saveModule,
  savePatch,
  saveRack,
} from './storage';
import { ModuleSpecSchema, PatchDocumentSchema, RackConfigSchema } from '../core/schemas';
import { analyzePatch } from '../core/analyzer';
import { OfflinePatchDesigner } from '../core/designer';
import { adaptPatch } from '../core/adapter';
import { exportPatchToMarkdown, exportPatchToMermaid } from '../core/exporter';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '..', '..', 'data');
const PORT = Number(process.env.PORT ?? 3001);
const HOST = process.env.HOST?.trim() || '127.0.0.1';
const MAX_BODY_BYTES = 1_048_576;

const designer = new OfflinePatchDesigner();

class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

function parseRequestSchema<T>(schema: z.ZodType<T>, input: unknown): T {
  try {
    return schema.parse(input);
  } catch (err) {
    if (err instanceof ZodError) {
      const details = err.issues
        .map((i) => `${i.path.join('.') || 'body'}: ${i.message}`)
        .join('; ');
      throw new HttpError(400, `Datos de entrada inválidos: ${details}`);
    }
    throw err;
  }
}

const DesignPayloadSchema = z.object({
  presetId: z.enum([
    'duophonic-vibrato',
    'nuss-poly-animation',
    'generative-ambient-qpas',
    'expressive-touch',
  ]),
  customGoal: z.string().optional(),
  activeInstanceIds: z.array(z.string().min(1)),
});

const AdaptPayloadSchema = z.object({
  patch: PatchDocumentSchema,
  action: z.enum([
    'add-stereo-filter-qpas',
    'swap-a141-4-for-mother32-eg',
    'swap-vco-mod-for-1voct-sum',
    'remove-inactive-modules',
  ]),
});

function isLoopbackHostname(host: string): boolean {
  const normalized = host.trim().toLowerCase();
  return (
    normalized === 'localhost' ||
    normalized === '127.0.0.1' ||
    normalized === '::1' ||
    normalized === '[::1]'
  );
}

function extractHostHeaderName(hostHeader: string): string {
  const trimmed = hostHeader.trim();
  const ipv6Match = /^\[([^\]]+)\](?::\d+)?$/.exec(trimmed);
  if (ipv6Match) return ipv6Match[1];
  const standardMatch = /^([^:]+)(?::\d+)?$/.exec(trimmed);
  return standardMatch ? standardMatch[1] : '';
}

function isAllowedHost(hostHeader: string | undefined): boolean {
  if (!hostHeader) return false;
  const hostname = extractHostHeaderName(hostHeader);
  if (!hostname) return false;
  if (isLoopbackHostname(hostname)) return true;
  const configuredHost = process.env.HOST?.trim().toLowerCase();
  return Boolean(configuredHost && hostname.toLowerCase() === configuredHost);
}

function isAllowedOrigin(origin: string | undefined): boolean {
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    return (
      parsed.origin === origin &&
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      isLoopbackHostname(parsed.hostname)
    );
  } catch {
    return false;
  }
}

function buildCorsHeaders(origin: string | undefined): Record<string, string> {
  if (!origin || !isAllowedOrigin(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    Vary: 'Origin',
  };
}

function sendJson(
  res: http.ServerResponse,
  status: number,
  payload: unknown,
  origin?: string,
): void {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    ...buildCorsHeaders(origin),
  });
  res.end(JSON.stringify(payload));
}

async function readBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  let exceeded = false;

  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > MAX_BODY_BYTES) {
      exceeded = true;
      continue;
    }
    if (!exceeded) {
      chunks.push(buf);
    }
  }

  if (exceeded) {
    throw new HttpError(413, 'El cuerpo de la solicitud excede el límite permitido (1 MB).');
  }

  const text = Buffer.concat(chunks).toString('utf-8').trim();
  if (!text) return {};

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new HttpError(400, 'El cuerpo de la solicitud no es un JSON válido.');
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new HttpError(400, 'Se esperaba un objeto JSON.');
  }

  return parsed as Record<string, unknown>;
}

export function createApiServer(dataDir = DATA_DIR): http.Server {
  return http.createServer(async (req, res) => {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;

    if (!isAllowedHost(req.headers.host) || !isAllowedOrigin(origin)) {
      return sendJson(res, 403, {
        error: 'Origen o host no permitido; la API solo acepta conexiones locales.',
      });
    }

    if (req.method === 'OPTIONS') {
      res.writeHead(204, buildCorsHeaders(origin));
      res.end();
      return;
    }

    try {
      const url = new URL(req.url ?? '/', `http://localhost:${PORT}`);
      const pathname = url.pathname;

      if (pathname === '/api/health' && req.method === 'GET') {
        return sendJson(res, 200, { ok: true }, origin);
      }

      if (pathname === '/api/modules' && req.method === 'GET') {
        const modules = Array.from(loadModules(dataDir).values());
        return sendJson(res, 200, { modules }, origin);
      }

      if (pathname === '/api/modules' && req.method === 'POST') {
        const body = await readBody(req);
        const parsed = parseRequestSchema(ModuleSpecSchema, {
          ...body,
          lastReviewed:
            typeof body.lastReviewed === 'string' && body.lastReviewed.trim()
              ? body.lastReviewed
              : new Date().toISOString().slice(0, 10),
        });
        const saved = saveModule(dataDir, parsed, { overwrite: false });
        return sendJson(res, 201, { module: saved }, origin);
      }

      if (pathname.startsWith('/api/modules/') && req.method === 'PUT') {
        const id = decodeURIComponent(pathname.slice('/api/modules/'.length));
        const body = await readBody(req);
        const parsed = parseRequestSchema(ModuleSpecSchema, {
          ...body,
          id,
          lastReviewed:
            typeof body.lastReviewed === 'string' && body.lastReviewed.trim()
              ? body.lastReviewed
              : new Date().toISOString().slice(0, 10),
        });
        const saved = saveModule(dataDir, parsed, { overwrite: true });
        return sendJson(res, 200, { module: saved }, origin);
      }

      if (pathname === '/api/rack' && req.method === 'GET') {
        return sendJson(res, 200, { rack: loadRack(dataDir) }, origin);
      }

      if (pathname === '/api/rack' && req.method === 'PUT') {
        const body = await readBody(req);
        const parsed = parseRequestSchema(RackConfigSchema, body);
        return sendJson(res, 200, { rack: saveRack(dataDir, parsed) }, origin);
      }

      if (pathname === '/api/patches' && req.method === 'GET') {
        return sendJson(res, 200, { patches: listPatches(dataDir) }, origin);
      }

      if (pathname === '/api/patches' && req.method === 'POST') {
        const body = await readBody(req);
        const parsed = parseRequestSchema(PatchDocumentSchema, {
          ...body,
          updatedAt:
            typeof body.updatedAt === 'string' && body.updatedAt.trim()
              ? body.updatedAt
              : new Date().toISOString(),
        });
        const saved = savePatch(dataDir, parsed, { overwrite: false });
        return sendJson(res, 201, { patch: saved }, origin);
      }

      if (pathname.startsWith('/api/patches/') && req.method === 'PUT') {
        const id = decodeURIComponent(pathname.slice('/api/patches/'.length));
        const body = await readBody(req);
        const parsed = parseRequestSchema(PatchDocumentSchema, {
          ...body,
          id,
          updatedAt:
            typeof body.updatedAt === 'string' && body.updatedAt.trim()
              ? body.updatedAt
              : new Date().toISOString(),
        });
        const saved = savePatch(dataDir, parsed, { overwrite: true });
        return sendJson(res, 200, { patch: saved }, origin);
      }

      if (pathname.startsWith('/api/patches/') && req.method === 'DELETE') {
        const id = decodeURIComponent(pathname.slice('/api/patches/'.length));
        const removed = deletePatch(dataDir, id);
        if (!removed) {
          return sendJson(res, 404, { error: `Patch no encontrado: "${id}"` }, origin);
        }
        return sendJson(res, 200, { deleted: id }, origin);
      }

      if (pathname === '/api/analyze' && req.method === 'POST') {
        const body = await readBody(req);
        const patch = parseRequestSchema(PatchDocumentSchema, body);
        const rack = loadRack(dataDir);
        const modules = loadModules(dataDir);
        return sendJson(res, 200, { patch: analyzePatch(patch, rack, modules) }, origin);
      }

      if (pathname === '/api/design' && req.method === 'POST') {
        const body = await readBody(req);
        const parsed = parseRequestSchema(DesignPayloadSchema, body);
        const rack = loadRack(dataDir);
        const modules = loadModules(dataDir);
        const patch = designer.design({ ...parsed, rack, modules });
        return sendJson(res, 200, { patch }, origin);
      }

      if (pathname === '/api/adapt' && req.method === 'POST') {
        const body = await readBody(req);
        const parsed = parseRequestSchema(AdaptPayloadSchema, body);
        const rack = loadRack(dataDir);
        const modules = loadModules(dataDir);
        const result = adaptPatch(parsed.patch, { action: parsed.action, rack, modules });
        return sendJson(res, 200, result, origin);
      }

      if (pathname === '/api/export' && req.method === 'POST') {
        const body = await readBody(req);
        const patch = parseRequestSchema(PatchDocumentSchema, body);
        const rack = loadRack(dataDir);
        const modules = loadModules(dataDir);
        const analyzed = analyzePatch(patch, rack, modules);
        return sendJson(
          res,
          200,
          {
            markdown: exportPatchToMarkdown(analyzed, rack, modules),
            mermaid: exportPatchToMermaid(analyzed, rack, modules),
          },
          origin,
        );
      }

      return sendJson(res, 404, { error: 'Ruta no encontrada' }, origin);
    } catch (err: unknown) {
      if (err instanceof HttpError) {
        return sendJson(res, err.status, { error: err.message }, origin);
      }
      if (err instanceof StorageConflictError) {
        return sendJson(res, 409, { error: err.message }, origin);
      }
      if (
        err instanceof URIError ||
        (err instanceof TypeError && (err as NodeJS.ErrnoException).code === 'ERR_INVALID_URL')
      ) {
        return sendJson(res, 400, { error: 'Solicitud mal formada.' }, origin);
      }
      if (
        err instanceof Error &&
        (err.name === 'StorageValidationError' ||
          /^(Identificador inválido|ID de (instancia|jack|control) duplicado|Módulo desconocido)/i.test(
            err.message,
          ))
      ) {
        return sendJson(res, 400, { error: err.message }, origin);
      }
      return sendJson(
        res,
        500,
        { error: 'Error interno del servidor al procesar la solicitud.' },
        origin,
      );
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = createApiServer();
  server.listen(PORT, HOST, () => {
    console.log(`Eurorack API server listening on http://${HOST}:${PORT}`);
  });
}
