// The library: the materials and constructions the user can choose from. It belongs to the app and not to a project, so it is not in
// the file; what a project uses of it is (materials.ts). Only what differs from the built-in ones is kept, by `library_read` and
// `library_write` (src-tauri/src/tool.rs, lib/browserCalls.ts): the window and the command line have the same library.
import { host } from "../openaec-kit/host";
import { newId } from "../openaec-kit/ids";
import type { Params } from "../openaec-kit/session";
import { CONSTRUCTION_CATALOGUE, type CatalogueEntry } from "../lib/constructionCatalogue";
import { MATERIALS_DATABASE, setOwnMaterials, type Material } from "../lib/materialsDatabase";
import { changed, stable } from "./document";

interface Thing { id: string; name: string; category: string; isBuiltIn?: boolean }
/** What is kept, in the shape that versions before the commands had in the browser. */
type Kept = Record<string, { modifiedBuiltIns?: unknown; deletedBuiltInIds?: unknown; [own: string]: unknown }>;

export interface Library { materials: Material[]; catalogue: CatalogueEntry[] }

const builtIn: { [K in keyof Library]: Library[K] } = { materials: MATERIALS_DATABASE, catalogue: CONSTRUCTION_CATALOGUE };
const OWN = { materials: "customMaterials", catalogue: "customEntries" } as const;

let library: Library = { ...builtIn };
let loaded = false;
const listeners = new Set<() => void>();
export const getLibrary = () => library;
/** Hear about every change of the library; gives the function that stops it. */
export const onLibrary = (listener: () => void) => { listeners.add(listener); return () => void listeners.delete(listener); };

function show(next: Library) {
  library = next;
  loaded = true;
  setOwnMaterials(next.materials.filter((m) => !m.isBuiltIn));
  listeners.forEach((listener) => listener());
}

const list = <T>(value: unknown) => (Array.isArray(value) ? (value as T[]) : []);
const defaultOf = (part: keyof Library, id: string) => (builtIn[part] as Thing[]).find((thing) => thing.id === id);
/** Without a boundary a construction is one to the outside. */
const said = (thing: Thing | undefined) => stable(thing && { ...thing, boundaryType: (thing as Partial<CatalogueEntry>).boundaryType ?? "exterior" });
/** Whether a built-in material or construction is not as it came with the app. */
export function isModified(part: keyof Library, id: string): boolean {
  const thing = (library[part] as Thing[]).find((one) => one.id === id);
  return !!thing?.isBuiltIn && said(thing) !== said(defaultOf(part, id));
}

function read(part: keyof Library, kept: Kept | null): Thing[] {
  const { modifiedBuiltIns, deletedBuiltInIds, [OWN[part]]: own } = kept?.[part] ?? {};
  const gone = new Set(list<string>(deletedBuiltInIds));
  const changed = new Map(list<Thing>(modifiedBuiltIns).map((thing) => [thing.id, thing]));
  return [...(builtIn[part] as Thing[]).filter((thing) => !gone.has(thing.id)).map((thing) => changed.get(thing.id) ?? thing), ...list<Thing>(own)];
}

const write = (part: keyof Library, things: Thing[]) => {
  const there = new Set(things.map((thing) => thing.id));
  return {
    [OWN[part]]: things.filter((thing) => !thing.isBuiltIn),
    modifiedBuiltIns: things.filter((thing) => thing.isBuiltIn && said(thing) !== said(defaultOf(part, thing.id))),
    deletedBuiltInIds: (builtIn[part] as Thing[]).filter((thing) => !there.has(thing.id)).map((thing) => thing.id),
  };
};

export async function loadLibrary(): Promise<void> {
  const kept = await host.call<Kept | null>("library_read");
  show({ materials: read("materials", kept) as Material[], catalogue: read("catalogue", kept) as CatalogueEntry[] });
}

/** Before a project uses an id that is not in it and not built in. Without a library it is just not known. */
export const ready = async () => { if (!loaded) await loadLibrary().catch((error) => console.warn("The library was not read:", error)); };

const MATERIAL = { category: "overig", brand: null, lambda: null, lambdaWet: null, mu: 1, rho: null, rdFixed: null, sdFixed: null, alpha: null, keywords: [] };
function commandsOf(part: keyof Library, what: string, usual: object) {
  /** Read it again first: another window or the command line can have changed it. */
  const change = async (to: (things: Thing[]) => Thing[]) => {
    await loadLibrary();
    const next = { ...library, [part]: to(library[part] as Thing[]) } as Library;
    await host.call("library_write", { materials: write("materials", next.materials), catalogue: write("catalogue", next.catalogue) });
    show(next);
  };
  const has = (things: Thing[], id: unknown) => {
    const found = things.find((thing) => thing.id === id);
    if (!found) throw new Error(`There is no ${what} ${String(id)} in the library.`);
    return found;
  };
  return {
    list: async ({ category, search }: Params) => {
      await loadLibrary();
      const words = String(search ?? "").toLowerCase().split(/\s+/).filter(Boolean);
      const found = (library[part] as (Thing & Partial<Material>)[]).filter((thing) => {
        const text = [thing.id, thing.name, thing.brand ?? "", ...(thing.keywords ?? [])].join(" ").toLowerCase();
        return (category == null || thing.category === category) && words.every((word) => text.includes(word));
      });
      return { [part === "materials" ? "materials" : "constructions"]: found };
    },
    add: async (fields: Params) => {
      const id = newId();
      await change((things) => [...things, changed({ ...usual, id, isBuiltIn: false } as unknown as Thing, fields, usual)]);
      return { id };
    },
    update: async ({ id, ...fields }: Params) => {
      await change((things) => { has(things, id); return things.map((thing) => (thing.id === id ? changed(thing, fields, usual) : thing)); });
    },
    duplicate: async ({ id }: Params) => {
      const made = newId();
      await change((things) => [...things, { ...has(things, id), id: made, name: `${has(things, id).name} (kopie)`, isBuiltIn: false }]);
      return { id: made };
    },
    remove: async ({ id }: Params) => change((things) => { has(things, id); return things.filter((thing) => thing.id !== id); }),
    reset: async ({ id }: Params) => {
      const first = defaultOf(part, String(id));
      if (!first) throw new Error(`There is no built-in ${what} ${String(id)}.`);
      // One that was removed comes back too.
      await change((things) => (things.some((thing) => thing.id === id) ? things.map((thing) => (thing.id === id ? first : thing)) : [...things, first]));
    },
    resetAll: async () => change(() => [...(builtIn[part] as Thing[])]),
  };
}

export const materialCommands = commandsOf("materials", "material", MATERIAL);
export const catalogueCommands = commandsOf("catalogue", "construction", {});
