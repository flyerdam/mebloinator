// Furniture that is not a cabinet: sofas (also corner sofas), coffee tables, cat trees and coffee
// machines. Each is a few numbers (width, depth, height, style, two materials) turned into parts,
// in cabinet-local coordinates: x along the width, y from the back (0) to the front, z up.
import type { Vec } from "../sketch/geometry";
import type { Cabinet, CabinetTemplate, KitchenSettings } from "./cabinets";
import { circle, ellipse, PartList, roundRect, type Part } from "./parts";

const rr = (x0: number, y0: number, x1: number, y1: number, rad: number) => roundRect({ x0, y0, x1, y1 }, rad);

export function itemParts(cab: Cabinet): Part[] {
  switch (cab.kind) {
    case "sofa":
      return sofaParts(cab);
    case "table":
      return tableParts(cab);
    case "cattree":
      return catTreeParts(cab);
    case "coffee":
      return coffeeParts(cab);
    default:
      return [];
  }
}

/** Problems with the numbers, in Polish. */
export function itemIssues(cab: Cabinet): string[] {
  const out: string[] = [];
  if (cab.kind === "sofa") {
    if (cab.width < 700 || cab.depth < 600) out.push("Kanapa ma nierealne wymiary (min. 700 × 600 mm).");
    if (cab.shape === "L" && (cab.width < cab.depth + 400 || (cab.width2 ?? cab.width) < cab.depth + 400))
      out.push(`Ramiona narożnika muszą mieć co najmniej głębokość + 400 mm (${Math.round(cab.depth + 400)} mm).`);
    if (cab.height < 500) out.push("Oparcie jest niższe niż siedzisko.");
  }
  if (cab.kind === "cattree" && cab.item?.style === "extreme" && cab.height < 1600) out.push("Drapak ekstremalny potrzebuje co najmniej 1600 mm wysokości.");
  if (cab.kind === "coffee" && cab.elevation < 300) out.push("Ekspres stoi na podłodze – ustaw wysokość na blat.");
  return out;
}

// ---- sofas ----

/** Mirror a part list left–right inside width W (corner on the right). */
function mirrorParts(parts: Part[], W: number): Part[] {
  return parts.map((p) =>
    p.poly
      ? { ...p, x: W - p.x - p.w, poly: p.poly.map((v) => ({ x: W - v.x, y: v.y })).reverse(), holes: p.holes?.map((h) => h.map((v) => ({ x: W - v.x, y: v.y })).reverse()) }
      : { ...p, x: W - p.x - p.w },
  );
}

/** Splits [a, b] into n cushions about `size` mm wide. */
function cushions(a: number, b: number, size: number): [number, number][] {
  const n = Math.max(1, Math.round((b - a) / size));
  const w = (b - a) / n;
  return Array.from({ length: n }, (_, i) => [a + i * w, a + (i + 1) * w]);
}

/**
 * Sofa: frame on legs, back, armrests, seat and back cushions. Corner sofas (shape "L") have a
 * second arm along y (`width2`), built with the corner on the left and mirrored for "right".
 */
