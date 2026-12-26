// Writes openaec/everything.ifcx again, with the real program: node frontend/scripts/everything.mjs target/debug/heatloss-cli
// Do this when the app can make something new and src/module/everything.ts has it. CI checks that file with check_tool.py.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { makeEverything } from "../src/module/everything.ts";

const file = resolve(dirname(fileURLToPath(import.meta.url)), "../../openaec/everything.ifcx");
const server = spawn(resolve(process.argv[2]), ["serve", "--write-root", dirname(file)], { stdio: ["pipe", "pipe", "inherit"] });
try {
  const [line] = await once(server.stdout, "data");
  const { url, key } = JSON.parse(line);
  const run = async (id, params) => {
    const answer = await fetch(`${url}/v1/tools/${id}`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` }, body: JSON.stringify(params) });
    const body = await answer.json();
    if (!answer.ok) throw new Error(`${id}: ${JSON.stringify(body)}`);
    return body;
  };
  await makeEverything(run);
  await run("calculation.run", {});
  rmSync(file, { force: true });
  await run("file.save", { path: file });
} finally {
  server.kill();
}
