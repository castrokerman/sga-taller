/**
 * Cálculo de la vista frontal (rama labo-organizador).
 *
 * Convierte el árbol de ubicaciones y contenedores en rectángulos en cm:
 * X desde la izquierda, Y desde el suelo. Lo que no tiene medidas guardadas
 * se coloca solo. No dibuja nada: eso lo hace FrontView.tsx.
 *
 * Basado en el «Organizador de laboratorio» (vista frontal de estanterías),
 * adaptado a ubicaciones con código y contenedores con huella.
 */
import type { FrontContainer, FrontLocation, FrontViewData, FrontViewKind } from '../api';

/** Grosor de una balda y de un puntal en el dibujo (cm). */
export const BEAM = 6;
export const POST = 8;
/** Tamaño de un contenedor cuyo tipo no tiene medidas. */
const FALLBACK = { w: 40, h: 30 };
/** Hueco libre que se deja encima de lo más alto de una balda al calcular alturas. */
const HEADROOM = 25;

export interface Box { x: number; y: number; w: number; h: number }

export interface PlacedContainer extends Box {
  c: FrontContainer;
  /** Problema de encaje en el dibujo (solo aviso): no cabe, choca con un puntal… */
  warn: string | null;
  /** Su posición es automática (no está guardada). */
  auto: boolean;
}

export interface Compartment extends Box { loc: FrontLocation }

export interface Level {
  loc: FrontLocation | null; // null = suelo de la propia ubicación
  /** Superficie: altura y tramo horizontal. */
  x: number;
  y: number;
  w: number;
  /** Altura libre hasta la balda de encima o el techo. */
  clear: number;
  compartments: Compartment[];
  containers: PlacedContainer[];
  /** Ancho ocupado / ancho útil, en %. */
  occupancy: number;
  autoY: boolean;
}

export interface Drawer extends Box { loc: FrontLocation; auto: boolean }

export interface FrontLayout {
  kind: FrontViewKind;
  W: number;
  H: number;
  autoSize: boolean;
  uprights: number[];
  levels: Level[];
  drawers: Drawer[];
  /** Contenedores que no caben en ninguna parte del dibujo. */
  unplaced: FrontContainer[];
}

const size = (c: FrontContainer) => ({ w: c.widthCm ?? FALLBACK.w, h: c.heightCm ?? FALLBACK.h });
const overlapX = (a: { x: number; w: number }, b: { x: number; w: number }) => a.x < b.x + b.w - 0.1 && b.x < a.x + a.w - 0.1;
const overlap = (a: Box, b: Box) => overlapX(a, b) && a.y < b.y + b.h - 0.1 && b.y < a.y + a.h - 0.1;

/**
 * Coloca contenedores sobre una superficie de ancho w (coordenadas locales).
 * Los que tienen sitio guardado van ahí; el resto, en el primer hueco libre
 * del suelo de la superficie, de izquierda a derecha. Devuelve los que no caben.
 */
function placeOnSurface(items: FrontContainer[], w: number, blocked: Array<{ x: number; w: number }>) {
  const placed: Array<Box & { c: FrontContainer; auto: boolean }> = [];
  const rest: FrontContainer[] = [];
  for (const c of items) {
    const s = size(c);
    if (c.frameX !== null) placed.push({ x: c.frameX, y: c.frameY ?? 0, ...s, c, auto: false });
  }
  for (const c of items) {
    if (c.frameX !== null) continue;
    const s = size(c);
    let spot: number | null = null;
    for (let x = 0; x + s.w <= w + 0.01; x += 5) {
      const b = { x, y: 0, ...s };
      if (blocked.some((p) => overlapX(b, p))) continue;
      if (placed.some((p) => overlap(b, p))) continue;
      spot = x;
      break;
    }
    if (spot === null) rest.push(c);
    else placed.push({ x: spot, y: 0, ...s, c, auto: true });
  }
  return { placed, rest };
}