function sofaParts(cab: Cabinet): Part[] {
  const L = new PartList();
  const W = cab.width;
  const D = cab.depth;
  const H = cab.height;
  const z0 = cab.elevation;
  const classic = cab.item?.style === "classic";
  const fabric = cab.item?.finish ?? "fabric-grey";
  const legs = cab.item?.accent ?? (classic ? "walnut" : "black-metal");
  const legH = classic ? 70 : 150;
  const aw = Math.min(classic ? 200 : 110, W / 4);
  const armH = Math.min(H, classic ? 650 : 600);
  const bd = Math.min(220, D * 0.25);
  const seat = Math.min(440, H - 60);
  const ct = 150;
  const frameTop = seat - ct;
  const cr = classic ? 60 : 30;
  const corner = cab.shape === "L";
  const W2 = corner ? (cab.width2 ?? W) : D;
  const upholstered = (name: string, poly: Vec[], z: number, h: number) => L.poly(name, "item", poly, z0 + z, h, fabric);

  if (!corner) {
    upholstered("Rama", rr(0, 0, W, D - 10, 20), legH, frameTop - legH);
    upholstered("Oparcie", rr(0, 0, W, bd, 30), legH, H - legH);
    upholstered("Podłokietnik", rr(0, 0, aw, D, cr), legH, armH - legH);
    upholstered("Podłokietnik", rr(W - aw, 0, W, D, cr), legH, armH - legH);
    for (const [a, b] of cushions(aw, W - aw, 640)) {
      upholstered("Siedzisko", rr(a + 4, bd, b - 4, D - 15, 40), frameTop, ct);
      upholstered("Poduszka oparcia", rr(a + 6, bd, b - 6, bd + 170, 60), seat, H - 40 - seat);
    }
    const xs = W > 1800 ? [60, W / 2, W - 60] : [60, W - 60];
    for (const x of xs) for (const y of [60, D - 70]) leg(L, x, y, z0, legH, classic, legs);
    return L.parts;
  }

  // Corner on the left: backs along y = 0 (main) and x = 0 (side arm).
  upholstered(
    "Rama",
    [
      { x: 0, y: 0 },
      { x: W, y: 0 },
      { x: W, y: D - 10 },
      { x: D - 10, y: D - 10 },
      { x: D - 10, y: W2 },
      { x: 0, y: W2 },
    ],
    legH,
    frameTop - legH,
  );
  upholstered("Oparcie", rr(0, 0, W, bd, 30), legH, H - legH);
  upholstered("Oparcie", rr(0, 0, bd, W2, 30), legH, H - legH);
  upholstered("Podłokietnik", rr(W - aw, 0, W, D, cr), legH, armH - legH);
  upholstered("Podłokietnik", rr(0, W2 - aw, D, W2, cr), legH, armH - legH);
  upholstered("Siedzisko narożne", rr(bd + 4, bd + 4, D - 4, D - 4, 40), frameTop, ct);
  upholstered("Poduszka oparcia", rr(bd + 4, bd, D, bd + 170, 60), seat, H - 40 - seat);
  upholstered("Poduszka oparcia", rr(bd, bd + 170, bd + 170, D, 60), seat, H - 40 - seat);
  for (const [a, b] of cushions(D, W - aw, 640)) {
    upholstered("Siedzisko", rr(a + 4, bd, b - 4, D - 15, 40), frameTop, ct);
    upholstered("Poduszka oparcia", rr(a + 6, bd, b - 6, bd + 170, 60), seat, H - 40 - seat);
  }
  for (const [a, b] of cushions(D, W2 - aw, 640)) {
    upholstered("Siedzisko", rr(bd, a + 4, D - 15, b - 4, 40), frameTop, ct);
    upholstered("Poduszka oparcia", rr(bd, a + 6, bd + 170, b - 6, 60), seat, H - 40 - seat);
  }
  for (const [x, y] of [
    [60, 60],
    [W - 60, 60],
    [W - 60, D - 70],
    [D - 70, D - 70],
    [D - 70, W2 - 60],
    [60, W2 - 60],
  ])
    leg(L, x, y, z0, legH, classic, legs);
  return cab.corner === "right" ? mirrorParts(L.parts, W) : L.parts;
}

function leg(L: PartList, x: number, y: number, z0: number, h: number, square: boolean, finish: string) {
  if (square) L.poly("Nóżka", "item", rr(x - 22, y - 22, x + 22, y + 22, 6), z0, h, finish);
  else L.cyl("Nóżka", "item", x, y, 14, z0, h, finish, 12);
}

// ---- coffee tables ----

