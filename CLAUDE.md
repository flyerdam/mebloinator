# CLAUDE.md

Mebloinator: a browser room planner (Polish UI) focused on easy made-to-measure cabinets.
See `plan.md` for the roadmap and status. Talk to the user in Polish.

## Commands

```sh
npm run dev        # Vite dev server (http://localhost:5173)
npm test           # vitest (model + solver tests)
npm run typecheck  # tsc --noEmit
npm run build      # typecheck + production build into dist/
```

Deployment: pushing to `master` runs `.github/workflows/deploy.yml`, which builds and publishes `dist/` to GitHub Pages.
`vite.config.ts` uses `base: "./"`, so the build works under `/mebloinator/`.

## Stack

Vite 8, React 19, TypeScript (strict, `noUnusedLocals`), Zustand 5, vitest,
`@salusoft89/planegcs` (FreeCAD's constraint solver as wasm), three.js + @react-three/fiber + drei.

## Layout

- `src/sketch/` – the 2D room sketch: types (points, lines, constraints, openings), `solver.ts` (planegcs wrapper),
  `actions.ts` (constraint tools: what each adds for a selection), `store.ts` (the single Zustand store `useEditor`:
  sketch, furniture, selection, tools, undo/redo, drag sessions), `examples.ts`.
- `src/model/` – pure model code, unit tested:
  - `walls.ts` – thick walls from sketch lines (exterior vs partition, alignment, joins, openings).
  - `cabinets.ts` – parametric cabinets: `Cabinet` data, `cabinetParts()` → boards (`Part`), corner units, hobs,
    sinks, free-standing appliances (fridge, cooker, hood), slat screens, free-standing cabinets (`kind: "free"`: TV units,
    display cabinets), templates (`CABINET_TEMPLATES`), placement (`cabinetPose`, `footprint`).
  - `items.ts` – non-cabinet furniture built from parts: sofas / corner sofas, coffee tables, cat trees, coffee machines
    (`kind: "sofa" | "table" | "cattree" | "coffee"`, look in `item: {style, finish, accent}`, styles in `ITEM_STYLES`).
  - `parts.ts` – `Part` (box or extruded polygon), `PartList`, shape helpers (`circle`, `ellipse`, `roundRect`).
  - `cabinetSnap.ts` – where a cabinet goes when placed/dragged (wall face, snapping to neighbours).
  - `materials.ts` – decor catalogue (+ custom colours `color:#rrggbb:mat|polysk`), slot choices.
  - `project.ts` – project file format, parsing/validation (user-facing Polish errors), local storage.
  - `wizard.ts`, `openings.ts`.
- `src/ui/` – React: `App.tsx` (tabs Pomieszczenie / Meble, tool matrices, side panels), `SketchCanvas.tsx` (SVG plan,
  all pointer gestures), `View3D.tsx` (lazy-loaded three.js scene), `CabinetPanel.tsx` (library + cabinet/appliance
  properties), `MaterialPicker.tsx`, `textures.ts` (procedural canvas textures), `materials3d.ts`, `icons.tsx`, `Wizard.tsx`.

## Conventions

- Units: millimetres everywhere in the model. 3D uses metres: plan (x, y) → world (x, 0, −y).
- Cabinet-local coordinates: x along the width from the left side (seen from the front), y from the back (0) to the
  front, z up from the floor. `Pose {o, u, f}` maps local → plan (it is a reflection; View3D flips winding for polys).
- Corner units are built with the corner on the left and mirrored for `corner: "right"`.
- A `Part` is a box or an extruded plan polygon (`poly`, optional `holes`); `finish` overrides the role's material
  (`glass`, `mark`, `iron` or any material id).
- Appliances (`kind: "fridge" | "cooker"`) have depth including doors (`frontExtra()` is 0 for them).
- `isTurnable` kinds (slats, sofa, table, cat tree) keep their orientation when dragged: they only stick to walls they are
  parallel to; turned across a wall they butt their end against its face (`cabinetSnap.ts`).
- Front sections may have `columns` (fronts side by side, with vertical dividers) and `glass` (frame + clear pane).
- UI text in Polish; code, identifiers and comments in English. Keep comments short and about *why*.
- New persisted fields must be validated in `project.ts` (`parseFurniture`) and round-trip tested.
- Prefer pure functions in `src/model` with tests over logic in components.

## Testing in the browser

The store can be reached from the dev page for debugging:
```js
const u = performance.getEntriesByType("resource").map(e => e.name).filter(n => n.includes("/src/sketch/store")).pop();
window.__st = (await import(u)).useEditor;
```
`furniture.cabinets` is an object keyed by id. The user's project lives in `localStorage["mebloinator.project"]` –
do not overwrite it while testing; use another origin (e.g. `npx vite preview --port 4173`) for throwaway projects.