/** Reparte el ancho entre compartimentos (posiciones) que no tienen medidas. */
function compartments(list: FrontLocation[], w: number): Array<{ loc: FrontLocation; x: number; w: number }> {
  if (!list.length) return [];
  const fixed = list.filter((l) => l.frameX !== null && l.widthCm !== null);
  const free = list.filter((l) => !(l.frameX !== null && l.widthCm !== null));
  const usedW = fixed.reduce((a, l) => a + (l.widthCm ?? 0), 0);
  const each = free.length ? Math.max(10, (w - usedW) / free.length) : 0;
  let cursor = 0;
  const out: Array<{ loc: FrontLocation; x: number; w: number }> = [];
  for (const l of list) {
    if (l.frameX !== null && l.widthCm !== null) {
      out.push({ loc: l, x: l.frameX, w: l.widthCm });
    } else {
      while (fixed.some((f) => cursor < (f.frameX ?? 0) + (f.widthCm ?? 0) && (f.frameX ?? 0) < cursor + each)) {
        const f = fixed.find((f) => cursor < (f.frameX ?? 0) + (f.widthCm ?? 0) && (f.frameX ?? 0) < cursor + each)!;
        cursor = (f.frameX ?? 0) + (f.widthCm ?? 0);
      }
      out.push({ loc: l, x: cursor, w: l.widthCm ?? each });
      cursor += l.widthCm ?? each;
    }
  }
  return out;
}

/** Puntales que caen dentro de un tramo, en coordenadas locales del tramo. */
function postsIn(uprights: number[], x: number, w: number) {
  return uprights.filter((u) => u > x && u < x + w).map((u) => ({ x: u - x - POST / 2, w: POST }));
}

function buildLevel(
  loc: FrontLocation | null, x: number, y: number, w: number, autoY: boolean,
  data: FrontViewData, uprights: number[],
): Omit<Level, 'clear'> & { rest: FrontContainer[] } {
  const ownId = loc ? loc.id : data.location.id;
  const slots = loc ? compartments(data.grandchildren.filter((g) => g.parentId === loc.id), w) : [];
  const blocked = postsIn(uprights, x, w);
  const placed: PlacedContainer[] = [];
  const rest: FrontContainer[] = [];

  // Directamente sobre la balda.
  const direct = data.containers.filter((c) => c.locationId === ownId);
  const blockedBySlots = slots.length ? [] : blocked; // si hay posiciones, cada una es un hueco aparte
  const r = placeOnSurface(direct, w, blockedBySlots);
  r.placed.forEach((p) => placed.push({ ...p, x: x + p.x, y: y + p.y, warn: null }));
  rest.push(...r.rest);

  // Dentro de cada posición de la balda.
  for (const s of slots) {
    const inside = data.containers.filter((c) => c.locationId === s.loc.id);
    const rs = placeOnSurface(inside, s.w, postsIn(uprights, x + s.x, s.w));
    rs.placed.forEach((p) => placed.push({ ...p, x: x + s.x + p.x, y: y + p.y, warn: null }));
    rest.push(...rs.rest);
  }

  const useful = Math.max(1, w - blocked.reduce((a, b) => a + b.w, 0));
  const used = placed.filter((p) => p.y - y < 0.5).reduce((a, p) => a + p.w, 0);
  return {
    loc, x, y, w, autoY, rest,
    compartments: slots.map((s) => ({ loc: s.loc, x: x + s.x, y, w: s.w, h: 0 })),
    containers: placed,
    occupancy: Math.round((100 * used) / useful),
  };
}

/** Altura que necesita una balda para lo que lleva encima. */
function neededHeight(data: FrontViewData, levelId: string) {
  const ids = new Set([levelId, ...data.grandchildren.filter((g) => g.parentId === levelId).map((g) => g.id)]);
  const hs = data.containers.filter((c) => ids.has(c.locationId)).map((c) => (c.frameY ?? 0) + size(c).h);
  return Math.max(30, ...hs) + HEADROOM;
}

function neededWidth(data: FrontViewData, levelId: string) {
  const ids = new Set([levelId, ...data.grandchildren.filter((g) => g.parentId === levelId).map((g) => g.id)]);
  return data.containers.filter((c) => ids.has(c.locationId)).reduce((a, c) => a + size(c).w + 5, 0);
}

