import { Edges, Grid, OrbitControls } from "@react-three/drei";
import { Canvas, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import type { Vec } from "../sketch/geometry";
import { useEditor } from "../sketch/store";
import { useRoomGeometry } from "../model/useRoomGeometry";
import type { WallSolid } from "../model/walls";

// Plan coordinates are millimetres with Y up on paper. In 3D we use metres with Y up in space:
// plan (x, y) → world (x, 0, -y), so the plan seen from above matches the 2D view.
const MM = 0.001;

function shapeOf(poly: Vec[]): THREE.Shape {
  const shape = new THREE.Shape();
  poly.forEach((p, i) => (i ? shape.lineTo(p.x, p.y) : shape.moveTo(p.x, p.y)));
  shape.closePath();
  return shape;
}

function Wall({ wall, height, selected }: { wall: WallSolid; height: number; selected: boolean }) {
  const geometry = useMemo(() => new THREE.ExtrudeGeometry(shapeOf(wall.footprint), { depth: height, bevelEnabled: false }), [wall.footprint, height]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh geometry={geometry} castShadow receiveShadow>
      <meshStandardMaterial color={selected ? "#f6c453" : wall.kind === "exterior" ? "#f3f1ec" : "#f7f6f2"} roughness={0.9} />
      <Edges threshold={20} color="#9aa3ad" />
    </mesh>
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

interface Bounds {
  center: THREE.Vector3;
  size: number;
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
    const extent = Math.max(b.size, 3) * 1.8;
    const distance = Math.max(extent / (2 * Math.tan(hfov / 2)), extent / (2 * Math.tan(vfov / 2)));
    // Look down at ~55°, from the front-right, like an architect's model on a table.
    const elevation = THREE.MathUtils.degToRad(55);
    const azimuth = THREE.MathUtils.degToRad(25);
    const horizontal = distance * Math.cos(elevation);
    cam.position.set(
      b.center.x + horizontal * Math.sin(azimuth),
      distance * Math.sin(elevation),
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
  const fitRequest = useEditor((s) => s.fitRequest);
  const [cutaway, setCutaway] = useState(false);
  const [localFit, setLocalFit] = useState(0);

  const bounds = useMemo<Bounds>(() => {
    const pts = room.walls.flatMap((w) => w.footprint);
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
  const shadowExtent = Math.max(bounds.size, 4);

  return (
    <div className="view3d">
      <Canvas shadows camera={{ fov: 45, near: 0.05, far: 500, position: [6, 6, 6] }} gl={{ antialias: true }}>
        <color attach="background" args={["#e9edf2"]} />
        <hemisphereLight args={["#ffffff", "#b9b2a6", 0.9]} />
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
          {room.walls.map((w) => (
            <Wall key={w.line} wall={w} height={wallHeight} selected={selectedLines.includes(w.line)} />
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
        <CameraFit bounds={bounds} request={fitRequest + localFit} />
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
