// From OpenAEC-Blueprint; scripts/take_over.py there replaces it. Do not change it here.
// Everything the app does, on the screen (docs/opdrachten.md): a button, a key, a script and an assistant all give a
// command to `execute`. The document is in the module of the tool (src/module/module.ts), which knows no window. This file
// is what is the same in every tool: opening, saving without losing anything, undo and who may do what. Without a window
// the crate openaec-session does the same around the same module.
import { chooseFile, downloaded, inApp, readDocument, saveDocument, type Opened } from "./file";
import { as } from "./host";
import { newId } from "./ids";

export type Params = Record<string, unknown>;
/** A person at the screen may get a window, such as the one to choose a file. An assistant or a script gets an answer. */
export type By = "person" | "assistant";

/** As in openaec_command::Command. */
export interface Command {
  id: string;
  description: string;
  params: { type: "object"; properties?: Record<string, { type?: string; description?: string; format?: string }>; required?: string[]; additionalProperties: false };
  /** It works on the screen, so it needs the open app; `onCommand` says what it does. */
  needsApp: boolean;
  /** It changes the document. */
  changes: boolean;
  keywords?: string[];
}

/** The document of the tool and what its commands do to it (openaec_session::Module). */
export interface Module {
  /** Start an empty document. */
  create(): void | Promise<void>;
  /** Take the document out of the text of a file. Throw when it is not understood, and leave the document as it was. */
  open(text: string, kind: string): void | Promise<void>;
  /** The document as the text of a file. The same document always gives the same text: no date of now, no new ids. */
  write(kind: string): string | Promise<string>;
  /** One of the tool's own commands. It succeeds, or it throws. */
  run(id: string, params: Params): unknown;
}

export interface Options {
  commands: Command[];
  module: Module;
  /** What the app saves, the first one for something new: `["ifcx", "oeco"]`. */
  kinds?: string[];
  /** Attributes whose fields say something each by itself: two people may change one of them each. */
  separate?: string[];
  /** The name for a document that has no file yet. */
  name?: () => string;
  /** The app has a tab for every document: `file.new` and `file.open` come beside the others, `file.close` closes the one
   * in front, and `document.select` brings another to the front. */
  tabs?: boolean;
  /** Keep the open documents, so they are there again after a reload or a crash. The app has the place, such as IndexedDB. */
  keep?: { load(): Promise<Kept | null>; save(kept: Kept): Promise<void> };
  /** Ask the person whether the unsaved changes may go. */
  mayDrop: () => Promise<boolean>;
  /** Tell the person that something went wrong, or what happened. The message is in English; `about` says which one it is
   * when it comes from here, for an app that has more languages. */
  say: (message: string, wrong: boolean, about?: "merged" | "clash" | "tab") => void;
}

/** The open documents as {@link Options.keep} has them. `now` is an `.ifcx`; it has unsaved changes when `saved` is not the same. */
export interface Kept {
  documents: { id: string; path: string | null; name: string; opened: Opened | null; now: string; saved: string; elsewhere?: boolean }[];
  front: string | null;
}

/** What the screen shows about the document. A new object after every change. */
export interface State {
  path: string | null;
  unsaved: boolean;
  canUndo: boolean;
  canRedo: boolean;
  /** Every open document, in the order of the tabs, and which one is in front; null when the last tab was closed. */
  documents: { id: string; path: string | null; name: string; unsaved: boolean }[];
  front: string | null;
}

/** One open document. Only the one in front is in the module; the others wait here as the text of an `.ifcx`. */
interface Doc {
  /** Also the same after a reload, when the app keeps the documents. */
  id: string;
  path: string | null;
  name: string;
  opened: Opened | null;
  /** It is kept in another place than a file, such as on a server. */
  elsewhere?: boolean;
  /** The document as it is now, and as it was saved. */
  now: string;
  saved: string;
  undo: string[];
  redo: string[];
  last: { of: string; at: number };
  /** When it came to the front. */
  seen: number;
}

/** The command has nothing to do now, such as deleting while nothing is selected. A person hears nothing of it. */
export class NotNow extends Error {}

const IFCX = "ifcx";
const OTHER_TAB = "Another document is in front now. Nothing was done.";
/** The most text that undo keeps. */
const UNDO = 128 * 1024 * 1024;

