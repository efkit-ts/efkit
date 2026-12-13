import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { freePort } from "./free-port.js";
import { ldcli } from "./ldcli.js";

async function until(ready: () => Promise<boolean>, message: string): Promise<void> {
  const deadline = Date.now() + 20_000;
  while (!(await ready())) {
    if (Date.now() > deadline) {
      throw new Error(message);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

export interface DevServer {
  /** The dev server's base URL, which the SDK connects to. */
  readonly url: string;
  /** The project key, which the SDK takes as its credential. */
  readonly project: string;
  /** Serves `flags` in the project: each key with the value every context receives. */
  serve(flags: Readonly<Record<string, unknown>>): Promise<void>;
  /** Changes the value `flag` serves. */
  override(flag: string, value: unknown): Promise<void>;
}

/**
 * Runs `test` against a `ldcli dev-server` of its own: the local server LaunchDarkly ships for
 * testing, with its state in a temporary directory.
 */
export async function withDevServer<T>(test: (server: DevServer) => Promise<T>): Promise<T> {
  const state = await mkdtemp(join(tmpdir(), "efkit-ldcli-"));
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const project = "efkit-feature-flags";
  // The CLI requires a credential even to serve local overrides; nothing is sent anywhere.
  const child = spawn(
    ldcli,
    [
      "dev-server",
      "start",
      "--port",
      String(port),
      "--access-token",
      "local-sandbox-placeholder",
      "--analytics-opt-out",
    ],
    { env: { ...process.env, XDG_STATE_HOME: state }, stdio: ["ignore", "pipe", "pipe"] },
  );
  let output = "";
  child.stdout.on("data", (chunk: Buffer) => (output += chunk));
  child.stderr.on("data", (chunk: Buffer) => (output += chunk));
  const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
  const api = (path: string, method: string, body?: unknown) =>
    body === undefined
      ? fetch(`${url}/dev${path}`, { method })
      : fetch(`${url}/dev${path}`, {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
  try {
    await until(
      () =>
        api("/projects", "GET").then(
          (response) => response.ok,
          () => false,
        ),
      `The dev server did not start:\n${output}`,
    );
    return await test({
      url,
      project,
      async serve(flags) {
        const response = await api(`/projects/${project}/import`, "POST", {
          sourceEnvironmentKey: "sandbox",
          context: { kind: "user", key: "sandbox" },
          flagsState: Object.fromEntries(
            Object.entries(flags).map(([key, value]) => [key, { value, version: 1 }]),
          ),
        });
        if (!response.ok) {
          throw new Error(`The dev server did not import the project: ${await response.text()}`);
        }
      },
      async override(flag, value) {
        const response = await api(`/projects/${project}/overrides/${flag}`, "PUT", value);
        if (!response.ok) {
          throw new Error(`The dev server did not set the override: ${await response.text()}`);
        }
      },
    });
  } finally {
    child.kill();
    await exited;
    await rm(state, { recursive: true, force: true });
  }
}
