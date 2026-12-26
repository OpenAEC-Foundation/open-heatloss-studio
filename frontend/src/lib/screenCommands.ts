/** Form patches distinguish clearing a field from leaving it alone. The shared session
 * omits undefined parameters, so make an explicit clear part of the command first. */
import { flushSync } from "react-dom";
import { useProjectStore } from "../store/projectStore";
import * as session from "../openaec-kit/session";

export { getState, NotNow, restore, snapshot, subscribe } from "../openaec-kit/session";

function fields(params: session.Params = {}): session.Params {
  return Object.fromEntries(Object.entries(params).map(([name, value]) => [name, value === undefined ? null : value]));
}

// End an active Konva drag through the same handler as a mouse release.
let dragged: { stopDrag(): void } | null = null;
export function setDragged(node: typeof dragged) {
  dragged = node;
}

// Blur and dragend synchronously give their usual commands. Collect only those
// commands so the session can wait for them and propagate an error to its caller.
type Edit = { id: string; params?: session.Params };
let collecting: Edit[] | null = null;

export async function finishEdits() {
  const active = typeof document === "undefined" ? null : document.activeElement as HTMLInputElement | null;
  const field = active?.dataset?.commitOnBlur && !active.validity.badInput ? active : null;
  const drag = dragged;
  if (!field && !drag) return;
  dragged = null;
  const edits: Edit[] = [];
  collecting = edits;
  try {
    flushSync(() => {
      field?.blur();
      drag?.stopDrag();
    });
  } finally {
    collecting = null;
  }
  for (const { id, params } of edits) await execute(id, params);
}

// The shared session already asks for edits missing from the local file. A server save
// may still be pending after a local save. Both close buttons go through this guard.
function mayDropServerEdits(): boolean {
  return session.getState().unsaved ||
    !useProjectStore.getState().serverDirty ||
    window.confirm("De wijzigingen zijn nog niet op de server opgeslagen. Toch sluiten?");
}

/** The session asks about local edits. Also check each locally saved copy whose server is behind. */
export async function mayClose(): Promise<boolean> {
  // We may select another tab before the shared close prompt.
  try {
    await finishEdits();
  } catch (error) {
    useProjectStore.getState().setError(String(error));
    return false;
  }
  await session.execute("document.inspect", { part: "project" });
  const confirmed = new Map<string, string>();
  for (;;) {
    const { pendingServerTabs } = useProjectStore.getState();
    const tabs = session.snapshot();
    const pending = tabs.filter(t => t.now === t.saved && pendingServerTabs.has(t.id) && confirmed.get(t.id) !== t.now);
    const next = pending.find(t => t.front) ?? pending[0];
    if (!next) return session.mayClose();
    if (!next.front) {
      await session.execute("document.select", { index: tabs.indexOf(next) });
      continue;
    }
    if (!mayDropServerEdits()) return false;
    confirmed.set(next.id, next.now);
  }
}

export async function execute(id: string, params?: session.Params) {
  if (id === "file.close" && params?.discard !== true) {
    await finishEdits();
    // Inspect joins the session queue behind pending saves and tab switches.
    await session.execute("document.inspect", { part: "project" });
    if (!mayDropServerEdits()) throw new session.NotNow();
  }
  return session.execute(id, fields(params));
}

export function runCommand(id: string, params?: session.Params) {
  if (collecting) {
    collecting.push({ id, params });
    return;
  }
  if (id !== "file.close") return session.runCommand(id, fields(params));
  void execute(id, params).catch(error => {
    if (!(error instanceof session.NotNow)) useProjectStore.getState().setError(String(error));
  });
}