function tableParts(cab: Cabinet): Part[] {
  const L = new PartList();
  const W = cab.width;
  const D = cab.depth;
  const H = cab.height;
  const z0 = cab.elevation;
  const top = cab.item?.finish ?? "oak";
  const frame = cab.item?.accent ?? "black-metal";
  const style = cab.item?.style ?? "rect";
  const tt = 30;
  if (style === "round") {
    L.poly("Blat", "item", ellipse(W / 2, D / 2, W / 2, D / 2), z0 + H - tt, tt, top);
    L.cyl("Kolumna", "item", W / 2, D / 2, Math.max(25, Math.min(W, D) * 0.09), z0 + 15, H - tt - 15, frame, 24);
    L.poly("Podstawa", "item", ellipse(W / 2, D / 2, W * 0.3, D * 0.3), z0, 15, frame);
    return L.parts;
  }
  if (style === "nest") {
    // A bigger tray table and a lower one tucked partly under it.
    const r1 = Math.min(D, W * 0.65) / 2;
    const r2 = Math.min(D * 0.8, W - r1 * 1.3) / 2;
    tray(L, r1, D - r1, r1, z0, H, top, frame);
    tray(L, W - r2, r2, r2, z0, H * 0.8, top, frame);
    return L.parts;
  }
  L.poly("Blat", "item", rr(0, 0, W, D, 25), z0 + H - tt, tt, top);
  for (const x of [30, W - 70]) for (const y of [30, D - 70]) L.box("Noga", "item", x, y, z0, 40, 40, H - tt, frame);
  L.poly("Półka", "item", rr(45, 45, W - 45, D - 45, 10), z0 + 120, 18, top);
  return L.parts;
}

function tray(L: PartList, cx: number, cy: number, r: number, z0: number, h: number, top: string, frame: string) {
  if (r < 60) return;
  L.poly("Blat", "item", circle(cx, cy, r, 36), z0 + h - 18, 12, top);
  L.poly("Rant", "item", circle(cx, cy, r, 36), z0 + h - 18, 30, frame, [circle(cx, cy, r - 6, 36)]);
  for (let i = 0; i < 3; i++) {
    const a = Math.PI / 2 + (i * 2 * Math.PI) / 3;
    L.cyl("Noga", "item", cx + Math.cos(a) * r * 0.82, cy + Math.sin(a) * r * 0.82, 9, z0, h - 18, frame, 10);
  }
}

// ---- cat trees ----

/**
 * Cat trees made of sisal posts, plush platforms, beds, houses, hammocks and a bridge. The layout
 * follows the size, so a resized tree stays sensible; "extreme" runs floor to ceiling.
 */
