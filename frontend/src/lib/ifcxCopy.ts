import { merged } from "../openaec-kit/file";
import { getState, snapshot } from "../openaec-kit/session";
import { separate, write } from "../module/module";

/** Like Save As, keep the original file text and apply only our edits to it. */
export async function ifcxCopy(): Promise<string> {
  const { front } = getState();
  const doc = snapshot().find((item) => item.id === front);
  if (!doc) return write("ifcx");
  const { opened, now } = doc;
  if (!opened || !/\.ifcx$/i.test(opened.path)) return now;
  return opened.base === now ? opened.text : merged(opened, now, separate);
}
