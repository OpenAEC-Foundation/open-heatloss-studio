/** The reconstruction of a building from an IFC file: what runs and what came out, and its commands (`reconstruction.*`). */
import { create } from "zustand";
import {
  compareWithPyrevit, flattenFaces, parsePyrevitJson, serializeFacesToCsv, type ComparisonResult,
} from "../lib/ifcReconstruction/report";
import type { ProgressEvent, ReconstructionResult } from "../lib/ifcReconstruction/types";
import { NotNow, onCommand } from "../openaec-kit/session";
import { runIfcReconstructionInWorker } from "../workers/ifcReconstruction.client";

interface ReconstructionStore {
  running: AbortController | null;
  progress: ProgressEvent | null;
  error: string | null;
  result: ReconstructionResult | null;
  comparison: ComparisonResult | null;
}

export const useReconstructionStore = create<ReconstructionStore>()(() => ({ running: null, progress: null, error: null, result: null, comparison: null }));
const { getState, setState } = useReconstructionStore;

const result = () => {
  const { result } = getState();
  if (!result) throw new Error("There is no reconstruction yet: reconstruction.run makes one.");
  return result;
};

export function startReconstructionCommands(): void {
  onCommand("reconstruction.run", async ({ path, maaiveldMM }, _by, host) => {
    if (getState().running) throw new Error("A reconstruction is running; reconstruction.stop stops it.");
    const running = new AbortController();
    setState({ running, progress: null, error: null, result: null, comparison: null });
    try {
      const bytes = await host.readBytes(String(path));
      const made = await runIfcReconstructionInWorker(
        bytes.slice().buffer as ArrayBuffer,
        typeof maaiveldMM === "number" ? { maaiveldMM } : {},
        (progress) => setState({ progress }),
        running.signal,
      );
      setState({ result: made });
      return { meta: made.meta, storeys: made.storeys, surfaces: flattenFaces(made) };
    } catch (error) {
      if (running.signal.aborted) throw new NotNow("The reconstruction was stopped.");
      setState({ error: error instanceof Error ? error.message : String(error) });
      throw error;
    } finally {
      setState({ running: null });
    }
  });
  onCommand("reconstruction.stop", () => {
    const { running } = getState();
    if (!running) throw new NotNow("No reconstruction is running.");
    running.abort();
  });
  onCommand("reconstruction.export", async ({ path }, _by, host) => ({ path: await host.writeText(String(path), "csv", serializeFacesToCsv(flattenFaces(result()))) }));
  onCommand("reconstruction.compare", async ({ path }, _by, host) => {
    const comparison = compareWithPyrevit(result(), parsePyrevitJson(JSON.parse(await host.readText(String(path)))));
    setState({ comparison });
    return comparison;
  });
}