function catTreeParts(cab: Cabinet): Part[] {
  const L = new PartList();
  const W = cab.width;
  const D = cab.depth;
  const H = cab.height;
  const z0 = cab.elevation;
  const plush = cab.item?.finish ?? "fabric-light";
  const toy = cab.item?.accent ?? "fabric-terracotta";
  const style = cab.item?.style ?? "tower";
  const t = 22;
  const clampX = (cx: number, w: number) => Math.max(w / 2, Math.min(W - w / 2, cx));
  const post = (x: number, y: number, a: number, b: number, r = 45) => L.cyl("Słupek z sizalu", "item", x, y, r, z0 + a, b - a, "sisal", 20);
  const platform = (cx: number, cy: number, w: number, d: number, z: number) => L.poly("Półka", "item", rr(cx - w / 2, cy - d / 2, cx + w / 2, cy + d / 2, 40), z0 + z, t, plush);
  const bed = (cx: number, cy: number, dia: number, z: number) => {
    L.poly("Legowisko", "item", circle(cx, cy, dia / 2, 32), z0 + z, t, plush);
    L.poly("Legowisko – brzeg", "item", circle(cx, cy, dia / 2, 32), z0 + z + t, 70, plush, [circle(cx, cy, dia / 2 - 50, 32)]);
  };
  const ball = (x: number, y: number, z: number) => {
    L.box("Sznurek", "item", x - 1.5, y - 1.5, z0 + z - 160, 3, 3, 160, "black-matt");
    L.cyl("Piłeczka", "item", x, y, 30, z0 + z - 220, 60, toy, 14);
  };
  const house = (cx: number, cy: number, w: number, d: number, z: number, h: number) => {
    const x0 = cx - w / 2;
    const y0 = cy - d / 2;
    const s = 15;
    const dw = w * 0.5;
    const dh = Math.min(h * 0.65, 220);
    L.box("Domek – podłoga", "item", x0, y0, z0 + z, w, d, t, plush);
    L.box("Domek – ściana", "item", x0, y0, z0 + z + t, w, s, h, plush);
    L.box("Domek – ściana", "item", x0, y0 + s, z0 + z + t, s, d - s, h, plush);
    L.box("Domek – ściana", "item", x0 + w - s, y0 + s, z0 + z + t, s, d - s, h, plush);
    // Front wall with the entrance.
    L.box("Domek – front", "item", x0 + s, y0 + d - s, z0 + z + t, (w - dw) / 2 - s, s, h, plush);
    L.box("Domek – front", "item", x0 + (w + dw) / 2, y0 + d - s, z0 + z + t, (w - dw) / 2 - s, s, h, plush);
    L.box("Domek – front", "item", x0 + (w - dw) / 2, y0 + d - s, z0 + z + t + dh, dw, s, h - dh, plush);
    L.box("Domek – dach", "item", x0, y0, z0 + z + t + h, w, d, t, plush);
  };
  const hammock = (xa: number, xb: number, cy: number, d: number, z: number) => {
    if (xb - xa < 150) return;
    L.box("Hamak", "item", xa, cy - d / 2, z0 + z, xb - xa, d, 8, plush);
    for (const x of [xa, xb - 20]) for (const y of [cy - d / 2, cy + d / 2 - 4]) L.box("Pasek hamaka", "item", x, y, z0 + z, 20, 4, 140, "black-matt");
  };
  const bridge = (xa: number, xb: number, cy: number, d: number, z: number) => {
    for (let x = xa; x + 50 <= xb; x += 75) L.box("Kładka", "item", x, cy - d / 2, z0 + z, 50, d, 15, "oak");
    for (const y of [cy - d / 2 - 6, cy + d / 2])
      L.box("Lina", "item", xa, y, z0 + z + 8, xb - xa, 6, 6, "sisal");
  };

  L.poly("Podstawa", "item", rr(0, 0, W, D, 30), z0, t, plush);

  if (style === "small") {
    post(W / 2, D / 2, t, H - 80);
    const pw = Math.min(W * 0.85, 420);
    platform(clampX(W / 2 + W * 0.1, pw), D / 2, pw, D * 0.85, H * 0.5);
    ball(clampX(W / 2 + W * 0.1, pw) + pw / 2 - 40, D / 2, H * 0.5);
    bed(W / 2, D / 2, Math.min(W, D), H - 80);
    return L.parts;
  }

  if (style === "tower") {
    const hw = Math.min(400, W * 0.6);
    const hh = Math.min(300, H * 0.22);
    house(hw / 2, D / 2, hw, D - 20, t, hh);
    const roof = t + t + hh + t;
    const px = W - 70;
    post(px, D * 0.3, t, H * 0.62);
    post(px, D * 0.7, t, H * 0.4);
    post(hw * 0.45, D / 2, roof, H - 90);
    platform(clampX(px - 120, 320), D * 0.65, 320, D * 0.6, H * 0.4);
    ball(clampX(px - 120, 320) - 120, D * 0.65, H * 0.4);
    platform(clampX(px - 60, 300), D * 0.35, 300, D * 0.6, H * 0.62);
    bed(clampX(hw * 0.45, Math.min(W * 0.7, D)), D / 2, Math.min(W * 0.7, D), H - 90);
    return L.parts;
  }

  // Extreme: floor-to-ceiling sisal poles with a ceiling brace and something at every level.
  const n = Math.max(2, Math.min(6, Math.round(W / 450)));
  const xs = Array.from({ length: n }, (_, i) => 90 + (i * (W - 180)) / (n - 1));
  for (const x of xs) post(x, D / 2, t, H - 25, 50);
  L.poly("Rozpórka sufitowa", "item", rr(0, 0, W, D, 30), z0 + H - 25, 25, plush);
  const gap = xs[1] - xs[0];
  house((xs[0] + xs[1]) / 2, D / 2, Math.min(440, gap - 110), Math.min(D - 30, 420), t, 280);
  if (n > 2) {
    L.poly("Mata z sizalu", "item", rr(xs[n - 2] + 60, 40, xs[n - 1] - 60, D - 40, 20), z0 + t, 12, "sisal");
  }
  const pw = Math.min(420, gap + 120);
  const pd = Math.min(D - 20, 400);
  const levels: number[] = [];
  for (let z = 420; z <= H - 420; z += 330) levels.push(z);
  const pattern = ["hammock", "platform", "house", "platform", "bridge", "bed"] as const;
  levels.forEach((z, i) => {
    const kind = i === levels.length - 1 ? "bed" : pattern[i % pattern.length];
    const c = (i * 2 + 1) % n;
    const side = i % 2 ? 1 : -1;
    const cx = clampX(xs[c] + side * 170, pw);
    const cy = D / 2 + (i % 2 ? 1 : -1) * Math.max(0, (D - pd) / 2 - 5);
    switch (kind) {
      case "hammock": {
        const a = i % (n - 1);
        hammock(xs[a] + 55, xs[a + 1] - 55, D / 2, Math.min(380, D - 60), z);
        break;
      }
      case "platform":
        platform(cx, cy, pw, pd, z);
        ball(cx + side * (pw / 2 - 40), cy, z);
        break;
      case "house":
        house(cx, cy, Math.min(400, pw), pd, z, 260);
        break;
      case "bridge":
        platform(clampX(xs[0] - 60, 300), D / 2, 300, pd, z);
        platform(clampX(xs[n - 1] + 60, 300), D / 2, 300, pd, z);
        bridge(Math.max(150, xs[0] + 90), Math.min(W - 150, xs[n - 1] - 90), D / 2, Math.min(260, D - 80), z);
        break;
      case "bed": {
        const dia = Math.min(440, D - 10, pw + 20);
        bed(clampX(xs[c] + side * 170, dia), D / 2, dia, z);
        if (n > 2 && i === levels.length - 1) bed(clampX(xs[(c + 1) % n] - side * 170, 440), D / 2, Math.min(440, D - 10), z - 165);
        break;
      }
    }
  });
  return L.parts;
}

