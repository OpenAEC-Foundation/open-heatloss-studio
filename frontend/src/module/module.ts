// The module of the tool: its document, and what every command does to it. The screen, the command line, an assistant and the
// API all come here (openaec/GIDS.md). It runs in the window and without one, so nothing here or in what it imports
// touches window, document, React, a store of the screen or @tauri-apps.
import type { Params } from "../openaec-kit/session";
import { commands, needed } from "./commands";
import { setProjectMaterials } from "../lib/materialsDatabase";
import { emptyDocument, type HeatlossDocument } from "./document";
import { isOurs, readIfcx, writeIfcx } from "./ifcx";
import { ready } from "./library";
import { unknownMaterials, withMaterials } from "./materials";
import { ENVELOPE_NS, readOlder, writeOlder } from "./older";
import { SEPARATE } from "./schemas";

export const separate = SEPARATE;

let project = emptyDocument();

/** The document, for the screen: read it again when `subscribe` of the session calls. */
export const getProject = () => project;

function show(doc: HeatlossDocument) {
  // Whoever looks up a material gets the one of this project.
  setProjectMaterials(doc.materials);
  project = doc;
}

export function create(): void {
  show(emptyDocument());
}

export function open(text: string, kind: string): void {
  // An .ifcenergy file that was renamed to .ifcx still opens.
  const older = kind !== "ifcx" || (!isOurs(text) && text.includes(`"${ENVELOPE_NS}"`));
  const doc = older && !isOurs(text) ? readOlder(text) : readIfcx(text);
  setProjectMaterials(doc.materials);
  show(withMaterials(doc));
}

export function write(kind: string): string {
  return kind === "ifcx" ? writeIfcx(project) : writeOlder(project, kind);
}

export async function run(id: string, params: Params): Promise<unknown> {
  const command = commands[id];
  if (!command) throw new Error(`Unknown command ${id}.`);
  needed(id, params);
  // A file of an older version can have a material of the library that was not read yet.
  if (unknownMaterials(project) || id === "construction.update") await ready();
  const done = await command(project, params);
  const [doc, answer] = Array.isArray(done) ? done : [done, undefined];
  if (doc !== project) {
    if (unknownMaterials(doc)) await ready();
    show(withMaterials(doc));
  }
  return answer;
}
