import { useEffect, useState } from "react";
import {
  applianceFaces,
  CABINET_TEMPLATES,
  FREEZER_LABELS,
  HOB_LABELS,
  HOB_WIDTHS,
  HOOD_LABELS,
  DISHWASHER,
  hasDishwasher,
  isAppliance,
  isBuiltIn,
  isItem,
  isTurnable,
  cabinetParts,
  DEFAULT_KITCHEN,
  freeMount,
  ITEM_STYLES,
  sectionColumns,
  type FreeMount,
  type ItemKind,
  slatPositions,
  SINK_DEFAULT_WIDTH,
  SINK_LABELS,
  KIND_LABELS,
  SECTION_LABELS,
  cabinetIssues,
  cabinetTop,
  carcass,
  elevationFronts,
  isCorner,
  sectionHeights,
  type Cabinet,
  type CabinetKind,
  type CabinetShape,
  type CabinetTemplate,
  type FreezerLayout,
  type FrontSection,
  type HobType,
  type HoodStyle,
  type KitchenSettings,
  type SectionType,
  type SinkType,
} from "../model/cabinets";
import { lineLength } from "../sketch/geometry";
import { useEditor } from "../sketch/store";
import { BED_FRAMES, BEDDING, COFFEE_FINISHES, DESK_TOPS, FABRICS, LEG_FINISHES, PLUSH, TABLE_TOPS, TV_FINISHES } from "../model/materials";
import { bedFrame, bedMattress, tvInches, tvWidth } from "../model/items";
import { APPLIANCE_FINISHES, SLAT_FINISHES, SINK_FINISHES, CUSTOM_COLOR_SLOTS, materialDef, SLOT_CHOICES, SLOT_LABELS, type MaterialSlot } from "../model/materials";
import { MaterialPicker } from "./MaterialPicker";
import { NumberField } from "./NumberField";

const GROUPS: { group: CabinetTemplate["group"]; label: string }[] = [
  { group: "Dolne", label: "Szafki dolne" },
  { group: "Górne", label: "Szafki górne" },
  { group: "Słupki", label: "Słupki" },
  { group: "AGD", label: "AGD i okapy" },
  { group: "Ekspresy", label: "Ekspresy do kawy" },
  { group: "Salon", label: "Szafki RTV i witryny" },
  { group: "RTV", label: "Telewizory" },
  { group: "Wypoczynek", label: "Kanapy, narożniki, stoliki" },
  { group: "Sypialnia", label: "Łóżka" },
  { group: "Biuro", label: "Biurka" },
  { group: "Lamele", label: "Ścianki z lamel" },
  { group: "Drapaki", label: "Drapaki dla kota" },
];

const COLLAPSED_KEY = "mebloinator.libraryCollapsed";

/** Which library groups are folded, remembered between visits. */
function useCollapsed() {
  const [collapsed, setCollapsed] = useState<string[]>(() => {
    try {
      const v = JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? "[]");
      return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
    } catch {
      return [];
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(COLLAPSED_KEY, JSON.stringify(collapsed));
    } catch {
      // best effort
    }
  }, [collapsed]);
  const toggle = (g: string) => setCollapsed((c) => (c.includes(g) ? c.filter((x) => x !== g) : [...c, g]));
  return { collapsed, toggle, setCollapsed };
}

/** The "Meble" tab: every piece of furniture, pick one and click on the plan. */
export function FurnitureLibrary() {
  const placing = useEditor((s) => s.placing);
  const tool = useEditor((s) => s.tool);
  const kitchen = useEditor((s) => s.furniture.kitchen);
  const { collapsed, toggle, setCollapsed } = useCollapsed();
  const allClosed = GROUPS.every((g) => collapsed.includes(g.group));
  return (
    <div className="library">
      <div className="library-tools">
        <button className="link" onClick={() => setCollapsed(allClosed ? [] : GROUPS.map((g) => g.group))}>
          {allClosed ? "Rozwiń wszystkie" : "Zwiń wszystkie"}
        </button>
      </div>
      {GROUPS.map((g) => {
        const items = CABINET_TEMPLATES.filter((t) => t.group === g.group);
        const open = !collapsed.includes(g.group);
        const holdsActive = tool === "cabinet" && items.some((t) => t.id === placing?.id);
        return (
        <section key={g.group} className={open ? "open" : "closed"}>
          <button className={`group-head ${holdsActive ? "holds-active" : ""}`} aria-expanded={open} onClick={() => toggle(g.group)}>
            <span className="chev">{open ? "▾" : "▸"}</span>
            {g.label}
            <span className="count">{items.length}</span>
          </button>
          {open && (
          <div className="library-grid">
            {items.map((t) => {
              const proto = { ...t.make(kitchen), id: t.id, place: { x: 0, y: 0, angle: 0 } } as Cabinet;
              const active = placing?.id === t.id && tool === "cabinet";
              return (
                <button
                  key={t.id}
                  className={`library-item ${active ? "active" : ""}`}
                  title={`${t.name} – kliknij, potem kliknij na rzucie przy ścianie (Shift: wstawiaj kolejne)`}
                  onClick={() => (active ? useEditor.getState().setTool("select") : useEditor.getState().startPlacing(t))}
                >
                  <FrontPreview cab={proto} k={kitchen} height={proto.height >= 1000 ? 86 : 62} compact />
                  <span>{t.name}</span>
                  <em>{Math.round(proto.width / 10)} cm</em>
                </button>
              );
            })}
          </div>
          )}
        </section>
        );
      })}
    </div>
  );
}

const FRONT_FILL: Record<SectionType, string> = { door: "#f8fafc", drawer: "#f8fafc", flap: "#f8fafc", open: "none", oven: "#1f2937", microwave: "#1f2937", dishwasher: "#f8fafc" };

