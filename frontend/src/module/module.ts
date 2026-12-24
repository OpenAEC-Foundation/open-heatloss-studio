// The module of the tool: its document, and what every command does to it. The screen, the command line, an assistant and the
// API all come here (openaec/GIDS.md). It runs in the window and without one, so nothing here or in what it imports
// touches window, document, React, a store of the screen or @tauri-apps.
import type { Params } from "../openaec-kit/session";
import { commands, needed } from "./commands";
import { emptyDocument } from "./document";
import { isOurs, readIfcx, writeIfcx } from "./ifcx";
import { ENVELOPE_NS, readOlder, writeOlder } from "./older";
import { SEPARATE } from "./schemas";

export const separate = SEPARATE;

let project = emptyDocument();

/** The document, for the screen: read it again when `subscribe` of the session calls. */
export const getProject = () => project;

export function create(): void {
  project = emptyDocument();
}

export function open(text: string, kind: string): void {
  // An .ifcenergy file that was renamed to .ifcx still opens.
  const older = kind !== "ifcx" || (!isOurs(text) && text.includes(`"${ENVELOPE_NS}"`));
  project = older && !isOurs(text) ? readOlder(text) : readIfcx(text);
}

export function write(kind: string): string {
  return kind === "ifcx" ? writeIfcx(project) : writeOlder(project, kind);
}

export async function run(id: string, params: Params): Promise<unknown> {
  const command = commands[id];
  if (!command) throw new Error(`Unknown command ${id}.`);
  needed(id, params);
  const done = await command(project, params);
  if (!Array.isArray(done)) return void (project = done);
  project = done[0];
  return done[1];
}