// ---- coffee machines ----

/** Coffee machines stand on the worktop: `elevation` is the worktop height. */
function coffeeParts(cab: Cabinet): Part[] {
  const L = new PartList();
  const W = cab.width;
  const D = cab.depth;
  const H = cab.height;
  const e = cab.elevation;
  const f = cab.item?.finish ?? "black-matt";
  const metal = cab.item?.accent ?? "steel";
  const style = cab.item?.style ?? "auto";
  const cup = (x: number, y: number, z: number, r = 35, h = 70) => {
    L.poly("Filiżanka", "item", circle(x, y, r, 18), z, h, "white-gloss", [circle(x, y, r - 4, 18)]);
    L.cyl("Filiżanka – dno", "item", x, y, r, z, 8, "white-gloss");
  };

  if (style === "capsule") {
    L.box("Zbiornik na wodę", "item", 12, 0, e, W - 24, 90, H * 0.85, "clear");
    L.box("Obudowa", "item", 0, 90, e, W, D - 150, H, f);
    L.box("Dźwignia", "item", W * 0.15, D - 200, e + H, W * 0.7, 150, 14, metal);
    L.box("Głowica", "item", W / 2 - 30, D - 60, e + H - 95, 60, 50, 55, f);
    L.box("Podstawka", "item", 6, D - 90, e, W - 12, 90, 22, f);
    L.box("Półka na filiżankę", "item", 12, D - 70, e + 90, W - 24, 60, 6, metal);
    cup(W / 2, D - 40, e + 96, 28, 55);
    return L.parts;
  }

  if (style === "drip") {
    const r = Math.min(W, D) * 0.34;
    const cy = D - r - 15;
    L.box("Podstawa", "item", 0, 0, e, W, D, 35, f);
    L.cyl("Płyta grzewcza", "item", W / 2, cy, r + 5, e + 35, 3, "iron", 24);
    L.box("Wieża", "item", 0, 0, e + 35, W, 110, H - 35, f);
    L.box("Pokrywa", "item", 0, 0, e + H - 90, W, D, 90, f);
    L.box("Włącznik", "item", W - 50, D - 2, e + 10, 30, 3, 15, "mark");
    const ch = Math.min(H * 0.5, H - 140);
    L.poly("Dzbanek", "item", circle(W / 2, cy, r, 28), e + 38, ch, "clear", [circle(W / 2, cy, r - 3, 28)]);
    L.cyl("Kawa", "item", W / 2, cy, r - 4, e + 39, ch * 0.45, "black-matt", 28);
    L.cyl("Pokrywka dzbanka", "item", W / 2, cy, r * 0.92, e + 38 + ch, 14, "black-matt", 28);
    L.box("Uchwyt dzbanka", "item", W / 2 + r - 8, cy - 10, e + 60, 40, 20, ch * 0.7, "black-matt");
    return L.parts;
  }

  if (style === "espresso") {
    const groups = W >= 560 ? 2 : 1;
    const zh = e + H * 0.55;
    L.box("Obudowa", "item", 0, 0, e, W, D - 160, H, f);
    L.box("Głowica", "item", 0, D - 160, zh, W, 80, e + H - zh, f);
    L.box("Tacka ociekowa", "item", 10, D - 170, e, W - 20, 160, 40, metal);
    L.box("Kratka", "item", 20, D - 160, e + 40, W - 40, 140, 2, "iron");
    for (let g = 0; g < groups; g++) {
      const gx = (W * (g + 1)) / (groups + 1);
      L.cyl("Grupa", "item", gx, D - 120, 38, zh - 50, 50, metal, 20);
      L.cyl("Kolba", "item", gx, D - 120, 42, zh - 85, 35, metal, 20);
      L.box("Rączka kolby", "item", gx - 12, D - 115, zh - 80, 24, 165, 22, "black-matt");
      L.poly("Manometr", "item", circle(gx, D - 81, 30, 20).map((p) => ({ x: p.x, y: D - 81 + (p.y - (D - 81)) * 0.1 })), zh + (e + H - zh) * 0.45, 60, "mark");
      cup(gx, D - 95, e + 42, 30, 55);
    }
    L.cyl("Dysza parowa", "item", W - 45, D - 125, 6, e + 110, zh - e - 110, metal, 10);
    if (groups > 1) L.cyl("Dysza parowa", "item", 45, D - 125, 6, e + 110, zh - e - 110, metal, 10);
    // Cup warmer rail on top, with two cups.
    for (const [x, y, w, d] of [
      [0, 0, W, 10],
      [0, D - 90, W, 10],
      [0, 0, 10, D - 80],
      [W - 10, 0, 10, D - 80],
    ])
      L.box("Reling", "item", x, y, e + H, w, d, 35, metal);
    cup(W * 0.3, (D - 80) / 2, e + H, 30, 55);
    cup(W * 0.55, (D - 80) / 2, e + H, 30, 55);
    return L.parts;
  }

  // Fully automatic bean-to-cup machine.
  L.box("Obudowa", "item", 0, 0, e, W, D - 120, H, f);
  L.box("Głowica", "item", 0, D - 120, e + H - 130, W, 120, 130, f);
  L.box("Wyświetlacz", "item", W * 0.15, D - 2, e + H - 110, W * 0.7, 2, 70, "glass");
  L.box("Wylewka", "item", W / 2 - 35, D - 95, e + H - 175, 70, 55, 45, metal);
  L.box("Tacka ociekowa", "item", 8, D - 125, e, W - 16, 120, 28, metal);
  L.box("Kratka", "item", 18, D - 115, e + 28, W - 36, 95, 2, "iron");
  L.cyl("Pojemnik na ziarna", "item", W / 2, 110, Math.min(W * 0.3, 80), e + H, 10, "iron", 24);
  cup(W / 2, D - 70, e + 30);
  return L.parts;
}