/** Front elevation of a cabinet: carcass, plinth, worktop, fronts with opening marks and handles. */
export function FrontPreview({
  cab,
  k,
  height,
  compact = false,
  selected,
  onSection,
}: {
  cab: Cabinet;
  k: KitchenSettings;
  height: number;
  compact?: boolean;
  selected?: number;
  onSection?: (i: number) => void;
}) {
  if (cab.kind === "hood") return <HoodElevation cab={cab} height={height} />;
  if (cab.kind === "slats") return <SlatsElevation cab={cab} height={height} />;
  if (isAppliance(cab)) return <ApplianceElevation cab={cab} height={height} compact={compact} />;
  if (isItem(cab)) return <ItemElevation cab={cab} height={height} compact={compact} />;
  const { z0, h } = carcass(cab, k);
  const zTop = cabinetTop(cab, k);
  const mount = cab.kind === "free" ? freeMount(cab) : null;
  const zBottom = cab.kind === "wall" || mount === "hang" ? z0 : 0;
  const over = cab.kind === "base" && cab.worktop ? 12 : 0;
  const pad = compact ? 3 : 8;
  // Corner units: the front runs unfolded side by side.
  const elevation = elevationFronts(cab, k);
  const W = isCorner(cab) ? elevation.width : cab.width;
  // Long low units (TV benches) are limited by the width they may take.
  const scale = Math.min((height - 2 * pad) / Math.max(zTop - zBottom, 1), (compact ? 110 : 270) / Math.max(W + 2 * over, 1));
  const width = Math.max(30, (W + 2 * over) * scale + 2 * pad);
  const X = (x: number) => pad + (x + over) * scale;
  const Y = (z: number) => height - pad - (z - zBottom) * scale;
  const fronts = elevation.rects;
  const frontColor = materialDef(cab.frontMaterial ?? k.materials.front).base;
  const fill = (t: SectionType) => (t === "open" ? "none" : isBuiltIn(t) ? FRONT_FILL.oven : frontColor);
  const dark = (hex: string) => parseInt(hex.slice(1, 3), 16) + parseInt(hex.slice(3, 5), 16) + parseInt(hex.slice(5, 7), 16) < 300;
  const heights = sectionHeights(cab.sections, h);
  const bands: { i: number; z: number; h: number }[] = [];
  let z = z0;
  heights.forEach((hh, i) => {
    bands.push({ i, z, h: hh });
    z += hh;
  });
  return (
    <svg width={width} height={height} className="front-preview">
      {cab.kind !== "wall" && z0 > 0 && (!mount || mount === "plinth") && (
        <rect x={X(0)} y={Y(z0)} width={W * scale} height={z0 * scale} fill={materialDef(mount ? cab.item?.finish : k.materials.plinth).base} stroke="#475569" strokeWidth={0.5} />
      )}
      {mount === "legs" &&
        (W > 1400 ? [30, W / 2 - 15, W - 60] : [30, W - 60]).map((x) => (
          <rect key={x} x={X(x)} y={Y(z0)} width={Math.max(1, 30 * scale)} height={z0 * scale} fill={materialDef(cab.item?.accent ?? "black-metal").base} />
        ))}
      <rect x={X(0)} y={Y(z0 + h)} width={W * scale} height={h * scale} fill={mount ? materialDef(cab.item?.finish).base : "#e7e5e4"} stroke="#78716c" strokeWidth={0.8} />
      {cab.sections.map((s, i) => {
        const cols = sectionColumns(s);
        if (s.type !== "open" || cols < 2 || isCorner(cab)) return null;
        const b = bands[i];
        return Array.from({ length: cols - 1 }, (_, j) => (
          <line key={`c${i}-${j}`} x1={X(((j + 1) * W) / cols)} x2={X(((j + 1) * W) / cols)} y1={Y(b.z)} y2={Y(b.z + b.h)} stroke="#78716c" strokeWidth={1.2} />
        ));
      })}
      {cab.kind === "base" && cab.worktop && (
        <rect x={X(-over)} y={Y(zTop)} width={(W + 2 * over) * scale} height={k.worktopThickness * scale} fill={materialDef(k.materials.worktop).base} stroke="#57534e" strokeWidth={0.5} />
      )}
      {cab.sections.map((s, i) => {
        if (s.type !== "open") return null;
        const b = bands[i];
        const n = Math.max(0, s.shelves ?? 0);
        return Array.from({ length: n }, (_, j) => {
          const zz = b.z + (b.h * (j + 1)) / (n + 1);
          return <line key={`${i}-${j}`} x1={X(k.board)} x2={X(W - k.board)} y1={Y(zz)} y2={Y(zz)} stroke="#78716c" strokeWidth={1.2} />;
        });
      })}
      {fronts.map((f, i) => {
        const x0 = X(f.x);
        const x1 = X(f.x + f.w);
        const y0 = Y(f.z + f.h);
        const y1 = Y(f.z);
        const marks: React.ReactNode[] = [];
        // Opening marks: lines from the handle side to the hinge side, as on joinery drawings.
        if (!compact && f.type === "door" && (f.handle === "left" || f.handle === "right")) {
          const hx = f.handle === "left" ? x1 : x0;
          const ox = f.handle === "left" ? x0 : x1;
          marks.push(<path key="m" d={`M${ox},${y0}L${hx},${(y0 + y1) / 2}L${ox},${y1}`} fill="none" stroke="#94a3b8" strokeWidth={0.8} strokeDasharray="3 2" />);
        }
        if (!compact && f.type === "flap") marks.push(<path key="m" d={`M${x0},${y1}L${(x0 + x1) / 2},${y0}L${x1},${y1}`} fill="none" stroke="#94a3b8" strokeWidth={0.8} strokeDasharray="3 2" />);
        const hl = Math.min(14, (x1 - x0) * 0.4);
        const vl = Math.min(14, (y1 - y0) * 0.4);
        if (k.handle === "none" && f.type !== "oven") {
          // handle-less fronts
        } else if (f.handle === "top" || f.handle === "bottom") {
          const hy = f.handle === "top" ? y0 + Math.min(5, (y1 - y0) / 4) : y1 - Math.min(5, (y1 - y0) / 4);
          marks.push(<line key="h" x1={(x0 + x1) / 2 - hl / 2} x2={(x0 + x1) / 2 + hl / 2} y1={hy} y2={hy} stroke={f.type === "oven" || dark(frontColor) ? "#d1d5db" : "#334155"} strokeWidth={1.6} strokeLinecap="round" />);
        } else if (f.handle === "left" || f.handle === "right") {
          const hx = f.handle === "left" ? x0 + 4 : x1 - 4;
          const hy = cab.kind === "wall" ? y1 - 4 - vl : cab.kind === "base" ? y0 + 4 : (y0 + y1) / 2 - vl / 2;
          marks.push(<line key="h" x1={hx} x2={hx} y1={hy} y2={hy + vl} stroke={dark(frontColor) ? "#d1d5db" : "#334155"} strokeWidth={1.6} strokeLinecap="round" />);
        }
        if (f.type === "microwave") {
          const cw = Math.min(140 * scale, (x1 - x0) * 0.28);
          marks.push(<rect key="g" x={x0 + 4} y={y0 + 4} width={Math.max(0, x1 - x0 - cw - 8)} height={Math.max(0, y1 - y0 - 8)} fill="#374151" rx={2} />);
          marks.push(<rect key="p" x={x1 - cw} y={y0 + 2} width={Math.max(0, cw - 2)} height={Math.max(0, y1 - y0 - 4)} fill="#9ca3af" />);
        }
        if (f.type === "oven" && !compact)
          marks.push(<rect key="g" x={x0 + 6} y={y0 + 14} width={Math.max(0, x1 - x0 - 12)} height={Math.max(0, y1 - y0 - 22)} fill="#374151" rx={2} />);
        if (f.glass) {
          const fw = Math.min(60 * scale, (x1 - x0) / 4, (y1 - y0) / 4);
          marks.unshift(<rect key="gl" x={x0 + fw} y={y0 + fw} width={Math.max(0, x1 - x0 - 2 * fw)} height={Math.max(0, y1 - y0 - 2 * fw)} fill="#dbeafe" stroke="#94a3b8" strokeWidth={0.6} />);
        }
        return (
          <g key={i}>
            <rect
              x={x0}
              y={y0}
              width={Math.max(0, x1 - x0)}
              height={Math.max(0, y1 - y0)}
              fill={fill(f.type)}
              stroke={selected === f.section ? "#d97706" : "#475569"}
              strokeWidth={selected === f.section ? 2 : 1}
            />
            {marks}
          </g>
        );
      })}
      {onSection &&
        bands.map((b) => (
          <rect
            key={b.i}
            x={X(0)}
            y={Y(b.z + b.h)}
            width={W * scale}
            height={Math.max(0, b.h * scale)}
            fill={selected === b.i ? "rgba(245,158,11,0.12)" : "transparent"}
            style={{ cursor: "pointer" }}
            onClick={() => onSection(b.i)}
          />
        ))}
    </svg>
  );
}

/** Front view of a hood: canopy and chimney. */
function HoodElevation({ cab, height }: { cab: Cabinet; height: number }) {
  const pad = 4;
  const style = cab.appliance?.hood ?? "chimney";
  const H = style === "slim" ? Math.min(cab.height, 180) : cab.height;
  const scale = Math.min((height - 2 * pad) / H, 70 / cab.width);
  const width = cab.width * scale + 2 * pad;
  const finish = materialDef(cab.appliance?.finish ?? "steel").base;
  const y0 = height - pad;
  const canopy = (style === "slim" ? H : 80) * scale;
  const cw = Math.min(300, cab.width * 0.45) * scale;
  return (
    <svg width={width} height={height} className="front-preview">
      {style !== "slim" && <rect x={pad + (cab.width * scale - cw) / 2} y={pad + (height - 2 * pad - H * scale)} width={cw} height={H * scale - canopy} fill={finish} stroke="#475569" strokeWidth={0.8} />}
      <rect x={pad} y={y0 - canopy} width={cab.width * scale} height={canopy} fill={finish} stroke="#475569" strokeWidth={0.8} />
      <line x1={pad + cab.width * scale * 0.4} x2={pad + cab.width * scale * 0.6} y1={y0 - canopy / 2} y2={y0 - canopy / 2} stroke="#1f2937" strokeWidth={1.2} />
    </svg>
  );
}

