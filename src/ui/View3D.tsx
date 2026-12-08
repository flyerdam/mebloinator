import { Edges, Grid, OrbitControls } from "@react-three/drei";
import { Canvas, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { Vec } from "../sketch/geometry";
import { useEditor } from "../sketch/store";
import { useRoomGeometry } from "../model/useRoomGeometry";
import type { OpeningGeometry } from "../model/walls";
import { add, scale } from "../sketch/geometry";
import { cabinetParts, cabinetPose, cabinetTop, footprint, toPlan, type Cabinet, type KitchenSettings, type Part, type Pose } from "../model/cabinets";
import { applianceMaterial, clearGlassMaterial, markMaterial, material3d, physicalUVs } from "./materials3d";
import { EMPTY_SELECTION } from "../sketch/actions";
import { materialDef } from "../model/materials";

// Plan coordinates are millimetres with Y up on paper. In 3D we use metres with Y up in space:
// plan (x, y) → world (x, 0, -y), so the plan seen from above matches the 2D view.
const MM = 0.001;

function shapeOf(poly: Vec[], holes?: Vec[][]): THREE.Shape {
  const shape = new THREE.Shape();
  poly.forEach((p, i) => (i ? shape.lineTo(p.x, p.y) : shape.moveTo(p.x, p.y)));
  shape.closePath();
  for (const hole of holes ?? []) {
    const path = new THREE.Path();
    hole.forEach((p, i) => (i ? path.lineTo(p.x, p.y) : path.moveTo(p.x, p.y)));
    path.closePath();
    shape.holes.push(path);
  }
  return shape;
}

/** A vertical prism: plan footprint extruded from `bottom` to `top` (mm above the floor). */
function Prism({
  footprint,
  bottom,
  top,
  color,
  edges = true,
  transparent = false,
  opacity = 1,
}: {
  footprint: Vec[];
  bottom: number;
  top: number;
  color: string;
  edges?: boolean;
  transparent?: boolean;
  opacity?: number;
}) {
  const depth = top - bottom;
  const geometry = useMemo(
    () => (depth > 0.5 ? new THREE.ExtrudeGeometry(shapeOf(footprint), { depth, bevelEnabled: false }) : null),
    [footprint, depth],
  );
  useEffect(() => () => geometry?.dispose(), [geometry]);
  if (!geometry) return null;
  return (
    <mesh geometry={geometry} position={[0, 0, bottom]} castShadow={!transparent} receiveShadow>
      <meshStandardMaterial color={color} roughness={transparent ? 0.1 : 0.9} transparent={transparent} opacity={opacity} />
      {edges && <Edges threshold={20} color="#9aa3ad" />}
    </mesh>
  );
}

/** Thin strip along the opening, between two offsets across the wall. */
function strip(og: OpeningGeometry, from: number, to: number): Vec[] {
  return [add(og.a, scale(og.normal, from)), add(og.b, scale(og.normal, from)), add(og.b, scale(og.normal, to)), add(og.a, scale(og.normal, to))];
}

function Opening3D({ og, wallHeight, wallColor }: { og: OpeningGeometry; wallHeight: number; wallColor: string }) {
  const o = og.opening;
  const head = Math.min(o.sill + o.height, wallHeight);
  const mid = (og.lo + og.hi) / 2;
  return (
    <group>
      {o.sill > 0 && <Prism footprint={og.footprint} bottom={0} top={Math.min(o.sill, wallHeight)} color={wallColor} />}
      {head < wallHeight && <Prism footprint={og.footprint} bottom={head} top={wallHeight} color={wallColor} />}
      {o.kind === "window" && o.sill < wallHeight && (
        <>
          <Prism footprint={strip(og, mid - 35, mid + 35)} bottom={o.sill} top={o.sill + 50} color="#fafafa" />
          <Prism footprint={strip(og, mid - 35, mid + 35)} bottom={head - 50} top={head} color="#fafafa" />
          <Prism footprint={strip(og, mid - 6, mid + 6)} bottom={o.sill + 50} top={head - 50} color="#9fc6e8" transparent opacity={0.35} edges={false} />
        </>
      )}
      {o.kind === "door" && (
        // Closed door leaf, flush with the face the door opens to.
        <Prism
          footprint={strip(og, (o.swing ?? 1) > 0 ? og.hi - 40 : og.lo, (o.swing ?? 1) > 0 ? og.hi : og.lo + 40)}
          bottom={5}
          top={head - 5}
          color="#c9a27a"
        />
      )}
    </group>
  );
}

/** Glass lets light through, so it casts no shadow. */
const seeThrough = (part: Part, c: Cabinet) => part.finish === "clear" || materialDef(part.finish ?? (part.role === "item" ? c.item?.finish : undefined)).opacity !== undefined;

/** Which decor and grain direction a part gets. */
function partMaterial(part: Part, c: Cabinet, k: KitchenSettings, highlight: boolean): THREE.Material {
  const m = k.materials;
  const { role, finish } = part;
  if (finish === "glass") return applianceMaterial(highlight);
  if (finish === "clear") return clearGlassMaterial();
  if (finish === "mark") return markMaterial();
  if (finish === "iron") return material3d("black-metal");
  if (finish) return material3d(finish, role === "front" ? "v" : "h", highlight && role !== "handle");
  switch (role) {
    case "front":
      return material3d(c.frontMaterial ?? m.front, "v", highlight);
    case "item":
      return material3d(c.item?.finish ?? m.front, "h", highlight);
    case "worktop":
      return material3d(m.worktop, "h", highlight);
    case "plinth":
      return material3d(m.plinth, "h");
    case "handle":
      return material3d(m.handle);
    case "appliance":
      return applianceMaterial(highlight);
    default:
      return material3d(m.carcass, "v");
  }
}

/** Mirror-safe: swap two corners of every triangle (non-indexed geometry) to flip the winding. */
function flipWinding(geo: THREE.BufferGeometry) {
  for (const name of ["position", "normal", "uv"]) {
    const a = geo.getAttribute(name) as THREE.BufferAttribute | undefined;
    if (!a) continue;
    for (let i = 0; i + 2 < a.count; i += 3) {
      for (let j = 0; j < a.itemSize; j++) {
        const t = a.getComponent(i + 1, j);
        a.setComponent(i + 1, j, a.getComponent(i + 2, j));
        a.setComponent(i + 2, j, t);
      }
    }
    a.needsUpdate = true;
  }
}

interface PartMesh {
  part: Part;
  geo: THREE.BufferGeometry;
  position: [number, number, number];
  rotation: number;
}

/** A cabinet built from its panels; click selects it. */
function Cabinet3D({ c, pose, k, selected }: { c: Cabinet; pose: Pose; k: KitchenSettings; selected: boolean }) {
  const meshes = useMemo<PartMesh[]>(() => {
    const angle = Math.atan2(pose.u.y, pose.u.x);
    // Cabinet-local → plan: columns u and f (a mirror, since f is u's right-hand normal).
    const toPlanMatrix = new THREE.Matrix4().set(pose.u.x, pose.f.x, 0, pose.o.x, pose.u.y, pose.f.y, 0, pose.o.y, 0, 0, 1, 0, 0, 0, 0, 1);
    const mirror = pose.u.x * pose.f.y - pose.u.y * pose.f.x < 0;
    return cabinetParts(c, k).map((part) => {
      if (part.poly) {
        // Built in local coordinates so UVs (and wood grain) follow the cabinet, then moved onto the plan.
        const geo = new THREE.ExtrudeGeometry(shapeOf(part.poly, part.holes), { depth: part.h, bevelEnabled: false });
        geo.translate(0, 0, part.z);
        physicalUVs(geo);
        geo.applyMatrix4(toPlanMatrix);
        if (mirror) flipWinding(geo);
        return { part, geo, position: [0, 0, 0], rotation: 0 };
      }
      const geo = new THREE.BoxGeometry(part.w, part.d, part.h);
      physicalUVs(geo, { x: part.x + part.w / 2, y: part.y + part.d / 2, z: part.z + part.h / 2 });
      const at = toPlan(pose, part.x + part.w / 2, part.y + part.d / 2);
      return { part, geo, position: [at.x, at.y, part.z + part.h / 2], rotation: angle };
    });
    // Furniture edits clone every cabinet, so compare by content, not identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(c), JSON.stringify(k), pose.o.x, pose.o.y, pose.u.x, pose.u.y, pose.f.x, pose.f.y]);
  useEffect(() => () => meshes.forEach((m) => m.geo.dispose()), [meshes]);
  return (
    <group
      onClick={(e) => {
        if (e.delta > 4) return; // that was an orbit drag
        e.stopPropagation();
        useEditor.getState().select({ ...EMPTY_SELECTION, cabinets: [c.id] });
      }}
    >
      {meshes.map(({ part, geo, position, rotation }, i) => (
        <mesh key={i} geometry={geo} position={position} rotation={[0, 0, rotation]} material={partMaterial(part, c, k, selected)} castShadow={!seeThrough(part, c)} receiveShadow>
          {(part.role === "front" || part.role === "worktop") && <Edges threshold={20} color={selected ? "#d97706" : "#8f877c"} lineWidth={0.6} />}
        </mesh>
      ))}
    </group>
  );
}

function Floor({ poly }: { poly: Vec[] }) {
  const geometry = useMemo(() => new THREE.ShapeGeometry(shapeOf(poly)), [poly]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh geometry={geometry} receiveShadow position={[0, 0, 1]}>
      <meshStandardMaterial color="#d9c4a3" roughness={0.8} />
    </mesh>
  );
}

/** Soft studio reflections, so metal (steel, aluminium) does not render black. */
function StudioEnvironment() {
  const { gl, scene } = useThree();
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    scene.environmentIntensity = 0.45;
    return () => {
      scene.environment = null;
      env.dispose();
      pmrem.dispose();
    };
  }, [gl, scene]);
  return null;
}

interface Bounds {
  center: THREE.Vector3;
  size: number;
  /** Look from this side (horizontal unit vector in world space), e.g. in front of cabinets. */
  from?: THREE.Vector3;
}

/** Frames the room whenever a project is loaded or the user asks for it. */
function CameraFit({ bounds, request }: { bounds: Bounds; request: number }) {
  const { camera, controls, size } = useThree();
  const latest = useRef({ bounds, size });
  latest.current = { bounds, size };
  useEffect(() => {
    const { bounds: b, size: s } = latest.current;
    const cam = camera as THREE.PerspectiveCamera;
    // Distance that fits the room in both the vertical and the horizontal field of view.
    const vfov = THREE.MathUtils.degToRad(cam.fov);
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * (s.width / Math.max(s.height, 1)));
    // Generous margin: wall tops are closer to the camera and look bigger in perspective.
    const extent = Math.max(b.size, 0.8) * 1.8;
    const distance = Math.max(extent / (2 * Math.tan(hfov / 2)), extent / (2 * Math.tan(vfov / 2)));
    // Look down at ~55°, from the front-right, like an architect's model on a table.
    const elevation = THREE.MathUtils.degToRad(b.from ? 25 : 55);
    const azimuth = b.from ? Math.atan2(b.from.x, b.from.z) + THREE.MathUtils.degToRad(20) : THREE.MathUtils.degToRad(25);
    const horizontal = distance * Math.cos(elevation);
    cam.position.set(
      b.center.x + horizontal * Math.sin(azimuth),
      b.center.y + distance * Math.sin(elevation),
      b.center.z + horizontal * Math.cos(azimuth),
    );
    const oc = controls as unknown as OrbitControlsImpl | null;
    if (oc) {
      oc.target.copy(b.center);
      oc.update();
    } else cam.lookAt(b.center);
  }, [request, camera, controls]);
  return null;
}

