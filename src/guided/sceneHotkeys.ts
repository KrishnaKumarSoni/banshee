// Hotkeys 1-4 open Expert_Mode at the matching haunted-ward view (guided-experience
// Req 15.6, haunted-ward Req 12.2-12.5, 12.7). Pure: no DOM, no React.
// Records come from runtime selection, never from a stored id:
//   1: Ward on the runtime-verified Default_Case, replay starts
//   2: Ward on the first manifest record labelled asystole, replay starts
//   3: Possession Lab on that same record, noise on the grid target; 3 again: ghost pulse
//   4: Verification Grid; 4 again: Unleash the Horde

import { gridTargetChannel, type ProcessedRecord } from "../engine/index";
import type { AppAction, AppState } from "../state";
import { isEditableTarget, type KeyLike } from "../ui/hotkeys";

export type Scene = 1 | 2 | 3 | 4;

/** The scene for a key press, or null (modified, repeated, or typed into a text input). */
export function sceneKeyFor(event: KeyLike): Scene | null {
  if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return null;
  if (isEditableTarget(event.target)) return null;
  switch (event.key) {
    case "1":
      return 1;
    case "2":
      return 2;
    case "3":
      return 3;
    case "4":
      return 4;
    default:
      return null;
  }
}

/**
 * Which record the scene opens on: the verified default, or the first manifest
 * record whose label is asystole (design Amendment A, resolved: no `verifyArrest`).
 */
export const sceneNeeds = (scene: Scene): "default" | "firstAsystole" | null =>
  scene === 1 ? "default" : scene === 2 || scene === 3 ? "firstAsystole" : null;

/**
 * The actions that open `scene`. `record` is the verified case named by
 * `sceneNeeds(scene)`; when it is missing the scene opens its view without a record.
 */
export function sceneActions(
  scene: Scene,
  state: Pick<AppState, "view" | "sceneStep">,
  record: Pick<ProcessedRecord, "recordId" | "channels"> | null,
): AppAction[] {
  const recordId = record?.recordId ?? null;
  switch (scene) {
    case 1:
    case 2:
      return [{ type: "openExpert", view: "ward", recordId, autoplay: true }];
    case 3: {
      const second = state.view === "lab" && state.sceneStep.lab === 0;
      const channel = record ? gridTargetChannel(record) : null;
      return [
        ...(channel ? [{ type: "possession/channel", channel } as const] : []),
        { type: "possession/family", family: second ? "ghostPulse" : "noise" },
        { type: "openExpert", view: "lab", recordId, autoplay: false, sceneStep: { lab: second ? 1 : 0 } },
      ];
    }
    case 4: {
      const second = state.view === "grid" && state.sceneStep.four === 0;
      return [{ type: "openExpert", view: second ? "horde" : "grid", sceneStep: { four: second ? 1 : 0 } }];
    }
  }
}