let options: Options;
let state: State = { path: null, unsaved: false, canUndo: false, canRedo: false, documents: [], front: null };
let docs: Doc[] = [];
/** The document in the module. It is not in `docs` when the last tab was closed: then it is empty, until something is in it. */
let doc: Doc;
let seen = 0;

const listeners = new Set<() => void>();
const handlers = new Map<string, (params: Params, by: By) => unknown>();

/** Hear about every change of the document or its file; returns the function that stops it. In React:
 * `useSyncExternalStore(subscribe, getState)`. */
export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const getState = () => state;

function tell() {
  doc.name = options.name?.() ?? "";
  if (!docs.includes(doc) && (doc.path || doc.now !== doc.saved)) docs.push(doc);
  const documents = docs.map(({ id, path, name, now, saved }) => ({ id, path, name, unsaved: now !== saved }));
  state = { path: doc.path, unsaved: doc.now !== doc.saved, canUndo: doc.undo.length > 0, canRedo: doc.redo.length > 0, documents, front: docs.includes(doc) ? doc.id : null };
  listeners.forEach((listener) => listener());
  keep();
}

let keeping: ReturnType<typeof setTimeout> | undefined;
function keep() {
  if (!options.keep || keeping) return;
  keeping = setTimeout(() => {
    keeping = undefined;
    const documents = docs.map(({ id, path, name, opened, now, saved, elsewhere }) => ({ id, path, name, opened, now, saved, elsewhere }));
    options.keep!.save({ documents, front: state.front }).catch((error) => console.warn("The open documents were not kept:", error));
  }, 300);
}

/** What a command does that needs the window; returns the function that removes it again. */
export function onCommand(id: string, handler: (params: Params, by: By) => unknown): () => void {
  handlers.set(id, handler);
  return () => void (handlers.get(id) === handler && handlers.delete(id));
}

let turn: Promise<unknown> = Promise.resolve();
/** One at a time and in the order they were asked: a save has to know what the one before it wrote. */
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const done = turn.then(work);
  turn = done.catch(() => {});
  return done;
}

/** Start with the documents that were kept, or with an empty one. */
export async function startSession(with_: Options): Promise<void> {
  options = with_;
  await inTurn(async () => {
    docs = [];
    const kept = await options.keep?.load().catch((error) => void console.warn("The open documents were not read:", error));
    docs = (kept?.documents ?? []).map((d) => ({ ...d, undo: [], redo: [], last: { of: "", at: 0 }, seen: ++seen }));
    // One that does not open stays in its tab: nothing is thrown away.
    for (const one of [...docs].sort((a, b) => Number(b.id === kept?.front) - Number(a.id === kept?.front))) {
      try {
        return await front(one);
      } catch (error) {
        console.warn("A kept document did not open:", error);
      }
    }
    await options.module.create();
    await shown(null, null, docs.length);
  });
}

/** The module has another document: from here on it is not changed. `place` is where its tab goes; none for no tab. */
async function shown(path: string | null, opened: Opened | null, place: number | null = 0) {
  const now = await options.module.write(IFCX);
  doc = { id: newId(), path, name: "", opened, now, saved: now, undo: [], redo: [], last: { of: "", at: 0 }, seen: ++seen };
  if (place !== null) docs[place] = doc;
  tell();
}

/** Where a document that is opened goes: beside the others, or in the place of a new one that nobody touched. */
function place() {
  if (!options.tabs) return 0;
  const untouched = !doc.path && !doc.elsewhere && doc.now === doc.saved && !doc.undo.length && !doc.redo.length;
  return untouched && docs.includes(doc) ? docs.indexOf(doc) : docs.length;
}

/** Bring the document of another tab to the front. */
async function front(to: Doc | undefined) {
  if (!to) throw new Error("There is no tab at this place. document.inspect gives them in documents.");
  if (to === doc) return;
  await options.module.open(to.now, IFCX);
  doc = to;
  doc.seen = ++seen;
  doc.last.of = "";
  tell();
}

async function close() {
  docs = docs.filter((d) => d !== doc);
  // The one that was in front before this one.
  if (docs.length) return front(docs.reduce((a, b) => (a.seen > b.seen ? a : b)));
  await options.module.create();
  await shown(null, null, options.tabs ? null : 0);
}

