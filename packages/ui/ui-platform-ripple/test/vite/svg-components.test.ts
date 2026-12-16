import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { svgComponentsPlugin } from "../../src/vite/svg-components-plugin.js";

const root = mkdtempSync(join(tmpdir(), "efkit-svg-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
mkdirSync(join(root, "assets"));
writeFileSync(join(root, "assets/logo.svg"), "<svg></svg>");

/** The plugin as Vite configures it for `root`, resolving an import to the file it names. */
function plugin() {
  const result = svgComponentsPlugin() as unknown as Record<string, (...args: never[]) => unknown>;
  (result.configResolved as (config: { root: string }) => void)({ root });
  const context = {
    resolve: async (source: string) => ({ id: join(root, source), external: false }),
  };
  const call = <A>(name: string, ...args: unknown[]) =>
    (result[name] as unknown as (this: typeof context, ...a: unknown[]) => A).call(
      context,
      ...args,
    );
  return {
    resolveId: (source: string) =>
      call<Promise<string | undefined>>("resolveId", source, undefined, {}),
    load: (id: string) => call<string | undefined>("load", id),
  };
}

describe("SVG files as Ripple components", () => {
  it("make a component of the file's markup, which Vite loads as ?raw", async () => {
    const svg = plugin();
    const id = await svg.resolveId("assets/logo.svg");
    expect(id).toBe(`${join(root, "assets/logo.svg")}?efkit-svg.tsrx`);
    const code = svg.load(id!)!;
    expect(code).toContain(
      `import markup from ${JSON.stringify(`${join(root, "assets/logo.svg")}?raw`)}`,
    );
    expect(code).toContain("<Fragment innerHTML={markup} />");
  });

  it("leave an import with a query, and any other file, to Vite", async () => {
    const svg = plugin();
    expect(await svg.resolveId("assets/logo.svg?url")).toBeUndefined();
    expect(await svg.resolveId("assets/logo.svg?raw")).toBeUndefined();
    expect(await svg.resolveId("assets/photo.png")).toBeUndefined();
    expect(svg.load(join(root, "assets/logo.svg"))).toBeUndefined();
  });
});
