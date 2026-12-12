import { createDefaultDoc } from '../model/defaults';
import type { Id, Opening, OpeningType, ProjectDoc, Wall } from '../model/types';

const LAYOUT_ID = 'layout-1';
const CREATED_AT = '2026-01-01T00:00:00.000Z';

function emptyDoc(): ProjectDoc {
  return createDefaultDoc({ layoutId: LAYOUT_ID, createdAt: CREATED_AT });
}

function addWall(doc: ProjectDoc, id: Id, ax: number, ay: number, bx: number, by: number, thicknessCm = 12): void {
  const wall: Wall = {
    id,
    a: { x: ax, y: ay },
    b: { x: bx, y: by },
    thicknessCm,
    heightCm: 260,
    source: 'manual',
    confidence: null,
    detectionRunId: null,
  };
  doc.walls[id] = wall;
}

interface OpeningInit {
  hinge?: 'start' | 'end';
  swing?: 'left' | 'right';
  widthCm?: number;
  status?: 'suggested' | 'confirmed';
  guessedType?: 'door' | 'window' | null;
}

function addOpening(
  doc: ProjectDoc,
  id: Id,
  wallId: Id,
  type: OpeningType,
  offsetCm: number,
  init: OpeningInit = {},
): void {
  const dims = { door: [80, 205, 0], window: [120, 120, 90], passage: [90, 205, 0] }[type];
  const opening: Opening = {
    id,
    wallId,
    type,
    status: init.status ?? 'confirmed',
    offsetCm,
    widthCm: init.widthCm ?? (dims[0] as number),
    heightCm: dims[1] as number,
    sillCm: dims[2] as number,
    hinge: init.hinge ?? 'start',
    swing: init.swing ?? 'left',
    guessedType: init.guessedType ?? null,
  };
  doc.openings[id] = opening;
}

/** Closed 400 x 300 room (t = 12): four L nodes. */
function lRoom(): ProjectDoc {
  const doc = emptyDoc();
  addWall(doc, 'w1', 0, 0, 400, 0);
  addWall(doc, 'w2', 400, 0, 400, 300);
  addWall(doc, 'w3', 400, 300, 0, 300);
  addWall(doc, 'w4', 0, 300, 0, 0);
  return doc;
}

/** One 400 cm host and a stem whose endpoint lies on the host's centre-line interior. */
function tJunction(): ProjectDoc {
  const doc = emptyDoc();
  addWall(doc, 'host', 0, 0, 400, 0);
  addWall(doc, 'stem', 200, 0, 200, 300);
  return doc;
}

/** Four walls ending at (200, 200). */
function xJunction(): ProjectDoc {
  const doc = emptyDoc();
  addWall(doc, 'east', 200, 200, 400, 200);
  addWall(doc, 'south', 200, 200, 200, 400);
  addWall(doc, 'west', 200, 200, 0, 200);
  addWall(doc, 'north', 200, 200, 200, 0);
  return doc;
}

/** 900 x 600 flat: 19 walls (outer t = 20, inner t = 10), tees, an X node, 4 doors, 3 windows. */
function apartment(): ProjectDoc {
  const doc = emptyDoc();
  addWall(doc, 'top', 0, 0, 900, 0, 20);
  addWall(doc, 'right', 900, 0, 900, 600, 20);
  addWall(doc, 'bottom', 900, 600, 0, 600, 20);
  addWall(doc, 'left', 0, 600, 0, 0, 20);
  addWall(doc, 'h1', 0, 250, 300, 250, 10);
  addWall(doc, 'h2', 300, 250, 600, 250, 10);
  addWall(doc, 'h3', 600, 250, 900, 250, 10);
  addWall(doc, 'v1', 300, 0, 300, 250, 10);
  addWall(doc, 'v2', 600, 0, 600, 250, 10);
  addWall(doc, 'v3', 300, 250, 300, 350, 10);
  addWall(doc, 'v4', 300, 350, 300, 600, 10);
  addWall(doc, 'v5', 700, 250, 700, 600, 10);
  addWall(doc, 'h4', 700, 420, 900, 420, 10);
  addWall(doc, 'p1', 0, 420, 150, 420, 10);
  addWall(doc, 'p2', 150, 420, 150, 500, 10);
  addWall(doc, 'c1', 600, 100, 750, 100, 10);
  addWall(doc, 'c2', 750, 100, 750, 0, 10);
  addWall(doc, 'k1', 300, 450, 520, 450, 10);
  addWall(doc, 'k2', 520, 450, 520, 600, 10);
  addOpening(doc, 'door-hall', 'h1', 'door', 150, { widthCm: 90 });
  addOpening(doc, 'door-bed', 'v1', 'door', 125, { hinge: 'end', swing: 'right' });
  addOpening(doc, 'door-bath', 'v5', 'door', 100);
  addOpening(doc, 'door-front', 'bottom', 'door', 700, { widthCm: 100 });
  addOpening(doc, 'win-1', 'top', 'window', 150);
  addOpening(doc, 'win-2', 'top', 'window', 450, { widthCm: 150 });
  addOpening(doc, 'win-3', 'right', 'window', 300);
  return doc;
}

/** The L room with detection-style suggested openings (and one confirmed door). */
function withSuggestedOpenings(): ProjectDoc {
  const doc = lRoom();
  addOpening(doc, 's-door', 'w1', 'door', 100, { status: 'suggested', guessedType: 'door' });
  addOpening(doc, 's-window', 'w2', 'window', 150, { status: 'suggested', guessedType: 'window' });
  addOpening(doc, 's-unknown', 'w3', 'passage', 200, { status: 'suggested', guessedType: null });
  addOpening(doc, 'c-door', 'w4', 'door', 150);
  return doc;
}

/** Deterministic structure fixtures (fixed ids). Exposed through `fixtureDoc` in ./index. */
export const structureFixtures: {
  empty(): ProjectDoc;
  lRoom(): ProjectDoc;
  tJunction(): ProjectDoc;
  xJunction(): ProjectDoc;
  /** About 20 walls, 4 doors, 3 windows. */
  apartment(): ProjectDoc;
  withSuggestedOpenings(): ProjectDoc;
} = { empty: emptyDoc, lRoom, tJunction, xJunction, apartment, withSuggestedOpenings };
