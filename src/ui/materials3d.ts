// three.js materials for the decor catalogue, cached and shared between meshes.
import * as THREE from "three";
import { materialDef } from "../model/materials";
import { textureCanvas } from "./textures";

export type Grain = "v" | "h";

const cache = new Map<string, THREE.MeshStandardMaterial>();

/**
 * Material for a decor. Geometry UVs are in metres (see physicalUVs), so a texture tile of
 * `tile` mm repeats 1000 / tile times per metre. `grain` picks vertical or horizontal wood grain.
 */
export function material3d(id: string, grain: Grain = "v", highlight = false): THREE.MeshStandardMaterial {
  const key = `${id}:${grain}:${highlight}`;
  let m = cache.get(key);
  if (m) return m;
  const def = materialDef(id);
  const canvas = textureCanvas(def.id, grain === "h");
  let map: THREE.Texture | null = null;
  if (canvas) {
    map = new THREE.CanvasTexture(canvas);
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    const k = 1000 / (def.tile ?? 1000);
    map.repeat.set(k, k);
  }
  m = new THREE.MeshStandardMaterial({
    color: map ? "#ffffff" : def.base,
    map,
    roughness: def.metal ? 0.35 + (1 - def.gloss) * 0.4 : 1 - def.gloss * 0.85,
    metalness: def.metal ? 0.85 : 0,
    emissive: highlight ? new THREE.Color("#f59e0b") : new THREE.Color("#000000"),
    emissiveIntensity: highlight ? 0.28 : 0,
  });
  if (def.opacity !== undefined) {
    // Glass: see-through, and drawn after opaque things without hiding them.
    m.transparent = true;
    m.opacity = def.opacity;
    m.depthWrite = false;
    m.metalness = 0.1;
    m.roughness = 1 - def.gloss;
  }
  cache.set(key, m);
  return m;
}

const special = new Map<string, THREE.MeshStandardMaterial>();

/** Oven glass and similar fixed finishes. */
export function applianceMaterial(highlight = false): THREE.MeshStandardMaterial {
  const key = `appliance:${highlight}`;
  let m = special.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color: "#16181c",
      roughness: 0.15,
      metalness: 0.3,
      emissive: highlight ? new THREE.Color("#f59e0b") : new THREE.Color("#000000"),
      emissiveIntensity: highlight ? 0.2 : 0,
    });
    special.set(key, m);
  }
  return m;
}

let clear: THREE.MeshStandardMaterial | null = null;

/** Clear glass: display cabinet doors, carafes, water tanks. */
export function clearGlassMaterial(): THREE.MeshStandardMaterial {
  return (clear ??= new THREE.MeshStandardMaterial({ color: "#dbeafe", roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.28, depthWrite: false }));
}

let mark: THREE.MeshStandardMaterial | null = null;

/** Printed cooking-zone rings on a glass hob. */
export function markMaterial(): THREE.MeshStandardMaterial {
  return (mark ??= new THREE.MeshStandardMaterial({ color: "#9ca3af", roughness: 0.5 }));
}

/**
 * Replace a geometry's UVs with real-world ones (metres): each face is projected onto the plane
 * it mostly faces, with v running up on vertical faces so wood grain stands upright.
 */
export function physicalUVs(geo: THREE.BufferGeometry, offset: { x: number; y: number; z: number } = { x: 0, y: 0, z: 0 }) {
  const pos = geo.getAttribute("position");
  const nor = geo.getAttribute("normal");
  const uv = geo.getAttribute("uv") as THREE.BufferAttribute | undefined;
  if (!uv || !nor) return;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + offset.x;
    const y = pos.getY(i) + offset.y;
    const z = pos.getZ(i) + offset.z;
    const nx = Math.abs(nor.getX(i));
    const ny = Math.abs(nor.getY(i));
    const nz = Math.abs(nor.getZ(i));
    if (nz >= nx && nz >= ny) uv.setXY(i, x / 1000, y / 1000);
    else if (nx >= ny) uv.setXY(i, y / 1000, z / 1000);
    else uv.setXY(i, x / 1000, z / 1000);
  }
  uv.needsUpdate = true;
}