/** Front view of a slat screen. */
function SlatsElevation({ cab, height }: { cab: Cabinet; height: number }) {
  const pad = 4;
  const scale = Math.min((height - 2 * pad) / cab.height, 90 / cab.width);
  const width = cab.width * scale + 2 * pad;
  const h = cab.height * scale;
  const y = height - pad - h;
  const sl = cab.slats;
  const fill = materialDef(sl?.finish ?? "oak").base;
  return (
    <svg width={width} height={height} className="front-preview">
      {sl?.backing && <rect x={pad} y={y} width={cab.width * scale} height={h} fill={materialDef(sl.backing).base} />}
      {slatPositions(cab).map((x, i) => (
        <rect key={i} x={pad + x * scale} y={y} width={Math.max(0.8, Math.min(sl?.width ?? 40, cab.width) * scale)} height={h} fill={fill} stroke="#78350f" strokeWidth={0.2} />
      ))}
      {sl?.rails && (
        <>
          <rect x={pad} y={y} width={cab.width * scale} height={Math.max(1.2, 40 * scale)} fill={fill} />
          <rect x={pad} y={y + h - Math.max(1.2, 40 * scale)} width={cab.width * scale} height={Math.max(1.2, 40 * scale)} fill={fill} />
        </>
      )}
    </svg>
  );
}

/** Front view of a fridge or cooker. */
function ApplianceElevation({ cab, height, compact }: { cab: Cabinet; height: number; compact: boolean }) {
  const pad = compact ? 3 : 8;
  const H = cab.height;
  const scale = (height - 2 * pad) / H;
  const width = Math.max(30, cab.width * scale + 2 * pad);
  const X = (x: number) => pad + x * scale;
  const Y = (z: number) => height - pad - z * scale;
  const finish = materialDef(cab.appliance?.finish ?? "steel");
  const dark = parseInt(finish.base.slice(1, 3), 16) < 90;
  const ink = dark ? "#d1d5db" : "#334155";
  return (
    <svg width={width} height={height} className="front-preview">
      <rect x={X(0)} y={Y(H)} width={cab.width * scale} height={H * scale} fill={finish.base} stroke="#475569" strokeWidth={0.8} rx={1.5} />
      {cab.kind === "cooker" && <rect x={X(10)} y={Y(H) - 1.5} width={(cab.width - 20) * scale} height={2.5} fill="#1f2937" />}
      {applianceFaces(cab).map((f, i) => {
        const x0 = X(f.x);
        const y0 = Y(f.z + f.h);
        const w = f.w * scale;
        const h = f.h * scale;
        const marks: React.ReactNode[] = [];
        if (f.look === "glass") marks.push(<rect key="g" x={x0 + w * 0.12} y={y0 + h * 0.25} width={w * 0.76} height={h * 0.6} fill="#4b5563" rx={1.5} />);
        if (f.handle === "top") marks.push(<line key="h" x1={x0 + w * 0.2} x2={x0 + w * 0.8} y1={y0 + Math.min(4, h * 0.2)} y2={y0 + Math.min(4, h * 0.2)} stroke={f.look === "glass" ? "#d1d5db" : ink} strokeWidth={1.6} strokeLinecap="round" />);
        if (f.handle === "left" || f.handle === "right") {
          const hx = f.handle === "left" ? x0 + 3 : x0 + w - 3;
          const hl = Math.min(h * 0.5, 600 * scale);
          const top = f.name.includes("zamrażarki") && cab.appliance?.freezer !== "top" && cab.appliance?.freezer !== "side" ? y0 + 3 : f.name.includes("zamrażarki") && cab.appliance?.freezer === "top" ? y0 + h - 3 - hl : y0 + Math.max(3, h * 0.12);
          marks.push(<line key="h" x1={hx} x2={hx} y1={top} y2={top + hl} stroke={ink} strokeWidth={1.6} strokeLinecap="round" />);
        }
        if (f.name === "Panel sterowania")
          for (let j = 0; j < (cab.appliance?.hob === "gas" ? 6 : 3); j++) {
            const n = cab.appliance?.hob === "gas" ? 6 : 3;
            marks.push(<circle key={`k${j}`} cx={X(60 + (j * (cab.width - 120)) / (n - 1))} cy={y0 + h / 2} r={Math.max(1, 16 * scale)} fill="#1f2937" />);
          }
        return (
          <g key={i}>
            <rect x={x0 + 0.5} y={y0 + 0.5} width={Math.max(0, w - 1)} height={Math.max(0, h - 1)} fill={f.look === "glass" ? "#1f2937" : finish.base} stroke={dark ? "#9ca3af" : "#64748b"} strokeWidth={0.7} />
            {marks}
          </g>
        );
      })}
    </svg>
  );
}

/** Front view of a sofa, table, cat tree or coffee machine: its parts, back to front. */
function ItemElevation({ cab, height, compact }: { cab: Cabinet; height: number; compact: boolean }) {
  const parts = cabinetParts(cab, DEFAULT_KITCHEN)
    .filter((p) => p.h > 1)
    .sort((a, b) => a.y + a.d - (b.y + b.d));
  if (!parts.length) return null;
  const pad = compact ? 3 : 8;
  const zMin = Math.min(...parts.map((p) => p.z));
  const zMax = Math.max(...parts.map((p) => p.z + p.h));
  const xMin = Math.min(0, ...parts.map((p) => p.x));
  const xMax = Math.max(cab.width, ...parts.map((p) => p.x + p.w));
  const scale = Math.min((height - 2 * pad) / Math.max(zMax - zMin, 1), (compact ? 110 : 270) / Math.max(xMax - xMin, 1));
  const width = Math.max(30, (xMax - xMin) * scale + 2 * pad);
  const colour = (id: string | undefined) =>
    id === "clear" ? "#dbeafe" : id === "glass" ? "#1f2937" : id === "mark" ? "#9ca3af" : id === "iron" ? "#26272a" : materialDef(id ?? cab.item?.finish).base;
  return (
    <svg width={width} height={height} className="front-preview">
      <g>
        {parts.map((p, i) => (
          <rect
            key={i}
            x={pad + (p.x - xMin) * scale}
            y={height - pad - (p.z + p.h - zMin) * scale}
            width={Math.max(0.6, p.w * scale)}
            height={Math.max(0.6, p.h * scale)}
            fill={colour(p.finish)}
            fillOpacity={p.finish === "clear" ? 0.6 : 1}
            stroke="#44403c"
            strokeOpacity={0.35}
            strokeWidth={0.4}
            rx={p.poly ? Math.min(3, p.w * scale * 0.15) : 0}
          />
        ))}
      </g>
    </svg>
  );
}

const FREE_ELEVATION: Record<FreeMount, number> = { legs: 120, plinth: 60, hang: 300 };

const KIND_DEFAULTS = (k: KitchenSettings): Record<"base" | "wall" | "tall", Pick<Cabinet, "depth" | "height" | "elevation" | "worktop">> => ({
  base: { depth: 560, height: k.worktopHeight - k.worktopThickness - k.plinthHeight, elevation: k.plinthHeight, worktop: true },
  wall: { depth: 320, height: 720, elevation: k.wallBottom, worktop: false },
  tall: { depth: 560, height: 2100, elevation: k.plinthHeight, worktop: false },
});

