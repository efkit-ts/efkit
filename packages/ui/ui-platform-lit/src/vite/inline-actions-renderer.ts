import type { InlineActionRenderer } from "@efkit/vite";

export const litInlineActionsRenderer: InlineActionRenderer = {
  hookSources: ["@efkit/ui-platform-lit", "@efkit/ui-platform-lit/hydration"],
  clientImport: `import { rpc as __efkitRpc } from "@efkit/ui-platform-lit/hydration";`,
  stub: (id, kind) =>
    kind === "action"
      ? `(action, signal) => __efkitRpc(${JSON.stringify(id)}, [action], { signal })`
      : `(...args) => __efkitRpc(${JSON.stringify(id)}, args)`,
};
