/**
 * The project on the screen: what is in the document (module/document.ts), and what the screen itself knows about it.
 * Nothing changes the document here: a component gives a command (`runCommand`) and hears of the change through this store.
 */
import { create } from "zustand";

import { emptyDocument, outdated, type HeatlossDocument } from "../module/document";
import { getProject } from "../module/module";
import { getState, subscribe } from "../openaec-kit/session";
import { useSaveStatusStore } from "./saveStatusStore";

/** Which project of the server a document is. */
export interface ServerBinding {
  activeProjectId: string | null;
  serverUpdatedAt: string | null;
  hasConflict: boolean;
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
  currentLocalPath: string | null;
  error: string | null;
  isCalculating: boolean;
  setError: (error: string) => void;
  clearError: () => void;
}

const NOT_BOUND: ServerBinding = { activeProjectId: null, serverUpdatedAt: null, hasConflict: false };
const BINDINGS = "ohs-server-projects";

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
  currentLocalPath: null,
  error: null,
  isCalculating: false,
  setError: (error) => set({ error }),
  clearError: () => set({ error: null }),
}));

/** By the id of the document in the session, which stays the same after a reload. */
let bindings: Record<string, ServerBinding> = (() => {
  try {
    return JSON.parse(localStorage.getItem(BINDINGS) ?? "{}");
  } catch {
    return {};
  }
})();

export const bindingOf = (id: string | null): ServerBinding => (id !== null && bindings[id]) || NOT_BOUND;

function keepBindings() {
  try {
    localStorage.setItem(BINDINGS, JSON.stringify(bindings));
  } catch {
    // Without storage the document is only not bound any more after a reload.
  }
}

/** The document is this project of the server from now on. */
export function bindServer(id: string, binding: Partial<ServerBinding>): void {
  bindings = { ...bindings, [id]: { ...bindingOf(id), ...binding } };
  keepBindings();
  show();
}

/** Another project came in the place of this one, so it is not the one of the server any more. */
export function unbindServer(): void {
  const { front } = getState();
  if (front !== null) bindServer(front, NOT_BOUND);
}

/**
 * No open document is a project of the server any more. The projects themselves stay. For logging out and an expired session:
 * on a shared computer the next person may not save into the projects of the one before.
 */
export function clearServerBindings(): void {
  bindings = {};
  useSaveStatusStore.getState().resetStatus();
  keepBindings();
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
  useProjectStore.setState({
    ...(doc !== shown && fromDocument(doc)),
    ...bindingOf(session.front),
    isDirty: session.unsaved,
    currentLocalPath: session.path,
    // A message about one project says nothing about another.
    ...(session.front !== front && { error: null }),
  });
  shown = doc;
  front = session.front;
}

subscribe(show);