export function CabinetProperties({ id }: { id: string }) {
  const cab = useEditor((s) => s.furniture.cabinets[id]);
  const k = useEditor((s) => s.furniture.kitchen);
  const sketch = useEditor((s) => s.sketch);
  const [sel, setSel] = useState<number | undefined>(undefined);
  const st = useEditor.getState();
  if (!cab) return null;
  if (isAppliance(cab) || cab.kind === "slats") return <ApplianceProperties cab={cab} />;
  if (isItem(cab)) return <ItemProperties cab={cab} />;
  const free = cab.kind === "free";
  const mount = free ? freeMount(cab) : null;
  const update = (mutate: (c: Cabinet) => void) => st.updateCabinet(id, mutate);
  const { h } = carcass(cab, k);
  const heights = sectionHeights(cab.sections, h);
  const issues = cabinetIssues(cab, k);
  const wallLen = cab.attach && sketch.lines[cab.attach.line] ? lineLength(sketch, cab.attach.line) : 0;
  // Offset from the wall start to the cabinet's left end as seen from the front.
  const fromStart = cab.attach ? cab.attach.offset : 0;

  const corner = isCorner(cab);
  const setShape = (shape: CabinetShape) =>
    update((c) => {
      c.shape = shape;
      if (shape === "box") return;
      c.width2 ??= c.width;
      c.corner ??= "left";
      c.width = Math.max(c.width, c.depth + 300);
      c.width2 = Math.max(c.width2, c.depth + 300);
      // Drawers and ovens do not turn corners.
      c.sections = c.sections.map((sec) => (sec.type === "drawer" || isBuiltIn(sec.type) ? { type: "door", doors: 1, hinge: "left", shelves: 1, height: sec.height } : sec));
    });

  const setKind = (kind: "base" | "wall" | "tall") =>
    update((c) => {
      if (c.kind === kind) return;
      Object.assign(c, { kind, ...KIND_DEFAULTS(k)[kind] });
      if (kind === "wall") c.sections = c.sections.map((s) => (s.type === "oven" ? { ...s, type: "door" } : s));
      if (kind !== "base") {
        delete c.hob;
        delete c.hobWidth;
        delete c.sink;
      }
    });

  return (
    <div className="props cabinet-props">
      <h4>
        Szafka <span className="muted">· {KIND_LABELS[cab.kind].toLowerCase()}</span>
      </h4>
      <label className="field name-field">
        <span>Nazwa</span>
        <input defaultValue={cab.name} key={cab.name} onBlur={(e) => e.target.value !== cab.name && update((c) => void (c.name = e.target.value || "Szafka"))} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
      </label>
      {!free && (
      <div className="segmented wide">
        {(["base", "wall", "tall"] as const).map((kd) => (
          <button key={kd} className={cab.kind === kd ? "active" : ""} onClick={() => setKind(kd)}>
            {KIND_LABELS[kd]}
          </button>
        ))}
      </div>
      )}
      {!free && (
      <div className="segmented wide">
        {(
          [
            ["box", "Prosta"],
            ["L", "Narożna L"],
            ["diagonal", "Narożna skośna"],
          ] as [CabinetShape, string][]
        ).map(([sh, label]) => (
          <button key={sh} className={(cab.shape ?? "box") === sh ? "active" : ""} onClick={() => setShape(sh)}>
            {label}
          </button>
        ))}
      </div>
      )}
      <NumberField label={corner ? "Wzdłuż ściany" : "Szerokość"} unit="mm" value={cab.width} min={100} onCommit={(v) => update((c) => void (c.width = v))} />
      {corner && (
        <>
          <NumberField label="Drugie ramię" unit="mm" value={cab.width2 ?? cab.width} min={100} onCommit={(v) => update((c) => void (c.width2 = v))} />
          <div className="field-label">Narożnik (patrząc od frontu)</div>
          <div className="segmented wide">
            <button className={cab.corner !== "right" ? "active" : ""} onClick={() => update((c) => void (c.corner = "left"))}>
              ↰ po lewej
            </button>
            <button className={cab.corner === "right" ? "active" : ""} onClick={() => update((c) => void (c.corner = "right"))}>
              po prawej ↱
            </button>
          </div>
        </>
      )}
      <NumberField label="Głębokość" unit="mm" value={cab.depth} min={100} onCommit={(v) => update((c) => void (c.depth = v))} />
      {cab.kind === "base" ? (
        <div className="field computed">
          <span>Wysokość korpusu</span>
          <b>{Math.round(h)}</b>
          <em>mm</em>
        </div>
      ) : (
        <NumberField label="Wysokość" unit="mm" value={cab.height} min={100} onCommit={(v) => update((c) => void (c.height = v))} />
      )}
      {cab.kind === "wall" && <NumberField label="Od podłogi" unit="mm" value={cab.elevation} min={0} onCommit={(v) => update((c) => void (c.elevation = v))} />}
      {free && mount && (
        <>
          <div className="segmented wide">
            {(Object.keys(ITEM_STYLES.free) as FreeMount[]).map((m) => (
              <button
                key={m}
                className={mount === m ? "active" : ""}
                onClick={() =>
                  update((c) => {
                    c.item = { ...(c.item ?? { style: m, finish: "oak" }), style: m };
                    c.elevation = FREE_ELEVATION[m];
                  })
                }
              >
                {ITEM_STYLES.free[m]}
              </button>
            ))}
          </div>
          <NumberField
            label={mount === "legs" ? "Nóżki" : mount === "plinth" ? "Cokół" : "Od podłogi"}
            unit="mm"
            value={cab.elevation}
            min={0}
            onCommit={(v) => update((c) => void (c.elevation = v))}
          />
          <MaterialPicker
            label="Korpus"
            choices={SLOT_CHOICES.front}
            custom
            value={cab.item?.finish}
            onChange={(id) => id && update((c) => void (c.item = { ...(c.item ?? { style: mount }), finish: id }))}
          />
          {mount === "legs" && (
            <MaterialPicker label="Nóżki" choices={LEG_FINISHES} value={cab.item?.accent ?? "black-metal"} onChange={(id) => id && update((c) => void (c.item = { ...(c.item ?? { style: mount, finish: "oak" }), accent: id }))} />
          )}
        </>
      )}
      {cab.kind === "base" && (
        <label className="check">
          <input type="checkbox" checked={cab.worktop} onChange={(e) => update((c) => void (c.worktop = e.target.checked))} /> Blat
          <span className="muted small"> (wysokość korpusu wynika z wysokości blatu – zmienisz ją w ustawieniach kuchni)</span>
        </label>
      )}
      {cab.kind === "base" && !corner && (
        <>
          <div className="field-label">Płyta grzewcza</div>
          <div className="segmented wide">
            <button className={!cab.hob ? "active" : ""} onClick={() => update((c) => void (delete c.hob, delete c.hobWidth))}>
              brak
            </button>
            {(Object.keys(HOB_LABELS) as HobType[]).map((t) => (
              <button
                key={t}
                className={cab.hob === t ? "active" : ""}
                onClick={() =>
                  update((c) => {
                    delete c.sink;
                    c.hob = t;
                    c.hobWidth ??= Math.min(600, HOB_WIDTHS.filter((w) => w <= c.width + 10).pop() ?? 300);
                  })
                }
              >
                {HOB_LABELS[t].toLowerCase()}
              </button>
            ))}
          </div>
          {cab.hob && (
            <div className="segmented wide">
              {HOB_WIDTHS.map((w) => (
                <button key={w} className={(cab.hobWidth ?? 600) === w ? "active" : ""} onClick={() => update((c) => void (c.hobWidth = w))}>
                  {w / 10} cm
                </button>
              ))}
            </div>
          )}
          {cab.worktop && (
            <>
              <div className="field-label">Zlewozmywak</div>
              <div className="segmented wide">
                <button className={!cab.sink ? "active" : ""} onClick={() => update((c) => void delete c.sink)}>
                  brak
                </button>
                {(Object.keys(SINK_LABELS) as SinkType[]).map((t) => (
                  <button
                    key={t}
                    className={cab.sink === t ? "active" : ""}
                    onClick={() =>
                      update((c) => {
                        delete c.hob;
                        if (c.sink !== t) c.sinkWidth = Math.min(SINK_DEFAULT_WIDTH[t], c.width - 20);
                        c.sink = t;
                      })
                    }
                  >
                    {SINK_LABELS[t]}
                  </button>
                ))}
              </div>
              {cab.sink && (
                <>
                  <NumberField label="Szerokość zlewu" unit="mm" value={cab.sinkWidth ?? SINK_DEFAULT_WIDTH[cab.sink]} min={300} onCommit={(v) => update((c) => void (c.sinkWidth = v))} />
                  {cab.sink !== "single" && (
                    <div className="segmented wide">
                      <button className={(cab.sinkSide ?? "left") === "left" ? "active" : ""} onClick={() => update((c) => void (c.sinkSide = "left"))}>
                        {cab.sink === "drainer" ? "komora z lewej" : "duża z lewej"}
                      </button>
                      <button className={cab.sinkSide === "right" ? "active" : ""} onClick={() => update((c) => void (c.sinkSide = "right"))}>
                        {cab.sink === "drainer" ? "komora z prawej" : "duża z prawej"}
                      </button>
                    </div>
                  )}
                  <MaterialPicker label="Materiał zlewu" choices={SINK_FINISHES} value={cab.sinkFinish ?? "steel"} onChange={(id) => id && update((c) => void (c.sinkFinish = id))} />
                </>
              )}
            </>
          )}
        </>
      )}

      <div className="field-label">Front (kliknij sekcję)</div>
      <div className="front-box">
        <FrontPreview cab={cab} k={k} height={cab.kind === "tall" || cab.height > 1200 ? 230 : 150} selected={sel} onSection={setSel} />
      </div>
      <div className="sections">
        {cab.sections
          .map((s, i) => ({ s, i }))
          .reverse()
          .map(({ s, i }) => (
            <SectionRow
              key={i}
              s={s}
              index={i}
              count={cab.sections.length}
              height={heights[i]}
              kind={cab.kind}
              corner={corner}
              selected={sel === i}
              onSelect={() => setSel(i)}
              onChange={(n) => update((c) => void (c.sections[i] = n))}
              onRemove={() => {
                update((c) => void c.sections.splice(i, 1));
                setSel(undefined);
              }}
              onMove={(dir) => {
                const j = i + dir;
                if (j < 0 || j >= cab.sections.length) return;
                update((c) => void ([c.sections[i], c.sections[j]] = [c.sections[j], c.sections[i]]));
                setSel(j);
              }}
            />
          ))}
      </div>
      <div className="button-row">
        {!corner && <button onClick={() => update((c) => void c.sections.push({ type: "drawer", height: 150 }))}>+ Szuflada</button>}
        <button onClick={() => update((c) => void c.sections.push({ type: "door", doors: 1, hinge: "left", shelves: 1 }))}>+ Drzwi</button>
        <button onClick={() => update((c) => void c.sections.push({ type: "open", shelves: 1 }))}>+ Półka otwarta</button>
        {!corner && <button onClick={() => update((c) => void c.sections.push({ type: "door", doors: 2, glass: true, shelves: 2 }))}>+ Witryna</button>}
      </div>
      {issues.map((t) => (
        <p key={t} className="error-text">
          {t}
        </p>
      ))}

      {hasDishwasher(cab) && (
        <>
          <p className="muted small">
            Zmywarka do zabudowy: szerokość 45 cm (urządzenie 448 mm) lub 60 cm (598 mm), wnęka {DISHWASHER.minHeight}–{DISHWASHER.maxHeight} mm pod blatem, głębokość min.{" "}
            {DISHWASHER.minDepth} mm. Front w dekorze frontów kuchni.
          </p>
          <div className="segmented wide">
            {DISHWASHER.widths.map((w) => (
              <button key={w} className={Math.abs(cab.width - w) <= 2 ? "active" : ""} onClick={() => update((c) => void ((c.width = w), (c.name = `Zmywarka ${w / 10}`)))}>
                {w / 10} cm
              </button>
            ))}
          </div>
        </>
      )}
      <MaterialPicker
        label="Front tej szafki"
        choices={SLOT_CHOICES.front}
        custom
        value={cab.frontMaterial}
        inherit={k.materials.front}
        onChange={(id) =>
          update((c) => {
            if (id === undefined) delete c.frontMaterial;
            else c.frontMaterial = id;
          })
        }
      />

      <div className="field-label">Położenie</div>
      {cab.attach ? (
        <>
          <NumberField
            label="Od początku ściany"
            unit="mm"
            value={fromStart}
            min={-100000}
            onCommit={(v) => update((c) => void (c.attach && (c.attach.offset = v)))}
          />
          <div className="button-row">
            {wallLen > 0 && <button onClick={() => update((c) => void (c.attach && (c.attach.offset = (wallLen - c.width) / 2)))}>Wyśrodkuj na ścianie</button>}
            <button onClick={() => st.detachCabinet(id)}>Odepnij od ściany</button>
          </div>
          <p className="muted small">Szafka stoi przy ścianie i przesuwa się razem z nią. Przeciągnij ją wzdłuż ściany albo kliknij niebieski wymiar odstępu na rzucie.</p>
        </>
      ) : (
        <>
          <NumberField label="X" unit="mm" value={cab.place.x} onCommit={(v) => update((c) => void (c.place.x = v))} />
          <NumberField label="Y" unit="mm" value={cab.place.y} onCommit={(v) => update((c) => void (c.place.y = v))} />
          <div className="button-row">
            <button onClick={() => st.rotateCabinets()}>Obróć o 90° (R)</button>
          </div>
          <p className="muted small">Szafka wolnostojąca. Przysuń ją do ściany, a sama się przyklei.</p>
        </>
      )}
      <div className="button-row">
        <button onClick={() => st.duplicateCabinet(id)}>Powiel obok (Ctrl+D)</button>
        <button onClick={() => st.deleteSelection()}>Usuń (Del)</button>
      </div>
    </div>
  );
}

