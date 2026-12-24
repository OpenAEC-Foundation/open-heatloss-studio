/** De bibliotheek van materialen en constructies (module/library.ts) op het scherm. */
import { useSyncExternalStore } from "react";
import { getLibrary, onLibrary } from "../module/library";

export const useLibrary = () => useSyncExternalStore(onLibrary, getLibrary);
