import { TypeScriptGenerator } from "@asyncapi/modelina";
import { Parser } from "@asyncapi/parser";

function pascal(value: string) {
  const words = value
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean);
  const name = words.map((word) => word[0]!.toUpperCase() + word.slice(1)).join("");
  return /^[A-Za-z_]/.test(name) ? name : `Message${name}`;
}

export async function asyncApiTypes(text: string) {
  const { document, diagnostics } = await new Parser().parse(text);
  if (!document) {
    throw new Error(
      diagnostics.map((item) => item.message).join("; ") || "invalid AsyncAPI document",
    );
  }
  const generator = new TypeScriptGenerator({
    modelType: "interface",
    enumType: "union",
    mapType: "indexedObject",
    rawPropertyNames: true,
  });
  const models = new Map<string, string>();
  const used = new Map<string, string>();
  const channels = new Map<string, Set<string>>();
  const tasks: { name: string; payload: object }[] = [];
  for (const channel of document.channels().all()) {
    const address = channel.address() ?? channel.id();
    const names = channels.get(address) ?? new Set<string>();
    for (const message of channel.messages().all()) {
      const id = message.id();
      const schema = message.payload();
      if (!schema) {
        throw new Error(`Message ${id} has no payload`);
      }
      let name = pascal(id);
      const identity = `${channel.id()}:${id}`;
      if (used.has(name) && used.get(name) !== identity) {
        name += pascal(channel.id());
      }
      if (used.has(name) && used.get(name) !== identity) {
        throw new Error(`Message name collision: ${used.get(name)} and ${identity}`);
      }
      used.set(name, identity);
      const payload = schema.json();
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
        throw new Error(`Message ${id} has an unsupported payload schema`);
      }
      names.add(name);
      tasks.push({ name, payload });
    }
    if (names.size) {
      channels.set(address, names);
    }
  }
  const results = await Promise.allSettled(
    tasks.map(({ name, payload }) => generator.generate({ ...payload, title: name })),
  );
  for (const [index, result] of results.entries()) {
    const { name } = tasks[index]!;
    if (result.status === "rejected") {
      throw result.reason;
    }
    const generated = result.value;
    if (!generated.some((model) => model.modelName === name)) {
      throw new Error(`Cannot generate payload type ${name}`);
    }
    for (const model of generated) {
      const content = `export ${model.result}`;
      const previous = models.get(model.modelName);
      if (previous !== undefined && previous !== content) {
        throw new Error(`Model name collision: ${model.modelName}`);
      }
      models.set(model.modelName, content);
    }
  }
  if (!channels.size) {
    throw new Error("AsyncAPI document has no channel messages");
  }
  const map = [...channels]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([address, names]) => `  ${JSON.stringify(address)}: ${[...names].join(" | ")};`)
    .join("\n");
  return `${[...models.values()].join("\n\n")}\n\nexport interface Channels {\n${map}\n}\n`;
}