function SectionRow({
  s,
  index,
  count,
  height,
  kind,
  corner,
  selected,
  onSelect,
  onChange,
  onRemove,
  onMove,
}: {
  s: FrontSection;
  index: number;
  count: number;
  height: number;
  kind: CabinetKind;
  corner: boolean;
  selected: boolean;
  onSelect: () => void;
  onChange: (s: FrontSection) => void;
  onRemove: () => void;
  onMove: (dir: 1 | -1) => void;
}) {
  const types: SectionType[] = corner
    ? ["door", "open"]
    : kind === "free"
      ? ["door", "flap", "drawer", "open"]
      : kind === "wall"
        ? ["door", "flap", "drawer", "open", "microwave"]
        : kind === "base"
          ? ["door", "drawer", "open", "oven", "microwave", "flap", "dishwasher"]
          : ["door", "drawer", "open", "oven", "microwave", "flap"];
  const auto = s.height === undefined;
  return (
    <div className={`section-row ${selected ? "sel" : ""}`} onPointerDown={onSelect}>
      <div className="section-head">
        <select
          value={s.type}
          onChange={(e) => {
            const type = e.target.value as SectionType;
            const next: FrontSection = { type, height: s.height };
            if (s.columns && !isBuiltIn(type) && type !== "dishwasher") next.columns = s.columns;
            if (s.glass && (type === "door" || type === "flap")) next.glass = true;
            if (type === "door") Object.assign(next, { doors: 1, hinge: "left", shelves: 1 });
            if (type === "open" || type === "flap") next.shelves = s.shelves ?? (type === "open" ? 1 : 0);
            if (type === "oven") next.height = 595;
            if (type === "microwave") next.height = 390;
            if (type === "dishwasher") delete next.height;
            onChange(next);
          }}
        >
          {types.map((t) => (
            <option key={t} value={t}>
              {SECTION_LABELS[t]}
            </option>
          ))}
        </select>
        <button className="icon" title="Wyżej" disabled={index === count - 1} onClick={() => onMove(1)}>
          ↑
        </button>
        <button className="icon" title="Niżej" disabled={index === 0} onClick={() => onMove(-1)}>
          ↓
        </button>
        <button className="icon" title="Usuń sekcję" onClick={onRemove}>
          ✕
        </button>
      </div>
      <div className="section-fields">
        {auto ? (
          <div className="field computed">
            <span>Wysokość</span>
            <b>{Math.round(height)}</b>
            <em>auto</em>
          </div>
        ) : (
          <NumberField label="Wysokość" unit="mm" value={s.height} min={40} onCommit={(v) => onChange({ ...s, height: v })} />
        )}
        <label className="check small">
          <input type="checkbox" checked={auto} onChange={(e) => onChange({ ...s, height: e.target.checked ? undefined : Math.round(height) })} /> auto (dzieli resztę)
        </label>
        {s.type === "door" && !corner && (
          <div className="mini-row">
            <div className="segmented">
              <button className={(s.doors ?? 1) === 1 ? "active" : ""} onClick={() => onChange({ ...s, doors: 1 })}>
                1 skrzydło
              </button>
              <button className={s.doors === 2 ? "active" : ""} onClick={() => onChange({ ...s, doors: 2 })}>
                2
              </button>
            </div>
            {(s.doors ?? 1) === 1 && (
              <div className="segmented">
                <button className={(s.hinge ?? "left") === "left" ? "active" : ""} onClick={() => onChange({ ...s, hinge: "left" })} title="Zawiasy z lewej">
                  L
                </button>
                <button className={s.hinge === "right" ? "active" : ""} onClick={() => onChange({ ...s, hinge: "right" })} title="Zawiasy z prawej">
                  P
                </button>
              </div>
            )}
          </div>
        )}
        {(s.type === "door" || s.type === "open" || s.type === "flap") && (
          <NumberField label="Półki" value={s.shelves ?? 0} min={0} onCommit={(v) => onChange({ ...s, shelves: Math.min(10, Math.round(v)) })} />
        )}
        {!corner && !isBuiltIn(s.type) && s.type !== "dishwasher" && (
          <NumberField
            label="Obok siebie"
            value={sectionColumns(s)}
            min={1}
            onCommit={(v) => {
              const n = Math.max(1, Math.min(8, Math.round(v)));
              onChange({ ...s, columns: n > 1 ? n : undefined });
            }}
          />
        )}
        {(s.type === "door" || s.type === "flap") && (
          <label className="check small">
            <input type="checkbox" checked={!!s.glass} onChange={(e) => onChange({ ...s, glass: e.target.checked || undefined })} /> Szkło w ramce (witryna)
          </label>
        )}
      </div>
    </div>
  );
}

