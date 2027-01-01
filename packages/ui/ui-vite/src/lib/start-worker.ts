import type { DevEnvironment, HotPayload } from "vite";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createServerModuleRunnerTransport } from "vite";
import type { WorkerMessage } from "../types/worker-message.js";
import { freePort } from "./free-port.js";
import { waitForPort } from "./wait-for-port.js";

export interface Worker {
  readonly port: number;
  /** Resolves once the application serves requests; rejects with the failure of `main` when it fails. */
  readonly ready: Promise<void>;
  /** Interrupts the application and waits for it to exit. */
  stop(): Promise<void>;
}

export interface WorkerOptions {
  readonly main: string;
  /** The server environment the worker's modules come from, with their transforms and hot updates. */
  readonly environment: DevEnvironment;
  /**
   * A change no module the worker runs accepts: the application must restart to run it.
   * `file` is the changed file, when the environment names one.
   */
  readonly reload: (file: string | undefined) => void;
}

/**
 * Runs `main` in a child process whose module runner loads through `environment`, listening on a
 * free port its own `PORT` names. A process per run is what lets a change restart the application.
 */
export async function startWorker(options: WorkerOptions): Promise<Worker> {
  const port = await freePort();
  const child = spawn(process.execPath, [fileURLToPath(new URL("./worker.js", import.meta.url))], {
    stdio: ["inherit", "inherit", "inherit", "ipc"],
    env: {
      ...process.env,
      PORT: String(port),
      EFKIT_VITE_WORKER: "1",
      EFKIT_VITE_MAIN: options.main,
    },
  });
  const { environment } = options;
  const send = (message: WorkerMessage) => {
    if (child.connected) {
      child.send(message);
    }
  };
  const transport = createServerModuleRunnerTransport({
    channel: environment.hot as Parameters<typeof createServerModuleRunnerTransport>[0]["channel"],
  });
  let connected = false;
  const disconnect = () => {
    if (connected) {
      connected = false;
      void transport.disconnect?.();
    }
  };
  let failure: Error | undefined;
  child.on("message", async (message: WorkerMessage) => {
    if ("failed" in message) {
      failure = new Error(message.failed);
    } else if ("connect" in message) {
      connected = true;
      await transport.connect!({
        onMessage: (payload: HotPayload) =>
          payload.type === "full-reload"
            ? options.reload(payload.triggeredBy)
            : send({ hot: payload }),
        onDisconnection: () => undefined,
      });
    } else if ("payload" in message) {
      send({ invoke: message.invoke, reply: await environment.hot.handleInvoke(message.payload) });
    } else if ("hot" in message) {
      await transport.send!(message.hot);
    }
  });
  let exited = false;
  const exit = new Promise<void>((resolve) =>
    child.once("exit", () => {
      exited = true;
      disconnect();
      resolve();
    }),
  );
  return {
    port,
    ready: waitForPort(port, () => !exited && !failure).catch((error: unknown) => {
      throw failure ?? error;
    }),
    async stop() {
      // A stopping application takes no more hot updates: the next run loads the modules anew.
      disconnect();
      if (exited) {
        return;
      }
      child.kill("SIGINT");
      const forced = setTimeout(() => child.kill("SIGKILL"), 5_000);
      await exit;
      clearTimeout(forced);
    },
  };
}
