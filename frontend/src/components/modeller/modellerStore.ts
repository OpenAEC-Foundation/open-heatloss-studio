/**
 * Zustand store for modeller model data.
 *
 * Manages rooms, windows, doors, underlay, construction assignments,
 * and undo/redo history.
 */
import { create } from "zustand";
import { persist } from "zustand/middleware";

import type { ModelRoom, ModelWindow, ModelDoor, WallBoundaryType, ProjectConstruction, ImportedBoundary, ImportGeometry } from "./types";
import { buildLayerName, type CatalogueEntry } from "../../lib/constructionCatalogue";
import { normalizeProjectConstructionUValue } from "./projectConstructionUtils";
import { EXAMPLE_ROOMS, EXAMPLE_WINDOWS } from "./exampleData";

// ---------------------------------------------------------------------------
// Data migration helpers
// ---------------------------------------------------------------------------

/** Maximum realistic layer thickness in mm (2 meters). */
const MAX_REALISTIC_THICKNESS_MM = 2000;

/**
 * Fix IFC-imported layer thicknesses that are 1000x too large.
 *
 * This happens when the IFC unit detector fails and defaults to
 * meters→mm (×1000), but the file already uses mm. E.g. 160mm
 * becomes 160000mm. We detect this by checking if ANY layer exceeds
 * MAX_REALISTIC_THICKNESS_MM and all exceed it — then divide by 1000.
 */
function migrateProjectConstructions(
  pcs: ProjectConstruction[],
): ProjectConstruction[] {
  return pcs.map((pc) => {
    if (pc.layers.length === 0) return pc;

    // Check if all non-zero layers exceed the threshold
    const nonZero = pc.layers.filter((l) => l.thickness > 0);
    if (nonZero.length === 0) return pc;

    const allOversized = nonZero.every(
      (l) => l.thickness > MAX_REALISTIC_THICKNESS_MM,
    );
    if (!allOversized) return pc;

    // Fix: divide by 1000 and regenerate name
    const fixedLayers = pc.layers.map((l) => ({
      ...l,
      thickness: l.thickness > 0
        ? Math.round((l.thickness / 1000) * 10) / 10
        : 0,
    }));

    return {
      ...pc,
      layers: fixedLayers,
      name: buildLayerName(fixedLayers),
    };
  });
}

// ---------------------------------------------------------------------------
// Underlay
// ---------------------------------------------------------------------------

export interface UnderlayImage {
  dataUrl: string;
  fileName: string;
  /** Position in mm (top-left corner). */
  x: number;
  y: number;
  /** Display size in mm. */
  width: number;
  height: number;
  opacity: number;
  rotation: number;
  locked: boolean;
}

// ---------------------------------------------------------------------------
// History snapshot (for undo/redo)
// ---------------------------------------------------------------------------

interface Snapshot {
  rooms: ModelRoom[];
  windows: ModelWindow[];
  doors: ModelDoor[];
  projectConstructions: ProjectConstruction[];
}

function takeSnapshot(state: {
  rooms: ModelRoom[];
  windows: ModelWindow[];
  doors: ModelDoor[];
  projectConstructions: ProjectConstruction[];
}): Snapshot {
  return {
    rooms: structuredClone(state.rooms),
    windows: structuredClone(state.windows),
    doors: structuredClone(state.doors),
    projectConstructions: structuredClone(state.projectConstructions),
  };
}

// ---------------------------------------------------------------------------
// Store interface
// ---------------------------------------------------------------------------

const MAX_HISTORY = 50;

interface ModellerStore {
  // Model data
  rooms: ModelRoom[];
  windows: ModelWindow[];
  doors: ModelDoor[];

  // Project constructions (per-project layer-based constructions)
  projectConstructions: ProjectConstruction[];

  // Underlay
  underlay: UnderlayImage | null;

  // Construction assignments: "roomId:wallIndex" -> catalogueEntryId or projectConstructionId
  wallConstructions: Record<string, string>;
  floorConstructions: Record<string, string>;
  roofConstructions: Record<string, string>;