// ---- library ----

type Make = CabinetTemplate["make"];

const sofa = (name: string, width: number, depth: number, height: number, style: "modern" | "classic", finish: string, accent: string, width2?: number): Make => () => ({
  name,
  kind: "sofa",
  width,
  depth,
  height,
  elevation: 0,
  sections: [],
  worktop: false,
  item: { style, finish, accent },
  ...(width2 ? { shape: "L" as const, width2, corner: "left" as const } : {}),
});

const table = (name: string, width: number, depth: number, height: number, style: "rect" | "round" | "nest", finish: string, accent: string): Make => () => ({
  name,
  kind: "table",
  width,
  depth,
  height,
  elevation: 0,
  sections: [],
  worktop: false,
  item: { style, finish, accent },
});

const catTree = (name: string, width: number, depth: number, height: number, style: "small" | "tower" | "extreme", finish: string, accent: string): Make => () => ({
  name,
  kind: "cattree",
  width,
  depth,
  height,
  elevation: 0,
  sections: [],
  worktop: false,
  item: { style, finish, accent },
});

const coffee = (name: string, width: number, depth: number, height: number, style: "auto" | "espresso" | "capsule" | "drip", finish: string, accent = "steel"): Make => (k: KitchenSettings) => ({
  name,
  kind: "coffee",
  width,
  depth,
  height,
  elevation: k.worktopHeight,
  sections: [],
  worktop: false,
  item: { style, finish, accent },
});

