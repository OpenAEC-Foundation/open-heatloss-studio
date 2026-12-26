/** Form patches distinguish clearing a field from leaving it alone. The shared session
 * omits undefined parameters, so make an explicit clear part of the command first. */
import * as session from "../openaec-kit/session";

export { getState, NotNow, restore, snapshot, subscribe } from "../openaec-kit/session";

function fields(params: session.Params = {}): session.Params {
  return Object.fromEntries(Object.entries(params).map(([name, value]) => [name, value === undefined ? null : value]));
}

export const execute = (id: string, params?: session.Params) => session.execute(id, fields(params));
export const runCommand = (id: string, params?: session.Params) => session.runCommand(id, fields(params));
