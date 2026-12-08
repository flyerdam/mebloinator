// Procedural, seamlessly tiling decor textures (wood, marble, granite, concrete, fabric, sisal) on a canvas.
// One tile covers MaterialDef.tile mm; wood grain runs vertically (use `rotated` for horizontal).
import { materialDef, type MaterialDef } from "../model/materials";

const SIZE = 512;

function hash(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/** Value noise on a lattice that wraps every (pu, pv) cells, so the texture tiles. */
function pnoise(u: number, v: number, pu: number, pv: number, seed: number): number {
  const x0 = Math.floor(u);
  const y0 = Math.floor(v);
  const fx = u - x0;
  const fy = v - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const w = (a: number, p: number) => ((a % p) + p) % p;
  const c = (x: number, y: number) => hash(w(x, pu), w(y, pv), seed);
  const a = c(x0, y0) + (c(x0 + 1, y0) - c(x0, y0)) * sx;
  const b = c(x0, y0 + 1) + (c(x0 + 1, y0 + 1) - c(x0, y0 + 1)) * sx;
  return a + (b - a) * sy;
}

/** Fractal noise in [0, 1] over the unit square (s, t), tiling, `pu × pv` base cells. */
function fbm(s: number, t: number, pu: number, pv: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    const f = 1 << o;
    sum += amp * pnoise(s * pu * f, t * pv * f, pu * f, pv * f, seed + o * 17);
    norm += amp;
    amp *= 0.5;
  }
  return sum / norm;
}

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const mix = (a: [number, number, number], b: [number, number, number], t: number): [number, number, number] => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const shade = (c: [number, number, number], k: number): [number, number, number] => [c[0] * k, c[1] * k, c[2] * k];

function paint(def: MaterialDef, size: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(size, size);
  const base = rgb(def.base);
  const accent = rgb(def.accent ?? def.base);
  const seed = def.id.split("").reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7) & 0xffff;
  for (let y = 0; y < size; y++) {
    const t = y / size;
    for (let x = 0; x < size; x++) {
      const s = x / size;
      let c: [number, number, number];
      switch (def.pattern) {
        case "wood": {
          // Long vertical grain: noise stretched along the board, banded into growth lines.
          const warp = fbm(s, t, 6, 2, 3, seed);
          const lines = 0.5 + 0.5 * Math.sin((s * 26 + warp * 5) * Math.PI * 2);
          const fibre = pnoise(s * 180, t * 6, 180, 6, seed + 3);
          const k = Math.pow(lines, 3) * 0.55 + fibre * 0.25 + (warp - 0.5) * 0.3;
          c = mix(base, accent, Math.max(0, Math.min(1, k)));
          break;
        }
        case "marble": {
          const turb = fbm(s, t, 3, 3, 5, seed);
          const v = Math.abs(Math.sin((s * 1 + t * 2 + turb * 3) * Math.PI * 2));
          const vein = Math.pow(1 - v, 10) * 0.85 + Math.pow(1 - v, 40) * 0.15;
          const cloud = (fbm(s, t, 4, 4, 4, seed + 9) - 0.5) * 0.08;
          c = shade(mix(base, accent, Math.min(1, vein)), 1 + cloud);
          break;
        }
        case "granite": {
          const r = hash(x, y, seed);
          const cloud = fbm(s, t, 8, 8, 3, seed);
          const grain = fbm(s, t, 64, 64, 2, seed + 5);
          c = shade(base, 0.9 + cloud * 0.15 + (grain - 0.5) * 0.2);
          if (r > 0.94) c = mix(c, accent, 0.5 + (r - 0.94) * 8);
          else if (r < 0.03) c = shade(c, 0.75);
          break;
        }
        case "concrete": {
          const cloud = fbm(s, t, 4, 4, 5, seed);
          const fine = pnoise(s * 256, t * 256, 256, 256, seed + 1);
          c = shade(mix(base, accent, Math.max(0, cloud - 0.45) * 1.2), 0.94 + fine * 0.1);
          if (hash(x, y, seed + 2) > 0.997) c = shade(c, 0.6);
          break;
        }
        case "fabric": {
          // Fine plain weave with a soft, uneven pile.
          const weave = Math.sin(s * 160 * Math.PI) * Math.sin(t * 160 * Math.PI);
          const pile = fbm(s, t, 16, 16, 3, seed);
          const k = 0.5 + weave * 0.18 + (pile - 0.5) * 0.6 + (hash(x, y, seed) - 0.5) * 0.15;
          c = mix(base, accent, Math.max(0, Math.min(1, k)));
          break;
        }
        case "rope": {
          // Sisal wound around a post: twisted strands across the stripes (vertical here, see textureCanvas).
          const turn = s * 40 + t; // whole cycles across the tile, so it still tiles
          const strand = 0.5 + 0.5 * Math.sin(turn * Math.PI * 2);
          const twist = 0.5 + 0.5 * Math.sin((turn * 3 + t * 50) * Math.PI * 2);
          const fibre = hash(x, y, seed);
          c = shade(mix(base, accent, Math.pow(1 - strand, 2) * 0.8 + twist * 0.15), 0.9 + fibre * 0.2);
          break;
        }
        default:
          c = base;
      }
      const i = (y * size + x) * 4;
      img.data[i] = Math.max(0, Math.min(255, c[0]));
      img.data[i + 1] = Math.max(0, Math.min(255, c[1]));
      img.data[i + 2] = Math.max(0, Math.min(255, c[2]));
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

const canvases = new Map<string, HTMLCanvasElement>();

/** Texture canvas for a decor (null for plain colours). `rotated` turns the grain to run horizontally. */
export function textureCanvas(id: string, rotated = false): HTMLCanvasElement | null {
  const def = materialDef(id);
  if (def.pattern === "solid") return null;
  const key = `${def.id}:${rotated}`;
  let c = canvases.get(key);
  if (!c) {
    const src = canvases.get(`${def.id}:false`) ?? paint(def, SIZE);
    canvases.set(`${def.id}:false`, src);
    if (rotated) {
      c = document.createElement("canvas");
      c.width = c.height = SIZE;
      const ctx = c.getContext("2d")!;
      ctx.translate(SIZE / 2, SIZE / 2);
      ctx.rotate(Math.PI / 2);
      ctx.drawImage(src, -SIZE / 2, -SIZE / 2);
    } else c = src;
    canvases.set(key, c);
  }
  return c;
}

const swatches = new Map<string, string>();

/** CSS background for a material swatch. */
export function swatchStyle(id: string): React.CSSProperties {
  const def = materialDef(id);
  if (def.pattern === "solid") {
    return def.metal
      ? { background: `linear-gradient(135deg, ${def.base}, #ffffff 45%, ${def.base} 60%, #6b7280)` }
      : { background: def.base };
  }
  let url = swatches.get(def.id);
  if (!url) {
    // A small crop shows the pattern at a readable scale.
    const src = textureCanvas(def.id)!;
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    c.getContext("2d")!.drawImage(src, 0, 0, SIZE / 2, SIZE / 2, 0, 0, 64, 64);
    url = c.toDataURL();
    swatches.set(def.id, url);
  }
  return { backgroundImage: `url(${url})`, backgroundSize: "cover" };
}
