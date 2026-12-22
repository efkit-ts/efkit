import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { freePort } from "./free-port.js";
import { waitForPort } from "./wait-for-port.js";

export interface Worker {
  readonly port: number;
  /** Resolves once the application accepts connections. */
  readonly ready: Promise<void>;
  /** Interrupts the application and waits for it to exit. */
  stop(): Promise<void>;
}

export interface WorkerOptions {
  readonly root: string;
  readonly configFile: string | undefined;
  readonly main: string;
}

/**
 * Runs `main` in a child process under its own Vite module loader, listening on a free port its
 * own `PORT` names. A process per run is what lets a change restart the application.
 */
export async function startWorker(options: WorkerOptions): Promise<Worker> {
  const port = await freePort();
  const child = spawn(process.execPath, [fileURLToPath(new URL("./worker.js", import.meta.url))], {
    stdio: ["inherit", "inherit", "inherit", "ipc"],
    env: {
      ...process.env,
      PORT: String(port),
      EFKIT_VITE_WORKER: "1",
      EFKIT_VITE_ROOT: options.root,
      EFKIT_VITE_CONFIG: options.configFile ?? "",
      EFKIT_VITE_MAIN: options.main,
    },
  });
  let exited = false;
  const exit = new Promise<void>((resolve) =>
    child.once("exit", () => {
      exited = true;
      resolve();
    }),
  );
  return {
    port,
    ready: waitForPort(port, () => !exited),
    async stop() {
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
