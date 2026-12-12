import { useEffect, useRef } from 'react';
import { drawItemGlyph, type GlyphItem } from '../../plan2d/glyphs';
import styles from './ItemsPanel.module.css';

/** Padding around the glyph inside the thumbnail, CSS px. */
const PAD = 5;

/**
 * Thumbnail of an item: its 2D glyph, front edge down (A§7.6, "the UI draws the 2D glyph from buildParts"). The same
 * drawing code as the plan, so what the panel shows is what lands on the plan.
 */
export function GlyphThumb({ item, size = 56 }: { item: GlyphItem; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { kind, catalogType, widthCm, depthCm, heightCm, color, name } = item;

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);
    const pxPerCm = (size - 2 * PAD) / Math.max(widthCm, depthCm);
    drawItemGlyph(
      ctx,
      { kind, catalogType, widthCm, depthCm, heightCm, color, name },
      { x: size / 2, y: size / 2 },
      pxPerCm,
      { label: false, marks: false },
    );
  }, [kind, catalogType, widthCm, depthCm, heightCm, color, name, size]);

  return (
    <span aria-hidden="true" className={styles.glyph}>
      <canvas ref={ref} width={size} height={size} style={{ width: size, height: size }} />
    </span>
  );
}
