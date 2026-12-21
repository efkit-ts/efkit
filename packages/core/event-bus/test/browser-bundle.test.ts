import { fileURLToPath } from "node:url";
import { build } from "vite";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../../../../", import.meta.url));
const source = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url));

describe("browser bundle", () => {
  it("bundles @efkit/event-bus for the browser without Node built-ins", async () => {
    const result = await build({
      configFile: false,
      logLevel: "silent",
      root,
      plugins: [
        {
          name: "virtual-entry",
          resolveId(id) {
            return id === "virtual:event-bus-entry" ? `\0${id}` : undefined;
          },
          load(id) {
            if (id !== "\0virtual:event-bus-entry") {
              return undefined;
            }
            return [
              'import { createBus } from "@efkit/event-bus";',
              "class Handler { handle() { return 'browser'; } }",
              "const bus = createBus({ before: [], after: [] }, { handlers: [Handler] });",
              "export const result = bus.dispatch(new Handler());",
            ].join("\n");
          },
        },
      ],
      resolve: {
        alias: {
          "@efkit/event-bus": source("core/event-bus/src/index.ts"),
          "@efkit/core/contracts": source("core/core/src/contracts.ts"),
          "@efkit/core/extension": source("core/core/src/extension.ts"),
          "@efkit/core/runtime": source("core/core/src/runtime.ts"),
          "@efkit/core": source("core/core/src/index.ts"),
          "@efkit/utils": source("core/utils/src/index.ts"),
        },
      },
      build: {
        write: false,
        target: "es2022",
        minify: false,
        rollupOptions: {
          input: "virtual:event-bus-entry",
        },
      },
    });
    const outputs = Array.isArray(result) ? result : [result];
    const chunks = outputs.flatMap((output) =>
      "output" in output ? output.output.filter((item) => item.type === "chunk") : [],
    );
    expect(chunks.length).toBeGreaterThan(0);
    expect(chunks.some((chunk) => chunk.code.includes("EventBus"))).toBe(true);
  }, 60_000);
});