export function computeLayout(data: FrontViewData): FrontLayout | null {
  const loc = data.location;
  const kind = loc.frontView;
  if (!kind) return null;
  const kids = data.children;

  if (kind === 'DRAWERS') {
    const W = loc.widthCm ?? 60;
    const H = loc.heightCm ?? Math.max(40, kids.length * 18);
    const auto = kids.filter((k) => k.frameY === null || k.heightCm === null);
    const each = auto.length ? H / kids.length : 0;
    // Sin medidas: el primero (por código) arriba.
    const drawers: Drawer[] = kids.map((k, i) =>
      k.frameY !== null && k.heightCm !== null
        ? { loc: k, x: k.frameX ?? 0, y: k.frameY, w: k.widthCm ?? W, h: k.heightCm, auto: false }
        : { loc: k, x: 0, y: H - (i + 1) * each, w: W, h: each, auto: true },
    );
    return { kind, W, H, autoSize: loc.widthCm === null || loc.heightCm === null, uprights: [], levels: [], drawers, unplaced: data.containers.filter((c) => c.locationId === loc.id) };
  }

  if (kind === 'SHELF') {
    // Ancho automático: que quepa lo que hay en cada posición, con todas las posiciones iguales.
    const extent = (id: string) => {
      const list = data.containers.filter((c) => c.locationId === id);
      const fixed = Math.max(0, ...list.filter((c) => c.frameX !== null).map((c) => c.frameX! + size(c).w));
      return fixed + list.filter((c) => c.frameX === null).reduce((a, c) => a + size(c).w + 5, 0);
    };
    const freeKids = kids.filter((k) => !(k.frameX !== null && k.widthCm !== null));
    const fixedW = kids.filter((k) => k.frameX !== null && k.widthCm !== null).reduce((a, k) => a + (k.widthCm ?? 0), 0);
    const autoW = kids.length
      ? fixedW + freeKids.length * Math.max(0, ...freeKids.map((k) => extent(k.id))) + extent(loc.id)
      : extent(loc.id);
    const W = loc.widthCm ?? Math.max(100, Math.ceil((autoW + 10) / 10) * 10);
    const lv = buildLevel(null, 0, 0, W, false, data, []);
    // Las posiciones de una balda son sus hijas: se dibujan como compartimentos.
    const slots = compartments(kids, W);
    const placed: PlacedContainer[] = [...lv.containers];
    const rest = [...lv.rest];
    for (const s of slots) {
      const rs = placeOnSurface(data.containers.filter((c) => c.locationId === s.loc.id), s.w, []);
      rs.placed.forEach((p) => placed.push({ ...p, x: s.x + p.x, warn: null }));
      rest.push(...rs.rest);
    }
    const H = loc.heightCm ?? Math.max(40, ...placed.map((p) => p.y + p.h + HEADROOM));
    placed.forEach((p) => (p.warn = p.y + p.h > H + 0.1 ? 'No cabe en la altura de la balda' : null));
    flagClashes(placed, [{ x: 0, w: W }], []);
    const used = placed.filter((p) => p.y < 0.5).reduce((a, p) => a + p.w, 0);
    const level: Level = {
      ...lv, clear: H, containers: placed,
      compartments: slots.map((s) => ({ loc: s.loc, x: s.x, y: 0, w: s.w, h: H })),
      occupancy: Math.round((100 * used) / W),
    };
    return { kind, W, H, autoSize: loc.widthCm === null || loc.heightCm === null, uprights: [], levels: [level], drawers: [], unplaced: rest };
  }

  // RACK y CABINET: las ubicaciones de dentro son baldas.
  const uprights = kind === 'RACK' ? loc.uprights : [];
  const widest = Math.max(0, ...kids.map((k) => neededWidth(data, k.id)), neededWidth(data, loc.id));
  const W = loc.widthCm ?? Math.max(kind === 'RACK' ? 200 : 90, Math.ceil((widest + 10) / 10) * 10);

  // Alturas: las guardadas se respetan; las que faltan se apilan según lo que llevan.
  const known = kids.filter((k) => k.frameY !== null);
  const autoKids = kids.filter((k) => k.frameY === null);
  const yOf = new Map<string, number>();
  known.forEach((k) => yOf.set(k.id, k.frameY!));
  const floorH = neededHeight(data, loc.id);
  const hasFloorStuff = data.containers.some((c) => c.locationId === loc.id);
  let cursor = known.length ? Math.max(...known.map((k) => k.frameY! + neededHeight(data, k.id))) : hasFloorStuff ? floorH : 0;
  if (loc.heightCm !== null && !known.length && autoKids.length) {
    // Con altura total conocida y ninguna balda medida: se reparten por igual.
    // Si hay cosas en el suelo de la estantería, la primera balda no va a ras de suelo.
    const n = autoKids.length + (hasFloorStuff ? 1 : 0);
    const step = loc.heightCm / n;
    autoKids.forEach((k, i) => yOf.set(k.id, Math.round(((hasFloorStuff ? i + 1 : i) * step) / 5) * 5));
  } else {
    for (const k of autoKids) {
      yOf.set(k.id, Math.round(cursor / 5) * 5);
      cursor += neededHeight(data, k.id) + BEAM;
    }
  }
  const tops = kids.map((k) => yOf.get(k.id)! + neededHeight(data, k.id));
  const H = loc.heightCm ?? Math.max(kind === 'RACK' ? 150 : 100, Math.ceil(Math.max(floorH, ...tops) / 10) * 10);

  const raw = [
    ...(hasFloorStuff || !kids.length ? [buildLevel(null, 0, 0, W, false, data, uprights)] : []),
    ...kids.map((k) => {
      const x = k.frameX ?? 0;
      return buildLevel(k, x, yOf.get(k.id)!, k.widthCm ?? W - x, k.frameY === null, data, uprights);
    }),
  ];
  const unplaced: FrontContainer[] = [];
  const levels: Level[] = raw.map((l) => {
    unplaced.push(...l.rest);
    // Altura libre: hasta la siguiente balda que se solape en horizontal, o el techo.
    const above = raw.filter((o) => o !== l && o.y > l.y + 0.1 && overlapX(o, l)).map((o) => o.y - BEAM);
    const clear = Math.min(H, ...above) - l.y;
    const { rest: _rest, ...rest } = l;
    void _rest;
    const lv: Level = { ...rest, clear };
    lv.containers.forEach((p) => (p.warn = p.y + p.h > l.y + clear + 0.1 ? 'No cabe en la altura de su hueco' : null));
    flagClashes(lv.containers, [{ x: l.x, w: l.w }], uprights);
    return lv;
  });
  return { kind, W, H, autoSize: loc.widthCm === null || loc.heightCm === null, uprights, levels, drawers: [], unplaced };
}

