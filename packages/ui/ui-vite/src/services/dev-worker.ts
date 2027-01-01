import type { HotPayload } from "vite";
import type { ModuleRunnerTransportHandlers } from "vite/module-runner";
import { createNodeImportMeta, ESModulesEvaluator, ModuleRunner } from "vite/module-runner";
import type { WorkerMessage } from "../types/worker-message.js";

// The child process of the dev server: a Vite module runner that loads and transforms nothing
// itself but asks its parent's SSR environment, so a restart reuses every transform the parent
// already holds, and that environment's hot updates replace a component without a restart.
// `main` runs as any Efkit application does, listening on the `PORT` its parent chose.
// The IPC channel closes when the parent dies, however it dies; the application goes with it.
process.once("disconnect", () => process.exit(0));

const send = (message: WorkerMessage) => process.send!(message);
const calls = new Map<number, (reply: { result: unknown } | { error: unknown }) => void>();
let handlers: ModuleRunnerTransportHandlers | undefined;
let next = 0;

process.on("message", (message: WorkerMessage) => {
  if ("reply" in message) {
    calls.get(message.invoke)?.(message.reply);
    calls.delete(message.invoke);
  } else if ("hot" in message) {
    handlers?.onMessage(message.hot);
  }
});

const runner = new ModuleRunner(
  {
    transport: {
      connect(connected) {
        handlers = connected;
        send({ connect: true });
      },
      send(payload: HotPayload) {
        send({ hot: payload });
      },
      invoke(payload: HotPayload) {
        const invoke = next++;
        return new Promise((resolve) => {
          calls.set(invoke, resolve);
          send({ invoke, payload });
        });
      },
    },
    createImportMeta: createNodeImportMeta,
    sourcemapInterceptor: "setSourceMapsEnabled" in process ? "node" : "prepareStackTrace",
  },
  new ESModulesEvaluator(),
);
await runner.import(process.env.EFKIT_VITE_MAIN!);
