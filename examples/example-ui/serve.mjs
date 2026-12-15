import { tsrsTransform } from "@efkit/compiler";
import { ripple } from "@ripple-ts/vite-plugin";
import { createServer } from "vite";

// Vite is only the module loader: it compiles `.tsrx` with Ripple and lowers the decorators
// with tsrs, then `src/main.ts` runs as any Efkit application does. Its HTTP server stays off.
const vite = await createServer({
  configFile: false,
  appType: "custom",
  logLevel: "warn",
  server: { middlewareMode: true },
  ssr: { noExternal: [/^@efkit\//] },
  plugins: [...ripple({ excludeRippleExternalModules: true, ssr: true }), tsrsTransform()],
});

await vite.ssrLoadModule("/src/main.ts");
