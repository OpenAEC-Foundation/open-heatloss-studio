/**
 * The project on the screen: what is in the document (module/document.ts), and what the screen itself knows about it.
 * Nothing changes the document here: a component gives a command (`runCommand`) and hears of the change through this store.
 */
import { create } from "zustand";

import { emptyDocument, outdated, type HeatlossDocument } from "../module/document";
import { getProject } from "../module/module";
import { getState, snapshot, subscribe } from "../openaec-kit/session";
import { useSaveStatusStore } from "./saveStatusStore";

/** Which project of the server a document is. */
export interface ServerBinding {
  activeProjectId: string | null;
  serverUpdatedAt: string | null;
  hasConflict: boolean;
  /** IFCX snapshot acknowledged by the server, independent of the last local save. */
  serverSaved: string | null;
}

type FromDocument = Pick<
  HeatlossDocument,
  "project" | "norm" | "sharedExtra" | "isso53Building" | "isso53Rooms" | "ventilation" | "energy" | "bengGeometry" | "uniecReference" | "result"
  | "cooling" | "tojuli" | "rainwater" | "ramp" | "report"
>;

interface ProjectStore extends FromDocument, ServerBinding {
  /** The project changed after the result was calculated. */
  resultOutdated: boolean;
  /** There are changes that are not in the file, or on the server. */
  isDirty: boolean;
  serverDirty: boolean;
  pendingServerTabs: ReadonlySet<string>;
  currentLocalPath: string | null;
  error: string | null;
  isCalculating: boolean;
  setError: (error: string) => void;
  clearError: () => void;
}

const NOT_BOUND: ServerBinding = { activeProjectId: null, serverUpdatedAt: null, hasConflict: false, serverSaved: null };

const fromDocument = (doc: HeatlossDocument) => ({
  project: doc.project,
  norm: doc.norm,
  sharedExtra: doc.sharedExtra,
  isso53Building: doc.isso53Building,
  isso53Rooms: doc.isso53Rooms,
  ventilation: doc.ventilation,
  energy: doc.energy,
  bengGeometry: doc.bengGeometry,
  uniecReference: doc.uniecReference,
  cooling: doc.cooling,
  tojuli: doc.tojuli,
  rainwater: doc.rainwater,
  ramp: doc.ramp,
  report: doc.report,
  result: doc.result,
  resultOutdated: outdated(doc),
});

export const useProjectStore = create<ProjectStore>()((set) => ({
  ...fromDocument(emptyDocument("")),
  ...NOT_BOUND,
  isDirty: false,
  serverDirty: false,
  pendingServerTabs: new Set(),
  currentLocalPath: null,
  error: null,
  isCalculating: false,
  setError: (error) => set({ error }),
  clearError: () => set({ error: null }),
}));

/** By the id of the document in the session, which stays the same after a reload. */
const bindings = new Map<string, ServerBinding>();
export const bindingOf = (id: string | null): ServerBinding => (id && bindings.get(id)) || NOT_BOUND;

// The revision and the document are stored together in IndexedDB. Only the logout marker
// must change synchronously, even when the browser leaves before the next snapshot.
const LOGOUT = "ohs-server-logout";
export function logoutMarker(): string | null {
  try { return localStorage.getItem(LOGOUT); } catch { return null; }
}

export function bindServer(id: string, binding: Partial<ServerBinding>): void {
  bindings.set(id, { ...bindingOf(id), ...binding });
  show();
}

export function restoreBindings(saved: Record<string, ServerBinding>): void {
  bindings.clear();
  for (const [id, binding] of Object.entries(saved)) bindings.set(id, binding);
  show();
}

export function clearServerBindings(): void {
  bindings.clear();
  try { localStorage.setItem(LOGOUT, String(Date.now())); } catch { /* Storage is disabled. */ }
  useSaveStatusStore.getState().resetStatus();
  show();
}

let shown: HeatlossDocument | undefined;
let front: string | null = null;

/** Show the document as it is now. */
function show() {
  const doc = getProject();
  const session = getState();
  // How saving went is about the project that was here before.
  if (session.front !== front) useSaveStatusStore.getState().resetStatus();
  const binding = bindingOf(session.front);
  const pendingServerTabs = new Set<string>();
  for (const { id, now } of snapshot()) {
    const { activeProjectId, serverSaved } = bindingOf(id);
    if (activeProjectId && serverSaved !== now) pendingServerTabs.add(id);
  }
  const serverDirty = session.front !== null && pendingServerTabs.has(session.front);
  useProjectStore.setState({
    ...(doc !== shown && fromDocument(doc)),
    ...binding,
    serverDirty,
    pendingServerTabs,
    isDirty: session.unsaved || serverDirty,
    currentLocalPath: session.path,
    // A message about one project says nothing about another.
    ...(session.front !== front && { error: null }),
  });
  shown = doc;
  front = session.front;
}

subscribe(() => {
  for (const id of bindings.keys()) if (!getState().documents.some((d) => d.id === id)) bindings.delete(id);
  show();
});
