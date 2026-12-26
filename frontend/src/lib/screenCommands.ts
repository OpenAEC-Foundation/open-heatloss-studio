/** Form patches distinguish clearing a field from leaving it alone. The shared session
 * omits undefined parameters, so make an explicit clear part of the command first. */
import { useProjectStore } from "../store/projectStore";
import * as session from "../openaec-kit/session";

export { getState, NotNow, restore, snapshot, subscribe } from "../openaec-kit/session";

function fields(params: session.Params = {}): session.Params {
  return Object.fromEntries(Object.entries(params).map(([name, value]) => [name, value === undefined ? null : value]));
}

// The shared session already asks for edits missing from the local file. A server save
// may still be pending after a local save. Both close buttons go through this guard.
function mayRun(id: string, params?: session.Params): boolean {
  return id !== "file.close" || params?.discard === true || session.getState().unsaved ||
    !useProjectStore.getState().serverDirty ||
    window.confirm("De wijzigingen zijn nog niet op de server opgeslagen. Toch sluiten?");
}

/** The session asks about local edits. Also check each locally saved copy whose server is behind. */
export async function mayClose(): Promise<boolean> {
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
    if (!mayRun("file.close")) return false;
    confirmed.set(next.id, next.now);
  }
}

export async function execute(id: string, params?: session.Params) {
  if (!mayRun(id, params)) throw new session.NotNow();
  return session.execute(id, fields(params));
}

export function runCommand(id: string, params?: session.Params) {
  if (mayRun(id, params)) session.runCommand(id, fields(params));
}
