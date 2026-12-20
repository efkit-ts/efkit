import type { InlineActionRenderer } from "@efkit/vite";

/** What Ripple adds to the compile step of `useDispatcher` and `useServerAction`: Ripple's own rpc is the browser's call. */
export const inlineActionsRenderer: InlineActionRenderer = {
  hookSources: ["@efkit/ui-platform-ripple", "@efkit/ui-platform-ripple/hydration"],
  clientImport: `import { rpc as __efkitRpc } from "ripple/internal/client";`,
  stub: (hash, kind) =>
    kind === "action"
      ? `(action, signal) => __efkitRpc(${JSON.stringify(hash)}, [action], { s: signal, r: new Set() })`
      : `(...args) => __efkitRpc(${JSON.stringify(hash)}, args, { r: new Set() })`,
};
