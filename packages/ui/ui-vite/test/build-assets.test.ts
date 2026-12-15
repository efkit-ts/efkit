import { describe, expect, it } from "vitest";
import { assetsModule } from "../src/lib/assets-module.js";
import { manifestAssets } from "../src/lib/manifest-assets.js";
import { resolveOptions } from "../src/lib/resolve-options.js";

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
    expect(resolveOptions()).toEqual({
      main: "/src/main.ts",
      app: "/src/app.ts",
      appExport: "AppModule",
      client: undefined,
      styles: [],
    });
    expect(resolveOptions({ main: "./server.ts", styles: ["src/a.css", "./b.css"] })).toMatchObject(
      { main: "/server.ts", styles: ["/src/a.css", "/b.css"] },
    );
  });
});