/** Fridge, cooker, hood or slat screen: size, layout, finish. */
function ApplianceProperties({ cab }: { cab: Cabinet }) {
  const st = useEditor.getState();
  const roomHeight = useEditor((s) => s.settings.height);
  const k = useEditor((s) => s.furniture.kitchen);
  const update = (mutate: (c: Cabinet) => void) => st.updateCabinet(cab.id, mutate);
  const a = cab.appliance ?? { finish: "steel" };
  const setA = (patch: Partial<NonNullable<Cabinet["appliance"]>>) => update((c) => void (c.appliance = { ...(c.appliance ?? { finish: "steel" }), ...patch }));
  const issues = cabinetIssues(cab, useEditor.getState().furniture.kitchen);
  return (
    <div className="props cabinet-props">
      <h4>
        {KIND_LABELS[cab.kind]} <span className="muted">· {cab.kind === "hood" ? "nad płytą" : cab.kind === "slats" ? "mebel" : "wolnostojąca"}</span>
      </h4>
      <label className="field name-field">
        <span>Nazwa</span>
        <input defaultValue={cab.name} key={cab.name} onBlur={(e) => e.target.value !== cab.name && update((c) => void (c.name = e.target.value || KIND_LABELS[c.kind]))} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
      </label>
      <div className="front-box">
        <FrontPreview cab={cab} k={k} height={cab.kind === "fridge" || cab.kind === "slats" || cab.kind === "hood" ? 200 : 150} />
      </div>
      <NumberField label="Szerokość" unit="mm" value={cab.width} min={cab.kind === "slats" ? 20 : 300} onCommit={(v) => update((c) => void (c.width = v))} />
      <NumberField label={cab.kind === "slats" ? "Głębokość lameli" : "Głębokość"} unit="mm" value={cab.depth} min={cab.kind === "slats" ? 5 : 150} onCommit={(v) => update((c) => void (c.depth = v))} />
      <NumberField label={cab.kind === "hood" && a.hood !== "slim" ? "Wysokość z kominem" : "Wysokość"} unit="mm" value={cab.height} min={cab.kind === "hood" ? 60 : 100} onCommit={(v) => update((c) => void (c.height = v))} />
      {cab.kind === "slats" ? (
        <SlatsFields cab={cab} update={update} roomHeight={roomHeight} />
      ) : cab.kind === "hood" ? (
        <>
          <div className="field-label">Rodzaj</div>
          <div className="segmented wide">
            {(Object.keys(HOOD_LABELS) as HoodStyle[]).map((h) => (
              <button
                key={h}
                className={(a.hood ?? "chimney") === h ? "active" : ""}
                onClick={() =>
                  update((c) => {
                    c.appliance = { ...(c.appliance ?? { finish: "steel" }), hood: h };
                    if (h === "slim") Object.assign(c, { depth: 300, height: 180 });
                    else {
                      if (h === "island") c.depth = 600;
                      else if (c.depth < 400) c.depth = 500;
                      c.height = Math.max(300, roomHeight - c.elevation);
                    }
                  })
                }
              >
                {HOOD_LABELS[h]}
              </button>
            ))}
          </div>
          <NumberField label="Dół okapu od podłogi" unit="mm" value={cab.elevation} min={0} onCommit={(v) => update((c) => void (c.elevation = v))} />
          <div className="button-row">
            <button onClick={() => update((c) => void (c.elevation = k.worktopHeight + 650))}>65 cm nad blatem</button>
            {a.hood !== "slim" && <button onClick={() => update((c) => void (c.height = Math.max(200, roomHeight - c.elevation)))}>Komin do sufitu</button>}
          </div>
          <p className="muted small">
            Producenci zalecają zwykle 65–75 cm nad płytą gazową i 50–65 cm nad indukcją. Okap powinien być co najmniej tak szeroki jak płyta.
          </p>
        </>
      ) : cab.kind === "fridge" ? (
        <>
          <div className="field-label">Układ</div>
          <div className="segmented wide wrap">
            {(Object.keys(FREEZER_LABELS) as FreezerLayout[]).map((f) => (
              <button key={f} className={(a.freezer ?? "bottom") === f ? "active" : ""} onClick={() => setA({ freezer: f })}>
                {FREEZER_LABELS[f]}
              </button>
            ))}
          </div>
          {a.freezer !== "side" && (
            <>
              <div className="field-label">Zawiasy drzwi (patrząc od frontu)</div>
              <div className="segmented wide">
                <button className={a.hinge === "left" ? "active" : ""} onClick={() => setA({ hinge: "left" })}>
                  z lewej
                </button>
                <button className={(a.hinge ?? "right") === "right" ? "active" : ""} onClick={() => setA({ hinge: "right" })}>
                  z prawej
                </button>
              </div>
            </>
          )}
        </>
      ) : (
        <>
          <div className="field-label">Płyta</div>
          <div className="segmented wide">
            {(Object.keys(HOB_LABELS) as HobType[]).map((t) => (
              <button key={t} className={(a.hob ?? "gas") === t ? "active" : ""} onClick={() => setA({ hob: t })}>
                {HOB_LABELS[t]}
              </button>
            ))}
          </div>
          <p className="muted small">Wysokość liczona do powierzchni płyty (zwykle 850 mm, z regulowanymi nóżkami).</p>
          <div className="button-row">
            <button onClick={() => update((c) => void (c.height = useEditor.getState().furniture.kitchen.worktopHeight))}>Równo z blatem ({useEditor.getState().furniture.kitchen.worktopHeight} mm)</button>
          </div>
        </>
      )}
      {cab.kind !== "slats" && <MaterialPicker label="Wykończenie" choices={APPLIANCE_FINISHES} value={a.finish} onChange={(id) => id && setA({ finish: id })} custom />}
      {issues.map((t) => (
        <p key={t} className="error-text">
          {t}
        </p>
      ))}
      <PositionBlock cab={cab} />
    </div>
  );
}

/** Where a piece stands: along a wall, or free (with rotation); duplicate and delete. */
function PositionBlock({ cab }: { cab: Cabinet }) {
  const st = useEditor.getState();
  const sketch = useEditor((s) => s.sketch);
  const update = (mutate: (c: Cabinet) => void) => st.updateCabinet(cab.id, mutate);
  const wallLen = cab.attach && sketch.lines[cab.attach.line] ? lineLength(sketch, cab.attach.line) : 0;
  const turnable = isTurnable(cab);
  return (
    <>
      <div className="field-label">Położenie</div>
      {cab.attach ? (
        <>
          <NumberField label="Od początku ściany" unit="mm" value={cab.attach.offset} min={-100000} onCommit={(v) => update((c) => void (c.attach && (c.attach.offset = v)))} />
          <div className="button-row">
            {wallLen > 0 && <button onClick={() => update((c) => void (c.attach && (c.attach.offset = (wallLen - c.width) / 2)))}>Wyśrodkuj na ścianie</button>}
            <button onClick={() => st.detachCabinet(cab.id)}>Odsuń od ściany</button>
            {turnable && <button onClick={() => st.rotateCabinets()}>Obróć w poprzek (R)</button>}
          </div>
        </>
      ) : (
        <>
          <div className="button-row">
            <button onClick={() => st.rotateCabinets()}>Obróć o 90° (R)</button>
          </div>
          {turnable && <p className="muted small">Ustawiony w poprzek ściany zachowuje kierunek – przysunięty, dosuwa się końcem do ściany.</p>}
        </>
      )}
      <div className="button-row">
        <button onClick={() => st.duplicateCabinet(cab.id)}>Powiel obok (Ctrl+D)</button>
        <button onClick={() => st.deleteSelection()}>Usuń (Del)</button>
      </div>
    </>
  );
}

