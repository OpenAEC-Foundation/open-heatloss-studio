import { runCommand } from "../openaec-kit/session";
import type { CatalogueEntry } from "./constructionCatalogue";

/** A construction of the catalogue as one of the project: the parameters of `construction.add`. */
export const asProjectConstruction = ({ id, name, category, materialType, verticalPosition, layers, uValue }: CatalogueEntry) => ({
  name, category, materialType, verticalPosition, layers: layers ?? [], uValue, catalogueSourceId: id,
});

export const copyFromCatalogue = (entry: CatalogueEntry) => runCommand("construction.add", asProjectConstruction(entry));