  // Wall boundary type overrides: "roomId:wallIndex" -> WallBoundaryType
  wallBoundaryTypes: Record<string, WallBoundaryType>;

  // Imported thermal boundaries (from Revit thermal import)
  importedBoundaries: ImportedBoundary[];

  /**
   * Real 3D geometry from a thermal import (v1.1): true room polygons,
   * true-north, and per-surface vertices. Consumed by `deriveModelRooms`
   * (real boundary instead of derived rectangle) and reserved for step 3b
   * (true-north rotation, north arrow, heatmap). `null` when no import has
   * supplied geometry. All coordinates are in METERS.
   */
  importGeometry: ImportGeometry | null;

  // History (not persisted)
  _past: Snapshot[];
  _future: Snapshot[];

  // Room CRUD
  addRoom: (room: Omit<ModelRoom, "id">) => string;
  updateRoom: (id: string, updates: Partial<Omit<ModelRoom, "id">>) => void;
  removeRoom: (id: string) => void;

  // Window CRUD
  addWindow: (win: ModelWindow) => void;
  updateWindow: (roomId: string, wallIndex: number, offset: number, updates: Partial<ModelWindow>) => void;
  removeWindow: (roomId: string, wallIndex: number, offset: number) => void;

  // Door CRUD
  addDoor: (door: ModelDoor) => void;
  removeDoor: (roomId: string, wallIndex: number, offset: number) => void;

  // Underlay
  setUnderlay: (underlay: UnderlayImage | null) => void;
  updateUnderlay: (updates: Partial<UnderlayImage>) => void;

  // Construction assignment
  assignWallConstruction: (roomId: string, wallIndex: number, entryId: string | null) => void;
  assignFloorConstruction: (roomId: string, entryId: string | null) => void;
  assignRoofConstruction: (roomId: string, entryId: string | null) => void;

  // Wall boundary type
  assignWallBoundaryType: (roomId: string, wallIndex: number, boundaryType: WallBoundaryType) => void;

  // Imported boundaries
  setImportedBoundaries: (boundaries: ImportedBoundary[]) => void;
  clearImportedBoundaries: () => void;

  // Imported real geometry (v1.1)
  setImportGeometry: (geometry: ImportGeometry | null) => void;
  clearImportGeometry: () => void;

  // Project construction CRUD
  addProjectConstruction: (construction: Omit<ProjectConstruction, "id">) => string;
  updateProjectConstruction: (id: string, updates: Partial<Omit<ProjectConstruction, "id">>) => void;
  removeProjectConstruction: (id: string) => void;
  importProjectConstructions: (constructions: Omit<ProjectConstruction, "id">[]) => void;
  /**
   * Replace the entire project construction list with the given entries,
   * preserving their IDs. Used by envelope import to restore the exact
   * project constructions that were present at export time — IDs must be
   * kept so that `room.constructions[].project_construction_id` references
   * remain valid. Clears undo/redo history since import is a hard reset.
   */
  replaceProjectConstructions: (constructions: ProjectConstruction[]) => void;

  /**
   * Copy a catalogue entry into the project library.
   * If already copied (same catalogueSourceId), returns existing project ID.
   * Entries zonder lagen (kozijnen/vullingen zoals triple-glas, buitendeur)
   * worden ook gekopieerd — de directe `uValue` wordt meegenomen.
   */
  copyFromCatalogue: (entry: CatalogueEntry) => string;

  /**
   * Ensure a ProjectConstruction exists for a given fingerprint.
   * If one already matches (name + category + materialType), returns its ID.
   * Otherwise creates a new one and returns the ID.
   */
  ensureProjectConstruction: (data: {
    name: string;
    category: import("../../lib/constructionCatalogue").CatalogueCategory;
    materialType: import("../../types").MaterialType;
    verticalPosition: import("../../types").VerticalPosition;
    layers: import("../../lib/constructionCatalogue").CatalogueLayer[];
    uValue?: number;
    catalogueSourceId?: string;
  }) => string;

  // History
  undo: () => void;
  redo: () => void;

