# CLAUDE.md

Mebloinator: a browser room planner (Polish UI) focused on easy made-to-measure cabinets.
See `plan.md` for the roadmap and status. Talk to the user in Polish.

This file is the project map: read it before you search the code. Symbols are named so you can `grep` them; line
numbers are left out on purpose because they drift. **Update the map whenever you add a file, a kind, a section type,
a store action or a new place that must change together.**

## Commands

```sh
npm run dev        # Vite dev server (http://localhost:5173)
npm test           # vitest (model + solver tests)
npm run typecheck  # tsc --noEmit
npm run build      # typecheck + production build into dist/
```

Deployment: pushing to `master` runs `.github/workflows/deploy.yml`, which builds and publishes `dist/` to GitHub Pages
(https://flyerdam.github.io/mebloinator/). `vite.config.ts` uses `base: "./"`, so the build works under `/mebloinator/`.

## Stack

Vite 8, React 19, TypeScript 7 (strict, `noUnusedLocals`), Zustand 5, vitest,
`@salusoft89/planegcs` (FreeCAD's constraint solver as wasm), three.js + @react-three/fiber 9 + drei 10.
No router, no CSS framework: one stylesheet `src/ui/styles.css`. Several files use CRLF line endings: keep them.

## Data flow in one paragraph

`useEditor` (`src/sketch/store.ts`) holds everything: the room `sketch` (points, lines, constraints, openings),
room `settings`, `furniture` (`{kitchen: KitchenSettings, cabinets: Record<Id, Cabinet>}`), selection, tool, undo stack.
The sketch is solved by planegcs (`solver.ts`); `buildRoomGeometry` (`walls.ts`) turns it into thick walls (`RoomGeometry`,
via the `useRoomGeometry` hook). Every piece of furniture is a `Cabinet` record (also sofas, TVs, beds…) placed either
glued to a wall face (`attach`) or free (`place`); `cabinetPose` gives its local→plan transform and `cabinetParts` its 3D
parts. The 2D plan (`SketchCanvas`) and the 3D view (`View3D`) both render from those. Projects autosave to
localStorage and load/save as JSON (`project.ts`).

## File map

### `src/model/` – pure, unit-tested model code

| File | What is there |
| --- | --- |
| `cabinets.ts` | The `Cabinet` record and everything about real cabinets. Types: `CabinetKind`, `ITEM_KINDS`/`ItemKind`, `SectionType`, `FrontSection`, `ItemOptions`, `ApplianceOptions`, `SlatOptions`, `Placement`, `WallAttachment`, `KitchenSettings` (+`DEFAULT_KITCHEN`), `Furniture`. Predicates: `isItem`, `isTurnable`, `isAppliance`, `isCabinetBox`, `isCorner`, `isBuiltIn` (oven/microwave bands), `hasDishwasher`. Labels: `KIND_LABELS`, `SECTION_LABELS`, `ITEM_STYLES` (style ids → Polish names per item kind, also `free`). Geometry: `carcass`, `cabinetTop`, `sectionHeights`, `layoutFronts`→`frontLayout`/`elevationFronts`, `frontRuns`, `frontParts` (fronts, glass frames, oven and microwave fronts, handles), `cabinetParts` (dispatcher: items → `itemParts`, slats, hood, appliances, dishwasher, corner, straight box), `cornerParts`, `freeStandingFinish` (`kind: "free"`: legs/plinth/hang via `freeMount`), `slatParts`/`slatPositions`, hobs (`hobPlacement`, `hobBurners`, `hobParts`), sinks (`sinkPlacement`, `sinkLayout`, `sinkParts`), `applianceParts`/`applianceFaces` (fridge, cooker), `hoodParts`. Problems shown to the user: `cabinetIssues`. Placement: `cabinetPose`, `footprint`, `toPlan`, `freePlacement`, `frontExtra`, `frontLines`, `wallSnapStops`. Library: template factories `base`, `wall`, `tall`, `corner`, `fridge`, `cooker`, `hood`, `free`, `slats` and `CABINET_TEMPLATES` (spreads `ITEM_TEMPLATES`); `CabinetTemplate.group` is the closed list of library groups. |
| `items.ts` | Furniture that is not a cabinet, all from `PartList`: `sofaParts` (straight + L corner, `mirrorParts` for the right corner), `tableParts` (styles rect / round / oval / nest; glass tops get a frame ring), `catTreeParts` (small / tower / extreme floor-to-ceiling), `coffeeParts`, `tvParts` (wall / stand / feet; `tvInches`, `tvWidth`), `bedParts` (upholstered / wood / low; `bedFrame`, `bedMattress`), `deskParts` (frame / pedestal / legs), `microwaveParts` (digital / knobs). `itemIssues` (warnings), `itemParts` (dispatcher), template factories `sofa`, `table`, `catTree`, `coffee`, `piece`, `tv`, `bed`, and `ITEM_TEMPLATES`. Imports only types from `cabinets.ts` (no runtime cycle). |
| `parts.ts` | `Part` (box `x y z w d h` or extruded `poly` with `holes`), `PartRole` (carcass, back, shelf, front, plinth, worktop, handle, appliance, item), `PartFinish` (special `glass` = dark appliance glass, `clear` = see-through pane, `mark`, `iron`, or any material id), `PartList` (`box`, `poly`, `cyl`; skips degenerate parts), shapes `circle`, `ellipse`, `roundRect`, `polyPart`. |
| `cabinetSnap.ts` | `cabinetTarget` (where a dragged/placed piece goes: nearest wall face, edge snapping to `wallSnapStops`, turnable pieces only on parallel walls, else `butt` against a face), `autoCorner`, `sitsOnTop` + `surfaceBelow` (coffee machines, microwaves and TVs on a stand land on the base/free cabinet, table, desk or fridge under them). |
| `materials.ts` | `MATERIALS` catalogue (`MaterialDef`: `pattern` solid/wood/marble/granite/concrete/fabric/rope, `base`, `accent`, `gloss`, `metal`, `opacity` for glass, `tile` mm), custom colours `color:#rrggbb:mat|polysk` (`customColor`, `parseCustomColor`), `materialDef`, `isMaterial`, kitchen slots (`MaterialSlot`, `SLOT_LABELS`, `SLOT_CHOICES`, `DEFAULT_MATERIALS`), choice lists per use: `SLAT_FINISHES`, `SINK_FINISHES`, `FABRICS`, `PLUSH`, `TABLE_TOPS` (incl. `GLASSES`), `BEDDING`, `BED_FRAMES`, `DESK_TOPS`, `TV_FINISHES`, `LEG_FINISHES`, `COFFEE_FINISHES`, `APPLIANCE_FINISHES`. |
| `project.ts` | File format (`Project`, version 2), `newProject`, `parseProject` → `parseFurniture` (validates every persisted field, repairs bad values, Polish `ProjectFormatError`s), `serializeProject`, `saveToStorage`/`loadFromStorage` (`localStorage["mebloinator.project"]`). Lists `KINDS`, `SECTIONS`, `HOODS`… must include new values. |
| `walls.ts` | `buildRoomGeometry`: thick walls from sketch lines (exterior vs partition, `WallRun` faces `lo/hi`, alignment, joins, `clipSlab`), `OpeningGeometry`, `wallThickness`. |
| `openings.ts` | Doors/windows on walls: `addOpening`, `removeOpening`, `openingPoints`, `openingMeasure`, `OPENING_DEFAULTS`, `OPENING_LABELS`. |
| `wizard.ts` | Room wizard model: `SHAPES`, `wallLengths`, `validateSpec`, `buildRoomSketch`. |
| `useRoomGeometry.ts` | React hook: memoised `buildRoomGeometry` of the store's sketch. |
| `*.test.ts` | `cabinets.test.ts` (cabinet geometry, fronts, hobs, sinks, appliances), `items.test.ts` (every item template, new furniture, microwave sections, stacking, round trips), `cabinetSnap.test.ts`, `walls.test.ts`, `project.test.ts`, `wizard.test.ts`. |

### `src/sketch/` – the 2D room sketch and the store

| File | What is there |
| --- | --- |
| `types.ts` | `Id`, `SketchPoint`, `SketchLine` (construction, thickness, `WallAlign`), `Opening`, `Constraint`/`ConstraintKind`, `Sketch`, `emptySketch`, `cloneSketch`, `newId`, `constraintRefs`, `isDimensional`. |
| `geometry.ts` | Vector maths (`add`, `sub`, `scale`, `dot`, `cross`, `perp`, `norm`, `dist`, `mid`), `lineLength`, `pointSegmentDistance`, `measure`, `sketchCentroid`, `pointInPolygon`. |
| `solver.ts` / `loadSolver.ts` | `SketchSolver` (planegcs wrapper: solve, drag, DOF, conflicts), lazy wasm load. |
| `actions.ts` | Constraint tools: `CONSTRAINT_TOOLS` (key, label, shortcut, hint), `toolSpecs` (what a tool adds for the selection), `CONSTRAINT_LABELS`, `Selection`, `EMPTY_SELECTION`. |
| `store.ts` | `useEditor` (Zustand). Types `Tool` (select/wall/door/window/cabinet), `EditorMode` (simple/cad), `Notice`. Actions: project (`loadProject`, `toProject`, `setProjectName`, `setSettings`), sketch (`commit`, `applyTool`, `setDimensionValue`, `toggleDriving`, `toggleConstruction`, `mergePoints`, `deleteSelection`, `beginDrag`/`dragTo`/`dragDimension`/`dragMutate`/`endDrag`, `addOpeningAt`, `setOpeningProps`, `setLineThickness`, `setLineAlign`), furniture (`startPlacing`, `addCabinet`, `commitFurniture`, `updateCabinet`, `setKitchen`, `detachCabinet`, `duplicateCabinet`, `rotateCabinets`, `beginFurnitureDrag`/`dragFurniture`/`endFurnitureDrag`), UI (`select`, `setTool`, `setMode`, `setNotice`, `setEditing`), `undo`/`redo` (snapshots of sketch + settings + furniture). Helpers: `settleOnTop` (stacking after add/drag), `detachOrphans`. |
| `examples.ts` | `EXAMPLES` (top-bar „Przykłady…”), `addPolygon`, `constrainedL`. |

### `src/ui/` – React

| File | What is there |
| --- | --- |
| `App.tsx` | `App` (grid layout, tabs „Pomieszczenie”/„Meble”, view mode 2D / 2D+3D / 3D, drawers on small screens: `Drawer`, `useMedia`, `NARROW` ≤1100 px, `PHONE` ≤700 px), `TopBar` (file menu `.file-menu`, which is a „⋯” dropdown on small screens), `ToolMatrix` + `TipBox` (icon tool grids with hover tips; on touch labels show under icons and a disabled tool explains itself in a notice), `DrawerHead`, `RoomToolbar`, `FurnitureToolbar`, `SidePanel` → `Properties` → `WallProperties` / `OpeningProperties` / `RoomProperties` / cabinet panels, `DofBadge`, `NoticeBar`, `useAutosave`, `useShortcuts` + `shortcutAction`. |
| `SketchCanvas.tsx` | The SVG plan and every pointer gesture (`Gesture`: pan, pinch, tap, press, drag, opening, cabinet, dimLabel, box). Mouse: wheel zoom, right/middle/space pan. Touch: one finger taps/drags (empty space pans), two fingers pinch-zoom; placing tools act on finger lift (`tap`). `hitTest`, `wallTarget`, `placeWall`, `placeOpening`, `placeCabinet` (uses `targetFor` → `cabinetTarget`), `startDrag`, `onDoubleClick` (type a length), draw order of kinds (`order` record in `cabinets` memo), `CabinetPlan` (cabinet symbols), `ItemPlan` (items: their parts from above), `OpeningSymbol`, `GapMarks`/`GapInput` (distances along a wall), `DimensionInput`. `COARSE`/`SNAP_PX`: larger hit areas on touch. |
| `View3D.tsx` | Lazy-loaded three.js scene: walls, openings (`Opening3D`), `Cabinet3D` (meshes from `cabinetParts`, `physicalUVs`, click to select), `partMaterial` (role/finish → material), `seeThrough` (no shadows for glass), `Floor`, `StudioEnvironment`, `CameraFit`, lowered-walls toggle. |
| `CabinetPanel.tsx` | `FurnitureLibrary` (`GROUPS`: library groups in order, collapsible, thumbnails), `FrontPreview` (front elevation SVG; `HoodElevation`, `SlatsElevation`, `ApplianceElevation`, `ItemElevation`), `CabinetProperties` (box cabinets: kind, shape, size, sections via `SectionRow`, hob, sink, free-standing mount, materials), `ApplianceProperties`, `ItemProperties` (style buttons, sofa corner, TV diagonal `TV_SIZES`, bed mattress `BED_SIZES`, dimensions, elevation for things on top, two material pickers from `ITEM_MATERIALS`, `STYLE_PRESETS`), `SlatsFields`, `PositionBlock` (wall offset, centre, detach, rotate, duplicate, delete), `MultiCabinetProperties`, `KitchenProperties`. |
| `MaterialPicker.tsx` | Swatch grid + custom colour (`custom` prop). |
| `NumberField.tsx` | Numeric input committing on blur/Enter. |
| `textures.ts` | Procedural tiling canvas textures: `woodFigure` (veneer strips, growth rings ~7 mm apart, cathedrals, pores, low contrast; 1024 px per 1 m tile), marble, granite, concrete, fabric, rope. `textureCanvas(id, rotated)`, `swatchStyle`. |
| `materials3d.ts` | `material3d` (cached `MeshStandardMaterial` per decor and grain; transparent when `opacity`), `applianceMaterial`, `clearGlassMaterial`, `markMaterial`, `physicalUVs` (UVs in metres). |
| `overlay.ts` | Plan view maths (`View`, `toScreen`, `toWorld`) and dimension/label layout (`layoutOverlay`, `dimensionText`). |
| `Wizard.tsx`, `icons.tsx` | Room wizard dialog; `Icon` set for tool buttons. |
| `styles.css` | All styles. Responsive part at the end: ≤1100 px drawers, ≤900 px compact top bar, `(pointer: coarse)` touch sizes, ≤700 px phone (bottom-sheet properties). |

## Recipes: what must change together

**New furniture kind built from parts** (like `bed`): add it to `CabinetKind` and `ITEM_KINDS`, styles to `ITEM_STYLES`,
label to `KIND_LABELS` (cabinets.ts); `xxxParts` + case in `itemParts`, warnings in `itemIssues`, templates in
`ITEM_TEMPLATES` (items.ts); a `CabinetTemplate.group` value if new, and the group in `GROUPS` (CabinetPanel.tsx);
`ITEM_MATERIALS` entry and any special fields in `ItemProperties`; draw order in `SketchCanvas` (`order` record);
`isTurnable` / `sitsOnTop` if it behaves that way; tests in `items.test.ts` (the template test covers new templates).
`project.ts` picks the kind up from `ITEM_KINDS` and validates `item.style` from `ITEM_STYLES`.

**New front section type** (like `microwave`): `SectionType`, `SECTION_LABELS`, `isBuiltIn` if it is an appliance;
`layoutFronts` (handle), `frontParts` (its front), `cabinetParts` band loop (shelves/dividers/insides); `SECTIONS` in
project.ts; `FRONT_FILL`, preview marks in `FrontPreview`, allowed types and defaults in `SectionRow`, corner and kind
conversions in `CabinetProperties` (`setShape`, `setKind`).

**New material**: add to `MATERIALS` (and a choice list in materials.ts); textures come from `pattern`; see-through needs
`opacity`. No other change needed.

**New persisted field**: validate/repair in `parseFurniture` (project.ts) and add a round-trip test.

## Conventions

- Units: millimetres everywhere in the model. 3D uses metres: plan (x, y) → world (x, 0, −y).
- Cabinet-local coordinates: x along the width from the left side (seen from the front), y from the back (0) to the
  front, z up from the floor. `Pose {o, u, f}` maps local → plan (it is a reflection; View3D flips winding for polys).
- `elevation` is the bottom of the piece; for things on top (coffee machines, microwaves, TVs on a stand) it is the
  surface they stand on. Items must stay inside `[0, width] × [0, depth] × [elevation, elevation + height]`
  (tested; coffee machines may stick out on top).
- Corner units and corner sofas are built with the corner on the left and mirrored for `corner: "right"`.
- Appliances (`kind: "fridge" | "cooker"`) have depth including doors (`frontExtra()` is 0 for them).
- `isTurnable` kinds (slats, sofa, table, cat tree) keep their orientation when dragged: they only stick to walls they are
  parallel to; turned across a wall they butt their end against its face (`cabinetSnap.ts`).
- Front sections may have `columns` (fronts side by side, with vertical dividers) and `glass` (frame + clear pane).
- UI text in Polish; code, identifiers and comments in English. Keep comments short and about *why*.
- New persisted fields must be validated in `project.ts` (`parseFurniture`) and round-trip tested.
- Prefer pure functions in `src/model` with tests over logic in components.
- Small screens: never rely on hover or keyboard alone; every shortcut action also has a button in a panel.

## Testing in the browser

`.claude/launch.json` has `mebloinator` (port 5173) and `mebloinator-test` (port 5174, a separate origin with its
own localStorage for throwaway projects). The store can be reached from the dev page for debugging:
```js
const u = performance.getEntriesByType("resource").map(e => e.name).filter(n => n.includes("/src/sketch/store")).pop();
window.__st = (await import(u)).useEditor;
```
`furniture.cabinets` is an object keyed by id. The user's project lives in `localStorage["mebloinator.project"]` –
do not overwrite it while testing; use another origin (port 5174 or `npx vite preview --port 4173`).

3D camera from the console: `_roots` of `@react-three/fiber` (import the URL containing `@react-three_fiber` from
`performance.getEntriesByType("resource")`) → `._roots.get(canvas).store.getState()` gives `camera` and `controls`.
Touch gestures can be tested by dispatching `PointerEvent`s with `pointerType: "touch"` on `.canvas`; mobile/tablet
layouts with the browser pane's viewport presets.