/** Dimensions that suit each style when it is picked. */
const STYLE_PRESETS: Partial<Record<string, Pick<Cabinet, "width" | "depth" | "height">>> = {
  "cattree:small": { width: 500, depth: 400, height: 900 },
  "cattree:tower": { width: 650, depth: 500, height: 1500 },
  "cattree:extreme": { width: 1400, depth: 600, height: 2600 },
  "coffee:auto": { width: 250, depth: 440, height: 370 },
  "coffee:espresso": { width: 330, depth: 420, height: 410 },
  "coffee:capsule": { width: 140, depth: 330, height: 260 },
  "coffee:drip": { width: 220, depth: 260, height: 360 },
  "desk:frame": { width: 1400, depth: 700, height: 750 },
  "desk:pedestal": { width: 1600, depth: 800, height: 750 },
  "desk:legs": { width: 1200, depth: 600, height: 760 },
};

const ITEM_MATERIALS: Record<ItemKind, { main: string; mainChoices: string[]; accent: string; accentChoices: string[] }> = {
  sofa: { main: "Obicie", mainChoices: FABRICS, accent: "Nóżki", accentChoices: LEG_FINISHES },
  table: { main: "Blat", mainChoices: TABLE_TOPS, accent: "Nogi / stelaż", accentChoices: LEG_FINISHES },
  cattree: { main: "Plusz", mainChoices: PLUSH, accent: "Zabawki", accentChoices: PLUSH },
  coffee: { main: "Obudowa", mainChoices: COFFEE_FINISHES, accent: "Elementy metalowe", accentChoices: ["steel", "aluminium", "black-metal", "brass"] },
  tv: { main: "Obudowa", mainChoices: TV_FINISHES, accent: "Stopa / nóżki", accentChoices: ["black-metal", "steel", "aluminium", "brass", "white-matt"] },
  bed: { main: "Rama i wezgłowie", mainChoices: BED_FRAMES, accent: "Kołdra", accentChoices: BEDDING },
  desk: { main: "Blat", mainChoices: DESK_TOPS, accent: "Nogi / stelaż", accentChoices: [...LEG_FINISHES, "oak-white", "graphite"] },
  microwave: { main: "Obudowa", mainChoices: COFFEE_FINISHES, accent: "Uchwyt i pokrętła", accentChoices: ["steel", "aluminium", "black-metal", "brass"] },
};

/** Things that stand on a worktop, cabinet or table rather than on the floor. */
const onTop = (c: Cabinet) => c.kind === "coffee" || c.kind === "microwave" || (c.kind === "tv" && c.item?.style !== "wall");

const BED_SIZES = [900, 1200, 1400, 1600, 1800, 2000];
const TV_SIZES = [32, 43, 50, 55, 65, 75, 85];

/** Sofa, coffee table, cat tree or coffee machine: size, style, materials. */
function ItemProperties({ cab }: { cab: Cabinet & { kind: ItemKind } }) {
  const st = useEditor.getState();
  const roomHeight = useEditor((s) => s.settings.height);
  const k = useEditor((s) => s.furniture.kitchen);
  const update = (mutate: (c: Cabinet) => void) => st.updateCabinet(cab.id, mutate);
  const styles = ITEM_STYLES[cab.kind];
  const it = cab.item ?? { style: Object.keys(styles)[0], finish: ITEM_MATERIALS[cab.kind].mainChoices[0] };
  const setItem = (patch: Partial<NonNullable<Cabinet["item"]>>) => update((c) => void (c.item = { ...it, ...(c.item ?? {}), ...patch }));
  const mats = ITEM_MATERIALS[cab.kind];
  const corner = cab.kind === "sofa" && cab.shape === "L";
  const issues = cabinetIssues(cab, k);
  return (
    <div className="props cabinet-props">
      <h4>
        {KIND_LABELS[cab.kind]} <span className="muted">· {onTop(cab) ? "stoi na meblu" : cab.kind === "tv" ? "na ścianie" : corner ? "narożnik" : "wolnostojący"}</span>
      </h4>
      <label className="field name-field">
        <span>Nazwa</span>
        <input defaultValue={cab.name} key={cab.name} onBlur={(e) => e.target.value !== cab.name && update((c) => void (c.name = e.target.value || KIND_LABELS[c.kind]))} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
      </label>
      <div className="front-box">
        <FrontPreview cab={cab} k={k} height={cab.height > 1200 ? 220 : 140} />
      </div>
      <div className="field-label">Rodzaj</div>
      <div className="segmented wide wrap">
        {Object.entries(styles).map(([key, label]) => (
          <button
            key={key}
            className={it.style === key ? "active" : ""}
            onClick={() =>
              update((c) => {
                c.item = { ...it, ...(c.item ?? {}), style: key };
                const preset = STYLE_PRESETS[`${c.kind}:${key}`];
                if (preset) Object.assign(c, preset, key === "extreme" ? { height: roomHeight } : {});
                if (c.kind === "table" && key === "round") c.depth = c.width;
                if (c.kind === "bed") {
                  // Keep the mattress size when the frame changes.
                  const m = bedMattress(cab);
                  const f = bedFrame(key);
                  c.width = m.width + 2 * f.side;
                  c.depth = m.length + f.head + f.foot;
                }
                if (c.kind === "tv" && (key === "wall") !== (it.style === "wall")) {
                  const lift = key === "stand" ? 90 : 70;
                  if (key === "wall") Object.assign(c, { depth: 55, height: c.height - (it.style === "stand" ? 90 : 70), elevation: 900 });
                  else Object.assign(c, { depth: 250, height: c.height + lift, elevation: 600 });
                }
              })
            }
          >
            {label}
          </button>
        ))}
      </div>
      {cab.kind === "sofa" && (
        <div className="segmented wide">
          <button className={!corner ? "active" : ""} onClick={() => update((c) => void (delete c.shape, delete c.width2, delete c.corner))}>
            Prosta
          </button>
          <button
            className={corner ? "active" : ""}
            onClick={() =>
              update((c) => {
                c.shape = "L";
                c.width = Math.max(c.width, c.depth + 1200);
                c.width2 ??= Math.max(1600, c.depth + 700);
                c.corner ??= "left";
              })
            }
          >
            Narożnik
          </button>
        </div>
      )}
      {cab.kind === "tv" && (
        <>
          <div className="field-label">Przekątna ekranu · teraz ok. {tvInches(cab.width)}″</div>
          <div className="segmented wide wrap">
            {TV_SIZES.map((n) => (
              <button
                key={n}
                className={tvInches(cab.width) === n ? "active" : ""}
                onClick={() =>
                  update((c) => {
                    const panel = Math.round(tvWidth(n) * 0.5625 + 15);
                    c.height = panel + (it.style === "wall" ? 0 : it.style === "stand" ? 90 : 70);
                    c.width = tvWidth(n);
                  })
                }
              >
                {n}″
              </button>
            ))}
          </div>
        </>
      )}
      {cab.kind === "bed" && (
        <>
          <div className="field-label">
            Materac · {bedMattress(cab).width}×{bedMattress(cab).length} mm
          </div>
          <div className="segmented wide wrap">
            {BED_SIZES.map((n) => (
              <button key={n} className={bedMattress(cab).width === n ? "active" : ""} onClick={() => update((c) => void (c.width = n + 2 * bedFrame(it.style).side))}>
                {n / 10}
              </button>
            ))}
          </div>
          <div className="segmented wide">
            {[2000, 2100, 2200].map((n) => (
              <button key={n} className={bedMattress(cab).length === n ? "active" : ""} onClick={() => update((c) => void (c.depth = n + bedFrame(it.style).head + bedFrame(it.style).foot))}>
                dł. {n / 10}
              </button>
            ))}
          </div>
        </>
      )}
      <NumberField label={corner ? "Długość (oparcie)" : cab.kind === "bed" ? "Szerokość z ramą" : "Szerokość"} unit="mm" value={cab.width} min={100} onCommit={(v) => update((c) => void (c.width = v))} />
      {corner && (
        <>
          <NumberField label="Drugie ramię" unit="mm" value={cab.width2 ?? cab.width} min={100} onCommit={(v) => update((c) => void (c.width2 = v))} />
          <div className="segmented wide">
            <button className={cab.corner !== "right" ? "active" : ""} onClick={() => update((c) => void (c.corner = "left"))}>
              ↰ róg po lewej
            </button>
            <button className={cab.corner === "right" ? "active" : ""} onClick={() => update((c) => void (c.corner = "right"))}>
              róg po prawej ↱
            </button>
          </div>
        </>
      )}
      <NumberField label={cab.kind === "bed" ? "Długość z ramą" : "Głębokość"} unit="mm" value={cab.depth} min={20} onCommit={(v) => update((c) => void (c.depth = v))} />
      <NumberField
        label={cab.kind === "bed" ? "Wezgłowie" : cab.kind === "desk" ? "Wysokość blatu" : "Wysokość"}
        unit="mm"
        value={cab.height}
        min={50}
        onCommit={(v) => update((c) => void (c.height = v))}
      />
      {cab.kind === "cattree" && (
        <div className="button-row">
          <button onClick={() => update((c) => void (c.height = roomHeight - c.elevation))}>Do sufitu ({roomHeight} mm)</button>
        </div>
      )}
      {cab.kind === "tv" && it.style === "wall" && (
        <NumberField label="Dół telewizora od podłogi" unit="mm" value={cab.elevation} min={0} onCommit={(v) => update((c) => void (c.elevation = v))} />
      )}
      {onTop(cab) && (
        <>
          <NumberField label="Stoi na wysokości" unit="mm" value={cab.elevation} min={0} onCommit={(v) => update((c) => void (c.elevation = v))} />
          <div className="button-row">
            {cab.kind !== "tv" && <button onClick={() => update((c) => void (c.elevation = k.worktopHeight))}>Na blacie ({k.worktopHeight} mm)</button>}
            <button onClick={() => update((c) => void (c.elevation = 0))}>Na podłodze</button>
          </div>
          <p className="muted small">Przesunięty na szafkę, stolik albo biurko sam staje na jego blacie.</p>
        </>
      )}
      <MaterialPicker label={mats.main} choices={mats.mainChoices} custom value={it.finish} onChange={(id) => id && setItem({ finish: id })} />
      <MaterialPicker label={mats.accent} choices={mats.accentChoices} value={it.accent ?? mats.accentChoices[0]} onChange={(id) => id && setItem({ accent: id })} />
      {issues.map((t) => (
        <p key={t} className="error-text">
          {t}
        </p>
      ))}
      <PositionBlock cab={cab} />
    </div>
  );
}

