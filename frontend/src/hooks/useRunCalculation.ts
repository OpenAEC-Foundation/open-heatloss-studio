import { useCallback } from "react";

import { execute } from "../openaec-kit/session";
import { useProjectStore } from "../store/projectStore";

/**
 * Calculate the heat loss, for every button that does. Gives whether it worked; if not, the message is in the store
 * (`error`), and the shell shows it.
 */
export function useRunCalculation(): () => Promise<boolean> {
  return useCallback(async () => {
    useProjectStore.setState({ isCalculating: true, error: null });
    try {
      await execute("calculation.run");
      return true;
    } catch (err) {
      useProjectStore.getState().setError(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      useProjectStore.setState({ isCalculating: false });
    }
  }, []);
}
