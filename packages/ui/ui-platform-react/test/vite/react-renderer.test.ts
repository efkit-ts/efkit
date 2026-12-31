import type { Plugin } from "vite";
import { createServer, transformWithOxc } from "vite";
import { describe, expect, it } from "vitest";
import { react } from "../../src/vite/react.js";

const root = new URL("../fixtures/", import.meta.url).pathname;
const source = `import { useDispatcher } from "@efkit/ui-platform-react/hydration";
import { Bump } from "./bump.action";

export function Counter() {
  const bump = useDispatcher(Bump);
  return <button onClick={() => bump(new Bump({ delta: 1 }))}>+</button>;
}
`;

// Stands in for a compiler such as `tsrxReact()`: it loads `counter.custom` and compiles it to
// React JavaScript, so later plugins see no JSX.
const custom: Plugin = {
  name: "test:custom",
  enforce: "pre",
  resolveId: (id) => (id.endsWith("/counter.custom") ? `${root}counter.custom` : undefined),
  load: (id) => (id.endsWith("/counter.custom") ? source : undefined),
  transform: (code, id) =>
    id.endsWith(".custom")
      ? transformWithOxc(code, `${id}.tsx`, { jsx: { runtime: "automatic" } })
      : undefined,
};

describe("react() with a plugin for another extension", () => {
  it("compiles the hooks and registers Fast Refresh in the compiled component", async () => {
    const server = await createServer({
      configFile: false,
      root,
      logLevel: "silent",
      server: { middlewareMode: true, ws: false },
      optimizeDeps: { noDiscovery: true },
      plugins: [...react({ extension: "custom", plugin: custom }).plugins],
    });
    try {
      const { code } = (await server.transformRequest("/counter.custom"))!;
      expect(code).toContain("__efkitRpc(");
      expect(code).toContain('$RefreshReg$(_c, "Counter")');
      expect(code).toContain("import.meta.hot.accept(");
    } finally {
      await server.close();
    }
  });
});