const text = (value: unknown) => (typeof value === "string" && value.trim() ? value : null);
const kindOf = (path: string) => /\.([^./\\]+)$/.exec(path)?.[1]?.toLowerCase() ?? "";
export const nameOf = (path: string) => (path.split(/[/\\]/).pop() ?? path).replace(/\.[^.]+$/, "");
const kinds = () => options.kinds ?? [IFCX];

async function mayDrop(params: Params, by: By) {
  if (!state.unsaved || params.discard === true) return;
  if (by === "assistant") throw new Error("The document has unsaved changes. Save it first, or pass discard: true.");
  if (!(await options.mayDrop())) throw new NotNow();
}

/** Show the document in this file. `file` is its text when it did not come from this computer, such as from the browser. */
async function open(path: string, by: By, file?: string) {
  // In a browser a path is only a name, and two files can have the same.
  const there = options.tabs && inApp && docs.find((d) => d.path === path);
  if (there) return void (await front(there)), { path };
  const content = file ?? (await readDocument(path, by));
  const kind = kindOf(path);
  await options.module.open(content, kind);
  await shown(path, { path, text: content, base: await options.module.write(kind) }, place());
  return { path };
}

/** Show a document that is not in a file, such as one of a server. `saved` says that it is kept there, so nothing is unsaved.
 * Gives the id of the document in `getState`. */
export function openText(text: string, kind: string, saved = false): Promise<string> {
  return inTurn(async () => {
    const to = place();
    await options.module.open(text, kind);
    await shown(null, null, to);
    if (saved) doc.elsewhere = true;
    else doc.saved = "";
    tell();
    return doc.id;
  });
}

/** Keep the document in another place than a file, such as on a server: `work` gets its text. What is changed in the
 * meantime is still unsaved. */
export async function saveElsewhere<T>(kind: string, work: (text: string, id: string) => Promise<T>): Promise<T> {
  const [of, now, text] = await inTurn(async () => [doc, doc.now, await options.module.write(kind)] as const);
  const answer = await work(text, of.id);
  of.saved = now;
  of.elsewhere = true;
  tell();
  return answer;
}

async function save(path: string, params: Params, by: By) {
  const ours = await options.module.write(kindOf(path));
  const done = await saveDocument({ path, opened: doc.opened, ours, separate: options.separate ?? [], overwrite: params.overwrite === true, by });
  if (!done) throw new NotNow();
  doc.opened = done.opened;
  doc.saved = doc.now;
  doc.path = done.path;
  tell();
  if (!done.merged) return { path: done.path };
  const merged = "Someone else changed this file too. That is kept in it; open the file again to see it.";
  if (by === "person") options.say(merged, false, "merged");
  return { path: done.path, merged };
}

async function takeBack(from: string[], to: string[]) {
  const before = from.pop();
  if (before === undefined) throw new NotNow("There is nothing to take back.");
  try {
    await options.module.open(before, IFCX);
  } catch (error) {
    from.push(before);
    throw error;
  }
  to.push(doc.now);
  doc.now = before;
  doc.last.of = "";
  tell();
  return null;
}

async function change(id: string, params: Params) {
  try {
    const answer = await options.module.run(id, params);
    const after = await options.module.write(IFCX);
    if (after !== doc.now) {
      // Dragging a slider or typing a name is one step to take back.
      const of = `${id} ${String(params.id ?? "")} ${Object.keys(params).join()}`;
      const { undo, last } = doc;
      if (of !== last.of || Date.now() - last.at > 1000 || undo.length === 0) undo.push(doc.now);
      doc.last = { of, at: Date.now() };
      doc.now = after;
      doc.redo = [];
      for (let size = undo.reduce((sum, one) => sum + one.length, 0); size > UNDO && undo.length > 1; ) size -= undo.shift()!.length;
      tell();
    }
    return answer;
  } catch (error) {
    // A command that fails changes nothing, also when the module got halfway.
    if ((await options.module.write(IFCX)) !== doc.now) await options.module.open(doc.now, IFCX);
    tell();
    throw error;
  }
}