export const ITEM_TEMPLATES: CabinetTemplate[] = [
  { id: "k-sofa3", name: "Sofa 3-osobowa", group: "Wypoczynek", make: sofa("Sofa 3-osobowa", 2200, 950, 820, "modern", "fabric-grey", "black-metal") },
  { id: "k-sofa2", name: "Sofa klasyczna", group: "Wypoczynek", make: sofa("Sofa 2-osobowa", 1750, 920, 850, "classic", "fabric-green", "walnut") },
  { id: "k-corner", name: "Narożnik", group: "Wypoczynek", make: sofa("Narożnik 270×170", 2700, 950, 820, "modern", "fabric-light", "black-metal", 1700) },
  { id: "k-corner-big", name: "Narożnik duży, skóra", group: "Wypoczynek", make: sofa("Narożnik 310×220", 3100, 1000, 860, "classic", "leather-cognac", "walnut", 2200) },
  { id: "k-armchair", name: "Fotel", group: "Wypoczynek", make: sofa("Fotel", 880, 860, 860, "classic", "boucle", "oak") },
  { id: "t-coffee", name: "Stolik kawowy", group: "Wypoczynek", make: table("Stolik kawowy 110×60", 1100, 600, 420, "rect", "oak", "black-metal") },
  { id: "t-coffee-round", name: "Stolik okrągły", group: "Wypoczynek", make: table("Stolik okrągły 80", 800, 800, 400, "round", "marble-white", "brass") },
  { id: "t-coffee-nest", name: "Stoliki zestaw", group: "Wypoczynek", make: table("Stoliki kawowe zestaw", 950, 620, 450, "nest", "black-matt", "brass") },
  { id: "t-side", name: "Stolik boczny", group: "Wypoczynek", make: table("Stolik boczny 45", 450, 450, 550, "round", "walnut", "black-metal") },
  { id: "c-small", name: "Drapak mały", group: "Drapaki", make: catTree("Drapak mały", 500, 400, 900, "small", "fabric-light", "fabric-terracotta") },
  { id: "c-tower", name: "Drapak wieża", group: "Drapaki", make: catTree("Drapak wieża", 650, 500, 1500, "tower", "fabric-grey", "fabric-mustard") },
  { id: "c-extreme", name: "Drapak EKSTREMALNY", group: "Drapaki", make: catTree("Drapak ekstremalny do sufitu", 1400, 600, 2600, "extreme", "boucle", "fabric-terracotta") },
  { id: "e-auto", name: "Ekspres automatyczny", group: "Ekspresy", make: coffee("Ekspres automatyczny", 250, 440, 370, "auto", "black-matt") },
  { id: "e-espresso", name: "Ekspres kolbowy", group: "Ekspresy", make: coffee("Ekspres kolbowy", 330, 420, 410, "espresso", "steel") },
  { id: "e-cafe", name: "Ekspres kawiarniany", group: "Ekspresy", make: coffee("Ekspres kawiarniany 2-grupowy", 720, 560, 480, "espresso", "red-gloss") },
  { id: "e-capsule", name: "Ekspres na kapsułki", group: "Ekspresy", make: coffee("Ekspres kapsułkowy", 140, 330, 260, "capsule", "white-gloss", "black-metal") },
  { id: "e-drip", name: "Ekspres przelewowy", group: "Ekspresy", make: coffee("Ekspres przelewowy", 220, 260, 360, "drip", "black-matt") },
];
