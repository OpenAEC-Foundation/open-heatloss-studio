/** What versions before the commands kept in the browser for the app, and now has another place. localStorage stays as it is. */
import { loadLibrary } from "../module/library";
import { changed, stable } from "../module/document";
import { getProject } from "../module/module";
import { host } from "../openaec-kit/host";
import { execute } from "../openaec-kit/session";
import { DEFAULT_RAINWATER, DEFAULT_RAMP, newRoofSurface } from "../types/inputs";
import type { HellingbaanInput } from "../types/hellingbaan";
import type { HwaInput } from "../types/hwa";
import { keepNow } from "./keepDocuments";
import { isTauri } from "./backend";
import { readStoredLibrary } from "./browserCalls";

const MOVED = "ohs-calculations-moved";

/** The library of the user. In the browser it is still in localStorage; the app has a file now, that the command line reads too. */
export async function startLibrary(): Promise<void> {
  const before = isTauri() ? readStoredLibrary() : null;
  if (before && (await host.call("library_read")) === null) await host.call("library_write", before);
  await loadLibrary();
  // The command line or another window can have changed it.
  window.addEventListener("focus", () => void loadLibrary().catch(() => {}));
}

const stored = <T>(key: string): T | undefined => {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? "null") as { state?: T } | null)?.state;
  } catch {
    return undefined;
  }
};

/** Put the rainwater drains and the ramp that the app had in the project in front, once. True when there was something. */
export async function moveCalculations(): Promise<boolean> {
  if (localStorage.getItem(MOVED)) return false;
  let moved = false;
  const hwa = stored<HwaInput>("ohs-hwa");
  const hasSettings = hwa && (hwa.rainIntensityLpMinM2 !== undefined && hwa.rainIntensityLpMinM2 !== DEFAULT_RAINWATER.rainIntensityLpMinM2
    || hwa.systemMode !== undefined && hwa.systemMode !== DEFAULT_RAINWATER.systemMode
    || hwa.uvSystemCapacityLpMin != null && hwa.uvSystemCapacityLpMin !== DEFAULT_RAINWATER.uvSystemCapacityLpMin);
  if (hwa && (hwa.surfaces?.length || hasSettings)) {
    const { rainIntensityLpMinM2 = DEFAULT_RAINWATER.rainIntensityLpMinM2, systemMode = DEFAULT_RAINWATER.systemMode, uvSystemCapacityLpMin } = hwa;
    const existing = getProject().rainwater;
    const settings = { rainIntensityLpMinM2, systemMode, uvSystemCapacityLpMin };
    if (existing && stable({ ...existing, surfaces: [] }) !== stable(changed(DEFAULT_RAINWATER, settings, DEFAULT_RAINWATER))) {
      throw new Error("De bestaande instellingen voor hemelwater wijken af. De oude berekening is nog niet overgenomen.");
    }
    if (!existing) {
      await execute("rainwater.update", settings);
      moved = true;
    }
    // A previous attempt can have stopped halfway through the list. Resume only after
    // checking the roofs already present, never replacing an unrelated calculation.
    const roofs = hwa.surfaces ?? [];
    for (const [index, surface] of roofs.entries()) {
      const { name, areaInputMode, lengthM, widthM, areaM2, pitchDeg, flatRoofFinish, facadeContributionM2, downpipeCount, afschotMmPerM } = surface;
      const fields = { name, areaInputMode, lengthM, widthM, areaM2, pitchDeg, flatRoofFinish, facadeContributionM2, downpipeCount, afschotMmPerM };
      const kept = existing?.surfaces[index];
      if (kept) {
        const defaults = newRoofSurface(kept.id, index + 1);
        if (stable(kept) !== stable(changed(defaults, fields, defaults))) {
          throw new Error(`Dakvlak ${index + 1} wijkt af. De oude hemelwaterberekening is nog niet overgenomen.`);
        }
        continue;
      }
      try {
        await execute("rainwater.addSurface", fields);
        moved = true;
      } catch (error) {
        throw new Error(`Dakvlak ${index + 1} (${name ?? ""}) en volgende dakvlakken zijn nog niet overgenomen. ${String(error)}`);
      }
    }
  }
  const ramp = stored<HellingbaanInput>("ohs-hellingbaan");
  if (ramp && !getProject().ramp) {
    const { hoogteMm, garageTypeId, metOvergang, breedteMm, hellingOverridePercent } = { ...DEFAULT_RAMP, ...ramp };
    const usual = hoogteMm === DEFAULT_RAMP.hoogteMm && garageTypeId === DEFAULT_RAMP.garageTypeId && metOvergang === DEFAULT_RAMP.metOvergang
      && breedteMm === DEFAULT_RAMP.breedteMm && hellingOverridePercent == null;
    if (!usual) {
      await execute("ramp.update", { hoogteMm, garageTypeId, metOvergang, breedteMm, hellingOverridePercent });
      moved = true;
    }
  }
  if (hwa || ramp) {
    await keepNow();
    localStorage.setItem(MOVED, "1");
  }
  return moved;
}

