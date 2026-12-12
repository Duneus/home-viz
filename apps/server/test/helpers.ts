import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_VIEW_STATE, type Placement, type ProjectDoc } from '@hvm/domain';
import type { ApiErrorBody, ProjectBundle } from '@hvm/shared';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { type AppOptions, buildApp, type Limits } from '../src/app';

/** Small limits so the 413 tests need only a few bytes; the plan/model limits stay large enough for fixtures. */
export const SMALL_LIMITS: Partial<Limits> = {
  planOriginalBytes: 64 * 1024,
  planRasterBytes: 128 * 1024,
  thumbBytes: 8 * 1024,
  modelBytes: 64 * 1024,
  jsonBodyBytes: 256 * 1024,
};

export interface TestServer {
  app: FastifyInstance;
  dataDir: string;
  close(): Promise<void>;
}

export function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'hvm-'));
}

/** A fresh data dir and app. `close` also removes the directory. */
export async function startServer(opts: Partial<AppOptions> = {}): Promise<TestServer> {
  const dataDir = opts.dataDir ?? makeTempDir();
  const app = await buildApp({ dataDir, limits: SMALL_LIMITS, ...opts });
  return {
    app,
    dataDir,
    close: async () => {
      await app.close();
      fs.rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

export const errorOf = (res: LightMyRequestResponse): ApiErrorBody['error'] => (res.json() as ApiErrorBody).error;

export async function createProject(app: FastifyInstance, name = 'Flat'): Promise<ProjectBundle> {
  const res = await app.inject({ method: 'POST', url: '/api/projects', payload: { name } });
  if (res.statusCode !== 201) throw new Error(`create project failed: ${res.body}`);
  return res.json() as ProjectBundle;
}

export const uuid = () => crypto.randomUUID();

export function placement(layoutId: string, over: Partial<Placement> = {}): Placement {
  const id = over.id ?? uuid();
  return {
    id,
    layoutId,
    lineageId: uuid(),
    libraryItemId: null,
    name: 'Sofa',
    kind: 'catalog',
    catalogType: 'sofa',
    modelAssetId: null,
    widthCm: 200,
    depthCm: 90,
    heightCm: 80,
    elevationCm: 0,
    color: '#336699',
    collides: true,
    notes: '',
    xCm: 100,
    yCm: 100,
    rotationDeg: 0,
    lockProportions: false,
    locked: false,
    sortIndex: 0,
    ...over,
  };
}

export function withPlacements(doc: ProjectDoc, ...placements: Placement[]): ProjectDoc {
  return { ...doc, placements: Object.fromEntries(placements.map((p) => [p.id, p])) };
}

export const viewState = { ...DEFAULT_VIEW_STATE, step: 'furnish' as const };

/* ---- byte builders ---- */
export function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
const ascii = (s: string) => Uint8Array.from([...s].map((c) => c.charCodeAt(0)));
const be32 = (n: number) => Uint8Array.of(n >>> 24, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff);
const be16 = (n: number) => Uint8Array.of(n >> 8, n & 0xff);
const le32 = (n: number) => Uint8Array.of(n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >>> 24) & 0xff);

/** A PNG with a valid signature and IHDR (and nothing else) of the given size, padded to `padTo` bytes. */
export function pngBytes(width: number, height: number, padTo = 0): Uint8Array {
  const head = concat(
    Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a),
    be32(13),
    ascii('IHDR'),
    be32(width),
    be32(height),
    Uint8Array.of(8, 6, 0, 0, 0),
    be32(0),
  );
  return padTo > head.length ? concat(head, new Uint8Array(padTo - head.length)) : head;
}

export function jpegBytes(width: number, height: number): Uint8Array {
  const sof = concat(Uint8Array.of(8), be16(height), be16(width), Uint8Array.of(3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1));
  return concat(
    Uint8Array.of(0xff, 0xd8),
    Uint8Array.of(0xff, 0xc0),
    be16(sof.length + 2),
    sof,
    Uint8Array.of(0xff, 0xd9),
  );
}

export function webpBytes(width: number, height: number): Uint8Array {
  const le24 = (n: number) => Uint8Array.of(n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff);
  const data = concat(Uint8Array.of(0, 0, 0, 0), le24(width - 1), le24(height - 1));
  return concat(ascii('RIFF'), le32(4 + 8 + data.length), ascii('WEBP'), ascii('VP8X'), le32(data.length), data);
}

export const pdfBytes = (): Uint8Array => ascii('%PDF-1.7\n%%EOF\n');

export function glbBytes(json: unknown = { asset: { version: '2.0' } }): Uint8Array {
  const text = ascii(JSON.stringify(json));
  const padded = new Uint8Array(Math.ceil(text.length / 4) * 4).fill(0x20);
  padded.set(text);
  return concat(ascii('glTF'), le32(2), le32(12 + 8 + padded.length), le32(padded.length), ascii('JSON'), padded);
}

export const gltfJsonBytes = (json: unknown): Uint8Array => ascii(JSON.stringify(json));

/* ---- multipart ---- */
export type PartValue = string | { bytes: Uint8Array; filename: string; type?: string };

/** FormData keeps insertion order, so tests control the field order explicitly. */
export async function multipart(
  parts: readonly (readonly [string, PartValue])[],
): Promise<{ payload: Buffer; headers: { 'content-type': string } }> {
  const form = new FormData();
  for (const [name, value] of parts) {
    if (typeof value === 'string') form.append(name, value);
    else
      form.append(
        name,
        new Blob([Buffer.from(value.bytes)], { type: value.type ?? 'application/octet-stream' }),
        value.filename,
      );
  }
  const response = new Response(form);
  return {
    payload: Buffer.from(await response.arrayBuffer()),
    headers: { 'content-type': response.headers.get('content-type') ?? '' },
  };
}

export const planMeta = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    widthPx: 800,
    heightPx: 600,
    originalWidthPx: 800,
    originalHeightPx: 600,
    pdfPageCount: null,
    downscaled: false,
    ...over,
  });

export const modelMeta = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    name: 'Chair',
    widthCm: 50,
    depthCm: 50,
    heightCm: 90,
    color: '#aa5522',
    orientation: [0, 0, 0, 1],
    orientedBBoxM: { min: [0, 0, 0], max: [0.5, 0.9, 0.5] },
    triangleCount: 1200,
    ...over,
  });

export const tmpFiles = (dataDir: string): string[] => fs.readdirSync(path.join(dataDir, 'tmp'));
export const filesIn = (dataDir: string, bucket: 'plans' | 'models' | 'thumbs'): string[] =>
  fs.readdirSync(path.join(dataDir, bucket));