/** Marca los contenedores que se salen de la balda, atraviesan un puntal o se solapan. */
function flagClashes(list: PlacedContainer[], spans: Array<{ x: number; w: number }>, uprights: number[]) {
  for (const p of list) {
    if (p.warn) continue;
    if (!spans.some((s) => p.x >= s.x - 0.1 && p.x + p.w <= s.x + s.w + 0.1)) p.warn = 'Se sale de la balda';
    else if (uprights.some((u) => p.x < u + POST / 2 - 0.1 && p.x + p.w > u - POST / 2 + 0.1)) p.warn = 'Atraviesa un puntal';
    else if (list.some((q) => q !== p && overlap(p, q))) p.warn = 'Se solapa con otro contenedor';
  }
}

/** Color estable por proyecto; gris para lo que es de uso general. */
const COLORS = ['#2563eb', '#16a34a', '#d97706', '#9333ea', '#dc2626', '#0891b2', '#db2777', '#65a30d', '#4f46e5', '#ea580c'];
export function projectColor(projectId: string | null): string {
  if (!projectId) return '#64748b';
  let h = 0;
  for (const ch of projectId) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return COLORS[h % COLORS.length] ?? '#64748b';
}

export const occupancyColor = (p: number) => (p <= 0 ? '#16a34a' : p < 50 ? '#65a30d' : p < 80 ? '#d97706' : p <= 100 ? '#ea580c' : '#dc2626');
