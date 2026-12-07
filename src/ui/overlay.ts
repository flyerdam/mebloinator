// Screen-space layout of constraint glyphs and dimensions (shared by rendering and hit-testing).
import { cross, dot, lineEnds, measure, norm, perp, sketchCentroid, sub, type Vec } from "../sketch/geometry";
import { isDimensional, type Constraint, type Id, type Sketch } from "../sketch/types";

export interface View {
  cx: number;
  cy: number;
  /** Pixels per millimetre. */
  zoom: number;
  w: number;
  h: number;
}

export const toScreen = (v: View, p: Vec): Vec => ({ x: v.w / 2 + (p.x - v.cx) * v.zoom, y: v.h / 2 - (p.y - v.cy) * v.zoom });
export const toWorld = (v: View, p: Vec): Vec => ({ x: v.cx + (p.x - v.w / 2) / v.zoom, y: v.cy - (p.y - v.h / 2) / v.zoom });

export interface Label {
  constraint: Id;
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  dimension: boolean;
  driving: boolean;
}

export interface Stroke {
  constraint: Id;
  d: string;
  dashed?: boolean;
}

export interface Overlay {
  labels: Label[];
  strokes: Stroke[];
}

const fmt = (n: number) => {
  const r = Math.round(n * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1).replace(".", ",");
};

const labelSize = (text: string) => ({ w: Math.max(18, text.length * 7 + 10), h: 18 });

const BADGE: Partial<Record<Constraint["kind"], string>> = {
  horizontal: "H",
  vertical: "V",
  parallel: "∥",
  perpendicular: "⊥",
  equal: "=",
  collinear: "⋯",
  pointOnLine: "⊙",
  midpoint: "½",
  symmetric: "⇋",
  horizontalPoints: "H",
  verticalPoints: "V",
};

export function dimensionText(s: Sketch, c: Constraint): string {
  if (!isDimensional(c)) return "";
  const v = c.driving ? c.value : (measure(s, c) ?? c.value);
  let t: string;
  if (c.kind === "angle") t = `${fmt(Math.abs(v))}°`;
  else if (c.kind === "coordX") t = `X=${fmt(v)}`;
  else if (c.kind === "coordY") t = `Y=${fmt(v)}`;
  else t = fmt(v);
  return c.driving ? t : `(${t})`;
}

/** Signed screen offset that puts a dimension on the side of a segment away from the sketch centre. */
export function outsideOffset(a: Vec, b: Vec, centre: Vec, px = 32): number {
  return cross(sub(b, a), sub(centre, a)) > 0 ? -px : px;
}

/** How far each wall reaches across its line (offsets along the left normal of p1→p2, mm). */
export type WallExtents = Map<Id, { lo: number; hi: number }>;

export interface OverlayOptions {
  walls?: WallExtents;
  /** Simple mode shows only dimensions, no constraint badges. */
  simple?: boolean;
  /** Dimensions that belong to doors/windows: constraint id → wall line id. */
  openingDims?: Map<Id, Id>;
}

