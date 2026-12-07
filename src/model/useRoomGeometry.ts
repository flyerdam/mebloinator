import { useMemo } from "react";
import { useEditor } from "../sketch/store";
import { buildRoomGeometry, type RoomGeometry } from "./walls";

/** Solid walls and floors for the current sketch, shared by the 2D and 3D views. */
export function useRoomGeometry(): RoomGeometry {
  const sketch = useEditor((s) => s.sketch);
  const settings = useEditor((s) => s.settings);
  return useMemo(() => buildRoomGeometry(sketch, settings), [sketch, settings]);
}
