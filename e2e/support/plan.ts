import type { APIRequestContext, Page } from '@playwright/test';

/** What the specs read from `window.__hvm` (A§7.13). */
export interface HvmWindow {
  __hvm: {
    getState(): {
      rasterStatus: 'none' | 'loading' | 'ready' | 'missing';
      view: { camera2D: { cx: number; cy: number; zoom: number } | null; step: string; viewMode: string };
      save: { status: string; fatal: string | null };
      selection: { kind: string };
      tool: string;
    };
    mutateDoc(label: string, recipe: (d: Record<string, unknown>) => void): void;
    worldToClient(view: 'plan', p: { x: number; y: number }): { x: number; y: number } | null;
    setCamera2D(cam: { cx: number; cy: number; zoom: number }): void;
  };
}

/** An architect-looking plan of `width` x `height` px (walls, hatching, labels), PNG-encoded in the browser. */
export async function makePlanPng(page: Page, width: number, height: number): Promise<Buffer> {
  const base64 = await page.evaluate(
    async ({ width, height }) => {
      const canvas = new OffscreenCanvas(width, height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no 2d context');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = '#222222';
      const t = Math.round(width / 400);
      const rect = (x: number, y: number, w: number, h: number) =>
        ctx.fillRect(x * width, y * height, w * width, h * height);
      rect(0.1, 0.1, 0.8, 0.01);
      rect(0.1, 0.89, 0.8, 0.01);
      rect(0.1, 0.1, 0.005, 0.8);
      rect(0.895, 0.1, 0.005, 0.8);
      rect(0.5, 0.1, 0.005, 0.5);
      rect(0.1, 0.6, 0.4, 0.008);
      ctx.strokeStyle = '#999999';
      ctx.lineWidth = t / 2;
      for (let x = 0; x < width; x += width / 40) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();
      }
      ctx.fillStyle = '#444444';
      ctx.font = `${height / 30}px sans-serif`;
      ctx.fillText('LIVING ROOM', width * 0.2, height * 0.35);
      ctx.fillText('KITCHEN', width * 0.6, height * 0.35);
      const blob = await canvas.convertToBlob({ type: 'image/png' });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = '';
      for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return btoa(binary);
    },
    { width, height },
  );
  return Buffer.from(base64, 'base64');
}

/** Uploads `png` as the plan of a project through the REST API (what the import flow will do from WP-10c on). */
export async function uploadPlan(
  request: APIRequestContext,
  projectId: string,
  png: Buffer,
  size: { width: number; height: number },
): Promise<{ rasterUrl: string }> {
  const res = await request.post(`/api/projects/${projectId}/plan`, {
    multipart: {
      meta: JSON.stringify({
        widthPx: size.width,
        heightPx: size.height,
        originalWidthPx: size.width,
        originalHeightPx: size.height,
        pdfPageCount: null,
        downscaled: false,
      }),
      original: { name: 'plan.png', mimeType: 'image/png', buffer: png },
    },
  });
  if (!res.ok()) throw new Error(`plan upload failed: ${res.status()} ${await res.text()}`);
  return res.json();
}