/** A button with a wrong parameter says so too, as the backend does for an assistant. A person still chooses the file. */
function fits({ id, params: { properties = {}, required = [] } }: Command, params: Params, by: By) {
  const given = Object.keys(params).filter((name) => params[name] !== undefined);
  const unknown = given.filter((name) => !(name in properties));
  const missing = required.filter((name) => !given.includes(name) && !(by === "person" && properties[name]?.format));
  if (unknown.length) throw new Error(`${id} has no parameter ${unknown.join(", ")}.`);
  if (missing.length) throw new Error(`${id} needs ${missing.join(", ")}.`);
}

/** The one way in for everything the app does. */
export async function execute(id: string, params: Params = {}, by: By = "person"): Promise<unknown> {
  const command = options.commands.find((c) => c.id === id);
  if (!command) throw new Error(`Unknown command ${id}.`);
  fits(command, params, by);
  const handler = handlers.get(id);
  if (handler) return (await handler(params, by)) ?? null;
  if (command.needsApp && id !== "document.select") throw new NotNow(`${id} has nothing to do now.`);

  // What a person has to choose or answer comes first, so nobody waits for that.
  let given = text(params.path);
  const format = command.params.properties?.path?.format;
  const own = state.path;
  const asked = doc;
  if (id === "file.close" || (!options.tabs && (id === "file.new" || id === "file.open"))) await mayDrop(params, by);
  if (!given && by === "assistant" && (id === "file.open" || id === "file.saveAs" || (id === "file.save" && !own))) throw new Error("path is needed: only the person can choose a file on the screen.");
  if (!given && by === "person") {
    const name = own ? nameOf(own) : (options.name?.() ?? "");
    if (id === "file.open") given = await chooseFile("open", kinds(), name);
    else if (id === "file.saveAs" || (id === "file.save" && !own)) given = await chooseFile("save", kinds(), name || "document", own);
    else if (format) given = await chooseFile(format.startsWith("open") ? "open" : "save", format.split(":")[1]!.split(","), name || "document");
    if (!given && (id === "file.open" || id === "file.saveAs" || (id === "file.save" && !own) || format)) throw new NotNow();
  }
  if (given) params = { ...params, path: given, ...(by === "person" && { overwrite: true }) };

  return inTurn(async () => {
    // While the person chose a file or answered, another document can have come to the front.
    if (doc !== asked && id !== "file.new" && id !== "file.open") throw new Error(OTHER_TAB);
    switch (id) {
      case "file.new":
        await options.module.create();
        await shown(null, null, options.tabs ? docs.length : 0);
        return null;
      case "file.close":
        await close();
        return null;
      case "document.select":
        await front(docs[Number(params.index)]);
        return null;
      case "file.open":
        return open(given!, by, downloaded(given!));
      case "file.save":
      case "file.saveAs":
        // The file of the document itself is merged; what a person chose in the window may be replaced.
        return save(given ?? own!, given && given !== own ? params : { overwrite: by === "assistant" && params.overwrite }, by);
      case "edit.undo":
        return takeBack(doc.undo, doc.redo);
      case "edit.redo":
        return takeBack(doc.redo, doc.undo);
    }
    const { overwrite, ...rest } = params;
    const allowed = command.params.properties?.overwrite ? params : rest;
    return as(by, overwrite === true, async () => {
      if (command.changes) return (await change(id, allowed)) ?? null;
      const answer = (await options.module.run(id, allowed)) ?? null;
      if (id !== "document.inspect") return answer;
      const documents = options.tabs && { documents: docs.map((d, index) => ({ index, path: d.path, unsaved: d.now !== d.saved, shown: d === doc })) };
      return { ...(answer as object), ...documents, path: state.path, files: inApp ? docs.flatMap((d) => d.path ?? []) : [], unsaved: state.unsaved };
    });
  });
}

/** A command that the person gives, with a button or a key. */
export function runCommand(id: string, params?: Params): void {
  execute(id, params).catch((error) => {
    if (error instanceof NotNow) return;
    const message = String(error instanceof Error ? error.message : error);
    options.say(message, true, message === OTHER_TAB ? "tab" : message.startsWith("Nothing was saved. Someone else") ? "clash" : undefined);
  });
}