  // Bulk import (replaces all model data in one undo step)
  rcDraft?: import("../../lib/rcDraft").RcDraft;
  importModel: (rooms: ModelRoom[], windows?: ModelWindow[], doors?: ModelDoor[]) => void;

  // Utility
  nextRoomId: (floor: number) => string;
  resetToExample: () => void;
}

/** Generate next room ID like "0.07" for the given floor. */
function generateNextRoomId(rooms: ModelRoom[], floor: number): string {
  const prefix = `${floor}.`;
  let maxNum = 0;
  for (const r of rooms) {
    if (r.id.startsWith(prefix)) {
      const num = parseInt(r.id.slice(prefix.length), 10);
      if (!isNaN(num) && num > maxNum) maxNum = num;
    }
  }
  return `${floor}.${String(maxNum + 1).padStart(2, "0")}`;
}

/** Push current state onto undo stack (call before mutations). */
function pushUndo(state: ModellerStore): Pick<ModellerStore, "_past" | "_future"> {
  const snap = takeSnapshot(state);
  const past = [...state._past, snap];
  if (past.length > MAX_HISTORY) past.shift();
  return { _past: past, _future: [] };
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export const useModellerStore = create<ModellerStore>()(
  persist(
    (set, get) => ({
      rooms: [...EXAMPLE_ROOMS],
      windows: [...EXAMPLE_WINDOWS],
      doors: [],
      rcDraft: undefined,
      projectConstructions: [],
      underlay: null,
      wallConstructions: {},
      floorConstructions: {},
      roofConstructions: {},
      wallBoundaryTypes: {},
      importedBoundaries: [],
      importGeometry: null,
      _past: [],
      _future: [],

      // -- Room CRUD --
      addRoom: (room) => {
        const state = get();
        const id = generateNextRoomId(state.rooms, room.floor);
        const newRoom: ModelRoom = { ...room, id };
        set({
          ...pushUndo(state),
          rooms: [...state.rooms, newRoom],
        });
        return id;
      },

      updateRoom: (id, updates) => {
        const state = get();
        set({
          ...pushUndo(state),
          rooms: state.rooms.map((r) => (r.id === id ? { ...r, ...updates } : r)),
        });
      },

      removeRoom: (id) => {
        const state = get();
        set({
          ...pushUndo(state),
          rooms: state.rooms.filter((r) => r.id !== id),
          windows: state.windows.filter((w) => w.roomId !== id),
          doors: state.doors.filter((d) => d.roomId !== id),
        });
      },

      // -- Window CRUD --
      addWindow: (win) => {
        const state = get();
        set({
          ...pushUndo(state),
          windows: [...state.windows, win],
        });
      },

      updateWindow: (roomId, wallIndex, offset, updates) => {
        const state = get();
        set({
          ...pushUndo(state),
          windows: state.windows.map((w) =>
            w.roomId === roomId && w.wallIndex === wallIndex && Math.abs(w.offset - offset) < 1
              ? { ...w, ...updates }
              : w,
          ),
        });
      },

      removeWindow: (roomId, wallIndex, offset) => {
        const state = get();
        set({
          ...pushUndo(state),
          windows: state.windows.filter(
            (w) => !(w.roomId === roomId && w.wallIndex === wallIndex && Math.abs(w.offset - offset) < 1),
          ),
        });
      },

      // -- Door CRUD --
      addDoor: (door) => {
        const state = get();
        set({
          ...pushUndo(state),
          doors: [...state.doors, door],
        });
      },

      removeDoor: (roomId, wallIndex, offset) => {
        const state = get();
        set({
          ...pushUndo(state),
          doors: state.doors.filter(
            (d) => !(d.roomId === roomId && d.wallIndex === wallIndex && Math.abs(d.offset - offset) < 1),
          ),
        });
      },

      // -- Underlay --
      setUnderlay: (underlay) => set({ underlay }),
      updateUnderlay: (updates) => {
        const state = get();
        if (!state.underlay) return;
        set({ underlay: { ...state.underlay, ...updates } });
      },

      // -- Construction assignment --
      assignWallConstruction: (roomId, wallIndex, entryId) => {
        const key = `${roomId}:${wallIndex}`;
        set((state) => {
          const next = { ...state.wallConstructions };
          if (entryId) next[key] = entryId;
          else delete next[key];
          return { wallConstructions: next };
        });
      },
      assignFloorConstruction: (roomId, entryId) => {
        set((state) => {
          const next = { ...state.floorConstructions };
          if (entryId) next[roomId] = entryId;
          else delete next[roomId];
          return { floorConstructions: next };
        });
      },
      assignRoofConstruction: (roomId, entryId) => {
        set((state) => {
          const next = { ...state.roofConstructions };
          if (entryId) next[roomId] = entryId;
          else delete next[roomId];
          return { roofConstructions: next };
        });
      },
      // -- Wall boundary type --
      assignWallBoundaryType: (roomId, wallIndex, boundaryType) => {
        const key = `${roomId}:${wallIndex}`;
        set((state) => {
          const next = { ...state.wallBoundaryTypes };
          if (boundaryType === "auto") delete next[key];
          else next[key] = boundaryType;
          return { wallBoundaryTypes: next };
        });
      },

      // -- Imported boundaries --
      setImportedBoundaries: (boundaries) => set({ importedBoundaries: boundaries }),
      clearImportedBoundaries: () => set({ importedBoundaries: [] }),

      // -- Imported real geometry (v1.1) --
      setImportGeometry: (geometry) => set({ importGeometry: geometry }),
      clearImportGeometry: () => set({ importGeometry: null }),

      // -- Project construction CRUD --
      addProjectConstruction: (construction) => {
        const state = get();
        const id = `proj-${crypto.randomUUID()}`;
        set({
          ...pushUndo(state),
          projectConstructions: [
            ...state.projectConstructions,
            { ...construction, id },
          ],
        });
        return id;
      },

      updateProjectConstruction: (id, updates) => {
        const state = get();
        set({
          ...pushUndo(state),
          projectConstructions: state.projectConstructions.map((c) =>
            c.id === id ? { ...c, ...updates } : c,
          ),
        });
      },

      removeProjectConstruction: (id) => {
        const state = get();
        // Clean up any assignment references pointing to this construction
        const cleanRecord = (rec: Record<string, string>) => {
          const next: Record<string, string> = {};
          for (const [k, v] of Object.entries(rec)) {
            if (v !== id) next[k] = v;
          }
          return next;
        };
        set({
          ...pushUndo(state),
          projectConstructions: state.projectConstructions.filter(
            (c) => c.id !== id,
          ),
          wallConstructions: cleanRecord(state.wallConstructions),
          floorConstructions: cleanRecord(state.floorConstructions),
          roofConstructions: cleanRecord(state.roofConstructions),
        });
      },

      copyFromCatalogue: (entry) => {
        const state = get();
        // Check if already copied
        const existing = state.projectConstructions.find(
          (c) => c.catalogueSourceId === entry.id,
        );
        if (existing) return existing.id;

        // Copy as new project construction. Voor entries zonder lagen
        // (kozijnen/vullingen zoals triple-glas, buitendeur) bewaren we de
        // directe uValue, anders gaat de U-waarde verloren.
        const layers = structuredClone(entry.layers ?? []);
        const id = `proj-${crypto.randomUUID()}`;
        set({
          ...pushUndo(state),
          projectConstructions: [
            ...state.projectConstructions,
            {
              id,
              name: entry.name,
              category: entry.category,
              materialType: entry.materialType,
              verticalPosition: entry.verticalPosition,
              layers,
              uValue: normalizeProjectConstructionUValue(layers, entry.uValue),
              catalogueSourceId: entry.id,
            },
          ],
        });
        return id;
      },

      ensureProjectConstruction: (data) => {
        const state = get();
        // Check for existing match by catalogueSourceId or by name+category
        const existing = data.catalogueSourceId
          ? state.projectConstructions.find(
              (c) => c.catalogueSourceId === data.catalogueSourceId,
            )
          : state.projectConstructions.find(
              (c) =>
                c.name === data.name &&
                c.category === data.category &&
                c.materialType === data.materialType,
            );
        if (existing) return existing.id;

        // Invariant: uValue is alleen geldig wanneer layers leeg is.
        // Normaliseer hier zodat callers niet zelf hoeven te beslissen.
        const id = `proj-${crypto.randomUUID()}`;
        const normalized: ProjectConstruction = {
          ...data,
          id,
          uValue: data.layers.length === 0 ? data.uValue : undefined,
        };
        set({
          projectConstructions: [...state.projectConstructions, normalized],
        });
        return id;
      },

      importProjectConstructions: (constructions) => {
        const state = get();
        const newEntries = constructions.map((c) => ({
          ...c,
          id: `proj-${crypto.randomUUID()}`,
        }));
        set({
          ...pushUndo(state),
          projectConstructions: [
            ...state.projectConstructions,
            ...newEntries,
          ],
        });
      },

      replaceProjectConstructions: (constructions) => {
        // Preserve IDs as-is — room.constructions[].project_construction_id
        // refers to these. Clear undo/redo because envelope import is a hard
        // reset of project state that should not be mixed with prior edits.
        set({
          projectConstructions: structuredClone(constructions),
          _past: [],
          _future: [],
        });
      },

      // -- History --
      undo: () => {
        const state = get();
        if (state._past.length === 0) return;
        const snap = takeSnapshot(state);
        const prev = state._past[state._past.length - 1]!;
        set({
          rooms: prev.rooms,
          windows: prev.windows,
          doors: prev.doors,
          projectConstructions: prev.projectConstructions,
          _past: state._past.slice(0, -1),
          _future: [...state._future, snap],
        });
      },

      redo: () => {
        const state = get();
        if (state._future.length === 0) return;
        const snap = takeSnapshot(state);
        const next = state._future[state._future.length - 1]!;
        set({
          rooms: next.rooms,
          windows: next.windows,
          doors: next.doors,
          projectConstructions: next.projectConstructions,
          _past: [...state._past, snap],
          _future: state._future.slice(0, -1),
        });
      },

      // -- Bulk import --
      importModel: (rooms, windows = [], doors = []) => {
        const state = get();
        set({
          ...pushUndo(state),
          rooms,
          windows,
          doors,
          wallConstructions: {},
          floorConstructions: {},
          roofConstructions: {},
          wallBoundaryTypes: {},
          // Note: projectConstructions are intentionally preserved during model import
        });
      },

      // -- Utility --
      nextRoomId: (floor) => generateNextRoomId(get().rooms, floor),

      resetToExample: () =>
        set({
          rooms: [...EXAMPLE_ROOMS],
          windows: [...EXAMPLE_WINDOWS],
          doors: [],
          rcDraft: undefined,
          projectConstructions: [],
          wallConstructions: {},
          floorConstructions: {},
          roofConstructions: {},
          wallBoundaryTypes: {},
          importedBoundaries: [],
          importGeometry: null,
          _past: [],
          _future: [],
        }),
    }),
    {
      name: "isso51-modeller",
      version: 2,
      partialize: (state) => ({
        rcDraft: state.rcDraft,
        rooms: state.rooms,
        windows: state.windows,
        doors: state.doors,
        projectConstructions: state.projectConstructions,
        underlay: state.underlay,
        wallConstructions: state.wallConstructions,
        floorConstructions: state.floorConstructions,
        roofConstructions: state.roofConstructions,
        wallBoundaryTypes: state.wallBoundaryTypes,
        importedBoundaries: state.importedBoundaries,
        importGeometry: state.importGeometry,
      }),
      migrate: (persisted, version) => {
        const state = persisted as Record<string, unknown>;
        if (version < 2 && Array.isArray(state.projectConstructions)) {
          state.projectConstructions = migrateProjectConstructions(
            state.projectConstructions as ProjectConstruction[],
          );
        }
        return state as never;
      },
    },
  ),
);
