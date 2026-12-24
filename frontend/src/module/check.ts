// Whether the parameters of a command are right, all the way down. openaec-command looks at the first level; a wrong word deeper in
// an element or an installation would get into the file, and the calculation would refuse the project later.
import list from "./commands.json";

interface Schema {
  type?: string;
  enum?: unknown[];
  properties?: Record<string, Schema>;
  required?: string[];
  additionalProperties?: boolean;
  items?: Schema;
  anyOf?: Schema[];
  minimum?: number;
  maximum?: number;
}

const params = new Map((list as unknown as { id: string; params: Schema }[]).map((c) => [c.id, c.params]));
/** Lists whose items take the parameters of another command. */
const ITEMS: Record<string, [string, string[], string[]]> = {
  "room.add.constructions": ["element.add", ["roomId"], ["id"]],
  "construction.addAll.constructions": ["construction.add", [], ["id"]],
  "project.import.constructions": ["construction.add", [], ["id"]],
  "model.changeRooms.add": ["model.addRoom", [], []],
  "model.changeRooms.update": ["model.updateRoom", [], []],
  "model.import.rooms": ["model.addRoom", [], ["id"]],
  "model.import.windows": ["model.addWindow", [], ["id"]],
  "model.import.doors": ["model.addDoor", [], ["id"]],
};

const KIND: Record<string, (v: unknown) => boolean> = {
  string: (v) => typeof v === "string",
  number: (v) => typeof v === "number" && Number.isFinite(v),
  integer: (v) => Number.isInteger(v),
  boolean: (v) => typeof v === "boolean",
  array: Array.isArray,
  object: (v) => typeof v === "object" && v !== null && !Array.isArray(v),
};

function wrong(schema: Schema, value: unknown, at: string): string | null {
  if (schema.anyOf) return schema.anyOf.some((one) => !wrong(one, value, at)) ? null : `${at} is not one of the kinds it can be.`;
  if (schema.enum && !schema.enum.includes(value)) return `${at} is one of ${schema.enum.join(", ")}, not ${JSON.stringify(value)}.`;
  if (schema.type && !KIND[schema.type]?.(value)) return `${at} is not a ${schema.type}.`;
  if (schema.minimum !== undefined && (value as number) < schema.minimum) return `${at} is at least ${schema.minimum}.`;
  if (schema.maximum !== undefined && (value as number) > schema.maximum) return `${at} is at most ${schema.maximum}.`;
  if (Array.isArray(value)) return first(value.map((one, i) => (schema.items ? wrong(schema.items, one, `${at}[${i}]`) : null)));
  const { properties } = schema;
  if (!properties || typeof value !== "object" || value === null) return null;
  const fields = Object.entries(value).filter(([, v]) => v !== undefined && v !== null);
  const missing = schema.required?.find((name) => !fields.some(([field]) => field === name));
  if (missing) return `${at} needs ${missing}.`;
  return first(fields.map(([name, v]) => (properties[name] ? wrong(properties[name], v, `${at}.${name}`) : schema.additionalProperties === false ? `${at} has no ${name}.` : null)));
}

const first = (found: (string | null)[]) => found.find((one) => one) ?? null;

export function check(id: string, given: Record<string, unknown>): void {
  const schema = params.get(id);
  if (!schema) throw new Error(`Unknown command ${id}.`);
  let why = wrong(schema, given, id);
  // What a new thing cannot do without cannot be taken away from one either. A room and an element have a usual value for it.
  const making = /^(room|element)\./.test(id) ? undefined : params.get(id.replace(/\.update/, ".add"));
  const gone = making !== schema && making?.required?.find((name) => name in given && given[name] == null);
  if (gone) why = `${id}: ${gone} cannot be taken away.`;
  for (const [name, value] of Object.entries(given)) {
    const as = ITEMS[`${id}.${name}`];
    if (why || !as || !Array.isArray(value)) continue;
    const [command, without, extra] = as;
    const of = params.get(command)!;
    const items: Schema = {
      type: "object",
      additionalProperties: false,
      required: of.required?.filter((r) => !without.includes(r)),
      properties: { ...of.properties, ...Object.fromEntries(extra.map((name) => [name, { type: "string" }])) },
    };
    why = wrong({ items }, value, `${id}.${name}`);
  }
  if (why) throw new Error(why);
}