export function layoutOverlay(s: Sketch, view: View, opts: OverlayOptions = {}): Overlay {
  const walls = opts.walls ?? new Map();
  const openingDims = opts.openingDims ?? new Map<Id, Id>();
  const labels: Label[] = [];
  const strokes: Stroke[] = [];
  const S = (p: Vec) => toScreen(view, p);
  const worldCentroid = sketchCentroid(s);
  const centroid = S(worldCentroid);

  // Badges stack along their line, on the inner side; point badges stack to the right of the point.
  const lineBadges = new Map<Id, { c: Constraint; text: string }[]>();
  const pointBadges = new Map<Id, { c: Constraint; text: string }[]>();
  const pushTo = (m: Map<Id, { c: Constraint; text: string }[]>, key: Id, c: Constraint, text: string) => {
    if (!m.has(key)) m.set(key, []);
    m.get(key)!.push({ c, text });
  };
  const pairNo: Partial<Record<string, number>> = {};
  const nextNo = (kind: string) => (pairNo[kind] = (pairNo[kind] ?? 0) + 1);

  for (const c of Object.values(s.constraints)) {
    if (opts.simple && (!isDimensional(c) || c.kind === "coordX" || c.kind === "coordY")) continue;
    switch (c.kind) {
      case "horizontal":
      case "vertical":
        pushTo(lineBadges, c.line, c, BADGE[c.kind]!);
        break;
      case "parallel":
      case "perpendicular":
      case "equal":
      case "collinear": {
        const text = `${BADGE[c.kind]}${nextNo(c.kind)}`;
        pushTo(lineBadges, c.l1, c, text);
        pushTo(lineBadges, c.l2, c, text);
        break;
      }
      case "pointOnLine":
      case "midpoint":
        pushTo(pointBadges, c.p, c, BADGE[c.kind]!);
        break;
      case "symmetric": {
        const text = `${BADGE.symmetric}${nextNo("symmetric")}`;
        pushTo(pointBadges, c.p1, c, text);
        pushTo(pointBadges, c.p2, c, text);
        break;
      }
      case "horizontalPoints":
      case "verticalPoints": {
        const a = S(s.points[c.p1]);
        const b = S(s.points[c.p2]);
        strokes.push({ constraint: c.id, d: `M${a.x},${a.y}L${b.x},${b.y}`, dashed: true });
        const { w, h } = labelSize("H");
        labels.push({ constraint: c.id, x: (a.x + b.x) / 2 - w / 2, y: (a.y + b.y) / 2 - h / 2, w, h, text: BADGE[c.kind]!, dimension: false, driving: true });
        break;
      }
      case "coordX":
      case "coordY":
        pushTo(pointBadges, c.p, c, dimensionText(s, c));
        break;
      case "length":
      case "distance": {
        const [pa, pb] = c.kind === "length" ? lineEnds(s, s.lines[c.line]) : [s.points[c.p1], s.points[c.p2]];
        const a = S(pa);
        const b = S(pb);
        const dir = norm(sub(b, a));
        // offset is along the world left-normal; flip Y for screen space
        const nWorld = perp(norm(sub(pb, pa)));
        const n = { x: nWorld.x, y: -nWorld.y };
        let off = c.offset ?? (c.kind === "length" ? outsideOffset(pa, pb, worldCentroid) : 0);
        if (c.offset === undefined && c.kind === "length") {
          // Clear the wall body so the dimension does not sit on top of it.
          const ex = walls.get(c.line);
          if (ex) off += off > 0 ? Math.max(0, ex.hi) * view.zoom : Math.min(0, ex.lo) * view.zoom;
        }
        const wallOfOpening = c.kind === "distance" ? openingDims.get(c.id) : undefined;
        if (c.offset === undefined && wallOfOpening) {
          // Door/window dimensions: just off the wall face, on the side with less wall body
          // (the room side of an outer wall). Measured along the wall line, so reuse its normal.
          const ex = walls.get(wallOfOpening) ?? { lo: 0, hi: 0 };
          const line = s.lines[wallOfOpening];
          const lp1 = s.points[line.p1];
          const lp2 = s.points[line.p2];
          const sameDir = (pb.x - pa.x) * (lp2.x - lp1.x) + (pb.y - pa.y) * (lp2.y - lp1.y) >= 0;
          const towardsLeft = Math.abs(ex.hi) < Math.abs(ex.lo); // less body on the left side
          const mag = 22 + (towardsLeft ? Math.max(0, ex.hi) : Math.max(0, -ex.lo)) * view.zoom;
          off = (towardsLeft === sameDir ? 1 : -1) * mag;
        }
        const a2 = { x: a.x + n.x * off, y: a.y + n.y * off };
        const b2 = { x: b.x + n.x * off, y: b.y + n.y * off };
        const ext = Math.sign(off) * 6;
        let d = `M${a2.x},${a2.y}L${b2.x},${b2.y}`;
        if (off !== 0) {
          d += `M${a.x + n.x * 4 * Math.sign(off)},${a.y + n.y * 4 * Math.sign(off)}L${a2.x + n.x * ext},${a2.y + n.y * ext}`;
          d += `M${b.x + n.x * 4 * Math.sign(off)},${b.y + n.y * 4 * Math.sign(off)}L${b2.x + n.x * ext},${b2.y + n.y * ext}`;
        }
        // arrow ticks
        const t = { x: (dir.x - dir.y) * 5, y: (dir.y + dir.x) * 5 };
        d += `M${a2.x - t.x},${a2.y - t.y}L${a2.x + t.x},${a2.y + t.y}M${b2.x - t.x},${b2.y - t.y}L${b2.x + t.x},${b2.y + t.y}`;
        strokes.push({ constraint: c.id, d, dashed: c.kind === "distance" && off === 0 });
        const text = dimensionText(s, c);
        const { w, h } = labelSize(text);
        labels.push({ constraint: c.id, x: (a2.x + b2.x) / 2 - w / 2, y: (a2.y + b2.y) / 2 - h / 2, w, h, text, dimension: true, driving: c.driving });
        break;
      }
      case "pointLineDistance": {
        const [la, lb] = lineEnds(s, s.lines[c.line]);
        const p = s.points[c.p];
        const d = sub(lb, la);
        const t = dot(sub(p, la), d) / (dot(d, d) || 1);
        const foot = S({ x: la.x + d.x * t, y: la.y + d.y * t });
        const ps = S(p);
        strokes.push({ constraint: c.id, d: `M${ps.x},${ps.y}L${foot.x},${foot.y}`, dashed: true });
        const text = dimensionText(s, c);
        const { w, h } = labelSize(text);
        labels.push({ constraint: c.id, x: (ps.x + foot.x) / 2 - w / 2, y: (ps.y + foot.y) / 2 - h / 2, w, h, text, dimension: true, driving: c.driving });
        break;
      }
      case "angle": {
        const [a1, b1] = lineEnds(s, s.lines[c.l1]).map(S);
        const [a2, b2] = lineEnds(s, s.lines[c.l2]).map(S);
        const d1 = sub(b1, a1);
        const d2 = sub(b2, a2);
        const den = cross(d1, d2);
        let at: Vec;
        if (Math.abs(den) > 1e-6) {
          const u = cross(sub(a2, a1), d2) / den;
          at = { x: a1.x + d1.x * u, y: a1.y + d1.y * u };
          // nudge the label into the angle, towards both lines' midpoints
          const m1 = { x: (a1.x + b1.x) / 2, y: (a1.y + b1.y) / 2 };
          const m2 = { x: (a2.x + b2.x) / 2, y: (a2.y + b2.y) / 2 };
          const toward = norm({ x: m1.x + m2.x - 2 * at.x, y: m1.y + m2.y - 2 * at.y });
          at = { x: at.x + toward.x * 34, y: at.y + toward.y * 34 };
        } else {
          at = { x: (a1.x + b1.x + a2.x + b2.x) / 4, y: (a1.y + b1.y + a2.y + b2.y) / 4 };
        }
        const text = dimensionText(s, c);
        const { w, h } = labelSize(text);
        labels.push({ constraint: c.id, x: at.x - w / 2, y: at.y - h / 2, w, h, text, dimension: true, driving: c.driving });
        break;
      }
    }
  }

  for (const [lineId, badges] of lineBadges) {
    const line = s.lines[lineId];
    if (!line) continue;
    const [a, b] = lineEnds(s, line).map(S);
    const dir = norm(sub(b, a));
    const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    let n = perp(dir);
    if (dot(n, sub(centroid, m)) < 0) n = { x: -n.x, y: -n.y };
    badges.forEach(({ c, text }, i) => {
      const { w, h } = labelSize(text);
      const along = (i - (badges.length - 1) / 2) * 26;
      const x = m.x + dir.x * along + n.x * 16;
      const y = m.y + dir.y * along + n.y * 16;
      labels.push({ constraint: c.id, x: x - w / 2, y: y - h / 2, w, h, text, dimension: false, driving: true });
    });
  }

  for (const [pointId, badges] of pointBadges) {
    const p = s.points[pointId];
    if (!p) continue;
    const ps = S(p);
    let x = ps.x + 9;
    badges.forEach(({ c, text }) => {
      const { w, h } = labelSize(text);
      const dimension = c.kind === "coordX" || c.kind === "coordY";
      labels.push({ constraint: c.id, x, y: ps.y - h - 6, w, h, text, dimension, driving: !isDimensional(c) || c.driving });
      x += w + 3;
    });
  }

  return { labels, strokes };
}
