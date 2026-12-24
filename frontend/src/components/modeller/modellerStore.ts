/**
 * The drawing, the constructions of the project and what came from an import, as the screen shows them. It is a part of the
 * document (module/document.ts): the commands `model.*`, `construction.*` and `project.import` change it.
 */
import { create } from "zustand";

import { emptyModel, type Model } from "../../module/document";
import { getProject } from "../../module/module";
import { subscribe } from "../../openaec-kit/session";

export const useModellerStore = create<Model>()(() => emptyModel());

subscribe(() => {
  const { model } = getProject();
  // rcDraft is not always there, so it has to be taken away too.
  useModellerStore.setState({ rcDraft: undefined, ...model });
});
