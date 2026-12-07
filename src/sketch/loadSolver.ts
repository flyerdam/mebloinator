// Browser loader: Vite needs the wasm URL passed explicitly.
import { GcsWrapper, init_planegcs_module, type ModuleStatic } from "@salusoft89/planegcs";
import wasmUrl from "@salusoft89/planegcs/dist/planegcs_dist/planegcs.wasm?url";
import { SketchSolver } from "./solver";

let pending: Promise<SketchSolver> | null = null;

/** Load the wasm solver once per page. */
export function loadSolver(): Promise<SketchSolver> {
  const p: Promise<SketchSolver> =
    pending ??
    init_planegcs_module({ locateFile: () => wasmUrl }).then(
      (mod: ModuleStatic) => new SketchSolver(new GcsWrapper(new mod.GcsSystem())),
    );
  pending = p;
  return p;
}
