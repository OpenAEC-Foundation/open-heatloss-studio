// A project has every material it uses in itself, with its values: so its file is complete on another computer, where the library
// is another one, and a later version of the app calculates with the same values.
import { ready } from "./library";
import { getLibraryMaterial } from "../lib/materialsDatabase";
import type { HeatlossDocument } from "./document";

/** The materials in the layers of the project that are not in the project yet. */
export function missingMaterials(doc: HeatlossDocument): string[] {
  const known = new Set(doc.materials.map((m) => m.id));
  const used = new Set<string>();
  const look = (layers: readonly { materialId: string; stud?: { materialId: string } | null }[] | null | undefined) => {
    for (const { materialId, stud } of layers ?? []) for (const id of [materialId, stud?.materialId]) if (id && !known.has(id)) used.add(id);
  };
  for (const room of doc.project.rooms) for (const element of room.constructions) look(element.layers);
  for (const construction of doc.model.projectConstructions) look(construction.layers);
  look(doc.model.rcDraft?.layers);
  return [...used];
}

export async function withMaterials(doc: HeatlossDocument): Promise<HeatlossDocument> {
  const missing = missingMaterials(doc);
  if (!missing.length) return doc;
  await ready();
  const added = missing.flatMap((id) => {
    const found = getLibraryMaterial(id);
    if (!found) return [];
    const { isBuiltIn: _, ...material } = found;
    return [material];
  });
  return added.length ? { ...doc, materials: [...doc.materials, ...added] } : doc;
}
