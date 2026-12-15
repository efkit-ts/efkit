import { createServer } from "vite";

// The child process of the dev server: Vite as the module loader (its HTTP server off), so
// `main` runs as any Efkit application does, listening on the `PORT` its parent chose.
// The IPC channel closes when the parent dies, however it dies; the application goes with it.
process.once("disconnect", () => process.exit(0));

const { EFKIT_VITE_ROOT, EFKIT_VITE_CONFIG, EFKIT_VITE_MAIN } = process.env;
const vite = await createServer({
  root: EFKIT_VITE_ROOT!,
  configFile: EFKIT_VITE_CONFIG || false,
  appType: "custom",
  logLevel: "warn",
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
});
await vite.ssrLoadModule(EFKIT_VITE_MAIN!);