/** Slat screen settings: slat size, spacing, rails, backing and decor. */
function SlatsFields({ cab, update, roomHeight }: { cab: Cabinet; update: (m: (c: Cabinet) => void) => void; roomHeight: number }) {
  const sl = cab.slats ?? { width: 40, gap: 30, finish: "oak" };
  const set = (patch: Partial<NonNullable<Cabinet["slats"]>>) => update((c) => void (c.slats = { ...(c.slats ?? { width: 40, gap: 30, finish: "oak" }), ...patch }));
  const count = slatPositions(cab).length;
  return (
    <>
      <NumberField label="Szerokość lameli" unit="mm" value={sl.width} min={5} onCommit={(v) => set({ width: v })} />
      <NumberField label="Odstęp" unit="mm" value={sl.gap} min={0} onCommit={(v) => set({ gap: v })} />
      <NumberField label="Od podłogi" unit="mm" value={cab.elevation} min={0} onCommit={(v) => update((c) => void (c.elevation = v))} />
      <p className="muted small">
        {count} {count === 1 ? "lamela" : count % 10 >= 2 && count % 10 <= 4 && (count % 100 < 12 || count % 100 > 14) ? "lamele" : "lamel"}; odstęp wyrównuje się tak, żeby
        ścianka kończyła się lamelą z obu stron.
      </p>
      <div className="button-row">
        <button onClick={() => update((c) => void (c.height = roomHeight - c.elevation))}>Do sufitu ({roomHeight} mm)</button>
      </div>
      <label className="check">
        <input type="checkbox" checked={!!sl.rails} onChange={(e) => set({ rails: e.target.checked })} /> Listwy u góry i u dołu
      </label>
      <label className="check">
        <input type="checkbox" checked={!!sl.backing} onChange={(e) => set({ backing: e.target.checked ? "black-matt" : undefined })} /> Płyta z tyłu (panel ścienny)
      </label>
      <MaterialPicker label="Lamele" choices={SLAT_FINISHES} value={sl.finish} onChange={(id) => id && set({ finish: id })} custom />
      {sl.backing && <MaterialPicker label="Płyta z tyłu" choices={["black-matt", "graphite", "white-matt", "light-grey", "oak"]} value={sl.backing} onChange={(id) => id && set({ backing: id })} custom />}
    </>
  );
}

export function MultiCabinetProperties({ ids }: { ids: string[] }) {
  const st = useEditor.getState();
  return (
    <div className="props">
      <h4>Szafki ({ids.length})</h4>
      <div className="button-row">
        <button onClick={() => st.rotateCabinets()}>Obróć o 90°</button>
        <button onClick={() => st.deleteSelection()}>Usuń (Del)</button>
      </div>
    </div>
  );
}

export function KitchenProperties() {
  const k = useEditor((s) => s.furniture.kitchen);
  const count = useEditor((s) => Object.keys(s.furniture.cabinets).length);
  const st = useEditor.getState();
  const set = (patch: Partial<KitchenSettings>) => st.setKitchen(patch);
  return (
    <div className="props">
      <h4>Kuchnia {count ? <span className="muted">· {count} {cabinetWord(count)}</span> : null}</h4>
      <NumberField label="Wysokość blatu" unit="mm" value={k.worktopHeight} min={600} onCommit={(v) => set({ worktopHeight: v })} />
      <NumberField label="Grubość blatu" unit="mm" value={k.worktopThickness} min={10} onCommit={(v) => set({ worktopThickness: v })} />
      <NumberField label="Cokół" unit="mm" value={k.plinthHeight} min={0} onCommit={(v) => set({ plinthHeight: v })} />
      <NumberField label="Górne od podłogi" unit="mm" value={k.wallBottom} min={0} onCommit={(v) => set({ wallBottom: v })} />
      <NumberField label="Płyta korpusu" unit="mm" value={k.board} min={8} onCommit={(v) => set({ board: v })} />
      <NumberField label="Szczelina frontów" unit="mm" value={k.frontGap} min={0} onCommit={(v) => set({ frontGap: v })} />
      {!count && <p className="muted small">Meble dodasz z listy po lewej: wybierz szafkę albo AGD i kliknij przy ścianie.</p>}

      <h4 className="sub">Materiały</h4>
      {(Object.keys(SLOT_LABELS) as MaterialSlot[]).map((slot) =>
        slot === "handle" ? (
          <div key={slot}>
            <MaterialPicker
              label={SLOT_LABELS[slot]}
              choices={SLOT_CHOICES[slot]}
              value={k.handle === "none" ? undefined : k.materials[slot]}
              onChange={(id) => id && set({ handle: "bar", materials: { ...k.materials, handle: id } })}
            />
            <label className="check small">
              <input type="checkbox" checked={k.handle === "none"} onChange={(e) => set({ handle: e.target.checked ? "none" : "bar" })} /> Bez uchwytów (frez lub
              push-to-open)
            </label>
          </div>
        ) : (
          <MaterialPicker key={slot} label={SLOT_LABELS[slot]} choices={SLOT_CHOICES[slot]} custom={CUSTOM_COLOR_SLOTS.includes(slot)} value={k.materials[slot]} onChange={(id) => id && set({ materials: { ...k.materials, [slot]: id } })} />
        ),
      )}
    </div>
  );
}

/** Polish plural: 1 szafka, 2–4 szafki, 5+ szafek (12–14 szafek). */
function cabinetWord(n: number): string {
  if (n === 1) return "szafka";
  const d = n % 10;
  const t = n % 100;
  return d >= 2 && d <= 4 && (t < 12 || t > 14) ? "szafki" : "szafek";
}
