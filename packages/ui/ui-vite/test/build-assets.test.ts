import { describe, expect, it } from "vitest";
import type { UiViteRenderer } from "../src/types/ui-vite-renderer.js";
import { assetsModule } from "../src/lib/assets-module.js";
import { clientEntry } from "../src/lib/client-entry.js";
import { manifestAssets } from "../src/lib/manifest-assets.js";
import { resolveOptions } from "../src/lib/resolve-options.js";

/** A renderer other than Ripple: the plugin names none of its packages. */
const renderer: UiViteRenderer = {
  plugins: [],
  extension: "vue",
  runtime: "@acme/ui-runtime",
  componentFunctions: "() => ({})",
  stubs: () => "",
  mount: {
    imports: [`import { Acme } from "@acme/ui/client";`],
    program: (appExport, services) =>
      services ? `Acme.mount(${appExport}, ${services})` : `Acme.mount(${appExport})`,
  },
};

const manifest = {
  "virtual:efkit/client": {
    file: "assets/client-a.js",
    isEntry: true,
    css: ["assets/client-a.css"],
    imports: ["shared.js", "missing.js"],
  },
  "shared.js": { file: "assets/shared-b.js", css: ["assets/shared-b.css"], imports: ["shared.js"] },
};

describe("the browser build's assets", () => {
  it("lists the entry's script, and the styles of every chunk it imports once", () => {
    expect(manifestAssets(manifest, "/")).toEqual({
      scripts: ["/assets/client-a.js"],
      styles: ["/assets/client-a.css", "/assets/shared-b.css"],
    });
  });

  it("prefixes the base and rejects a build without an entry", () => {
    expect(manifestAssets(manifest, "/app/").scripts).toEqual(["/app/assets/client-a.js"]);
    expect(() => manifestAssets({ x: { file: "x.js" } }, "/")).toThrow("no entry chunk");
  });
});

describe("virtual:efkit/assets", () => {
  it("is the head tags and no files while Vite serves the browser", () => {
    const source = assetsModule({ scripts: ["/@vite/client"], styles: ["/src/a.css?x=1&y=2"] });
    expect(source).toContain('<link rel=\\"stylesheet\\" href=\\"/src/a.css?x=1&amp;y=2\\">');
    expect(source).toContain('<script type=\\"module\\" src=\\"/@vite/client\\"></script>');
    expect(source).toContain("export const files = undefined;");
    expect(source).not.toContain("node:url");
  });

  it("names the built files relative to the server build", () => {
    const source = assetsModule({ scripts: [], styles: [], clientDir: "../client" });
    expect(source).toContain('new URL("../client", import.meta.url)');
    expect(source).toContain('prefix: "/"');
  });
});

describe("the options", () => {
  it("default to the conventional layout and take root-relative paths", () => {
    expect(resolveOptions({ renderer })).toEqual({
      renderer,
      main: "/src/main.ts",
      app: "/src/app.ts",
      appExport: "AppModule",
      client: undefined,
      serverOnly: [],
      browserSafe: [],
      devtools: undefined,
      routeTypes: "/src/routes.gen.ts",
      styles: [],
    });
    expect(
      resolveOptions({ renderer, main: "./server.ts", styles: ["src/a.css", "./b.css"] }),
    ).toMatchObject({ main: "/server.ts", styles: ["/src/a.css", "/b.css"] });
  });
});

describe("the browser entry", () => {
  it("imports the styles and the root module, and runs what the renderer mounts", () => {
    const entry = clientEntry(resolveOptions({ renderer, styles: ["src/a.css"] }));
    expect(entry.split("\n")).toEqual([
      'import "/src/a.css";',
      'import { BrowserRuntime } from "@effect/platform-browser";',
      'import { Acme } from "@acme/ui/client";',
      'import { AppModule } from "/src/app.ts";',
      "BrowserRuntime.runMain(Acme.mount(AppModule));",
    ]);
  });

  it("adds the devtools layer to the browser's runtime in development, and never to a build", () => {
    const options = resolveOptions({ renderer, devtools: true });
    expect(options.devtools).toBe("ws://localhost:34437");
    const development = clientEntry(options, true).split("\n");
    expect(development).toContain('import { DevTools } from "effect/devtools";');
    expect(development.at(-1)).toBe(
      'BrowserRuntime.runMain(Acme.mount(AppModule, DevTools.layer("ws://localhost:34437")));',
    );
    const build = clientEntry(options, false);
    expect(build).not.toContain("DevTools");
    expect(clientEntry(resolveOptions({ renderer }), true)).not.toContain("DevTools");
  });

  it("takes the devtools' address when it is given", () => {
    expect(resolveOptions({ renderer, devtools: { url: "ws://devtools.local:1" } }).devtools).toBe(
      "ws://devtools.local:1",
    );
    expect(resolveOptions({ renderer, devtools: {} }).devtools).toBe("ws://localhost:34437");
    expect(resolveOptions({ renderer, devtools: false }).devtools).toBeUndefined();
  });
});
