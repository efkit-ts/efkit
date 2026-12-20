import type { InlineActionRenderer } from "@efkit/vite";

/** What React adds to the compile step of `useDispatcher` and `useServerAction`: the package's own `rpc` is the browser's call. */
export const reactInlineActionsRenderer: InlineActionRenderer = {
  hookSources: ["@efkit/ui-platform-react", "@efkit/ui-platform-react/hydration"],
  clientImport: `import { rpc as __efkitRpc } from "@efkit/ui-platform-react/hydration";`,
  stub: (id, kind) =>
    kind === "action"
      ? `(action, signal) => __efkitRpc(${JSON.stringify(id)}, [action], { signal })`
      : `(...args) => __efkitRpc(${JSON.stringify(id)}, args)`,
};