export function View3D() {
  const room = useRoomGeometry();
  const settings = useEditor((s) => s.settings);
  const selectedLines = useEditor((s) => s.selection.lines);
  const selectedCabinets = useEditor((s) => s.selection.cabinets);
  const furniture = useEditor((s) => s.furniture);
  const sketch = useEditor((s) => s.sketch);
  const fitRequest = useEditor((s) => s.fitRequest);
  const [cutaway, setCutaway] = useState(false);
  const [localFit, setLocalFit] = useState(0);

  // Poses are memoised so cabinet meshes are only rebuilt when something about them changes.
  const poses = useMemo(() => {
    const out = new Map<string, Pose>();
    for (const c of Object.values(furniture.cabinets)) out.set(c.id, cabinetPose(c, sketch, room));
    return out;
  }, [furniture, sketch, room]);

  const focus = useMemo<Bounds | null>(() => {
    // With cabinets selected, "Wyśrodkuj" frames them instead of the whole room.
    const chosen = selectedCabinets.map((id) => furniture.cabinets[id]).filter((c) => !!c);
    if (chosen.length) {
      const pts = chosen.flatMap((c) => footprint(c, cabinetPose(c, sketch, room), 40));
      const xs = pts.map((p) => p.x);
      const ys = pts.map((p) => p.y);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      const top = Math.max(...chosen.map((c) => cabinetTop(c, furniture.kitchen)));
      const f = chosen.reduce((acc, c) => {
        const pose = cabinetPose(c, sketch, room);
        return { x: acc.x + pose.f.x, y: acc.y + pose.f.y };
      }, { x: 0, y: 0 });
      const fl = Math.hypot(f.x, f.y);
      return {
        from: fl > 1e-6 ? new THREE.Vector3(f.x / fl, 0, -f.y / fl) : undefined,
        center: new THREE.Vector3(((x0 + x1) / 2) * MM, (top / 2) * MM, (-(y0 + y1) / 2) * MM),
        size: Math.max(x1 - x0, y1 - y0, top) * MM * 0.6,
      };
    }
    return null;
  }, [room, selectedCabinets, furniture, sketch]);

  const bounds = useMemo<Bounds>(() => {
    const pts = room.runs.flatMap((w) => w.footprint);
    if (!pts.length) return { center: new THREE.Vector3(2, 0, -1.5), size: 6 };
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    return {
      center: new THREE.Vector3(((x0 + x1) / 2) * MM, 0, (-(y0 + y1) / 2) * MM),
      size: Math.max(x1 - x0, y1 - y0) * MM,
    };
  }, [room]);

  const wallHeight = cutaway ? Math.min(1000, settings.height) : settings.height;
  const wallColor = (line: string, kind: string) => (selectedLines.includes(line) ? "#f6c453" : kind === "exterior" ? "#f3f1ec" : "#f7f6f2");
  const shadowExtent = Math.max(bounds.size, 4);

  return (
    <div className="view3d">
      <Canvas shadows camera={{ fov: 45, near: 0.05, far: 500, position: [6, 6, 6] }} gl={{ antialias: true }}>
        <color attach="background" args={["#e9edf2"]} />
        <StudioEnvironment />
        <hemisphereLight args={["#ffffff", "#b9b2a6", 0.7]} />
        <directionalLight
          position={[bounds.center.x + shadowExtent * 0.6, shadowExtent * 1.6, bounds.center.z + shadowExtent * 0.9]}
          intensity={1.6}
          castShadow
          shadow-mapSize={[2048, 2048]}
          shadow-bias={-0.0005}
          shadow-camera-left={-shadowExtent}
          shadow-camera-right={shadowExtent}
          shadow-camera-top={shadowExtent}
          shadow-camera-bottom={-shadowExtent}
          shadow-camera-far={shadowExtent * 5}
        >
          <object3D attach="target" position={bounds.center} />
        </directionalLight>

        <group rotation={[-Math.PI / 2, 0, 0]} scale={MM}>
          {room.floors.map((f, i) => (
            <Floor key={i} poly={f} />
          ))}
          {room.solids.map((w) => (
            <Prism key={w.key} footprint={w.footprint} bottom={0} top={wallHeight} color={wallColor(w.line, w.kind)} />
          ))}
          {room.openings.map((og) => (
            <Opening3D key={og.opening.id} og={og} wallHeight={wallHeight} wallColor={wallColor(og.opening.line, "exterior")} />
          ))}
          {Object.values(furniture.cabinets).map((c) => (
            <Cabinet3D key={c.id} c={c} pose={poses.get(c.id)!} k={furniture.kitchen} selected={selectedCabinets.includes(c.id)} />
          ))}
        </group>

        <Grid
          position={[0, -0.002, 0]}
          infiniteGrid
          cellSize={0.1}
          sectionSize={1}
          cellColor="#d3d9e0"
          sectionColor="#b4bec9"
          fadeDistance={40}
        />
        <OrbitControls makeDefault maxPolarAngle={Math.PI / 2 - 0.02} />
        <CameraFit bounds={focus ?? bounds} request={fitRequest + localFit} />
      </Canvas>
      <div className="view3d-tools">
        <button className={cutaway ? "active" : ""} onClick={() => setCutaway((c) => !c)} title="Obniża ściany do 1 m, żeby zajrzeć do środka">
          Ściany obniżone
        </button>
        <button onClick={() => setLocalFit((n) => n + 1)}>Wyśrodkuj</button>
      </div>
      <div className="canvas-info">Lewy przycisk: obrót · prawy: przesuwanie · kółko: przybliżanie</div>
    </div>
  );
}
