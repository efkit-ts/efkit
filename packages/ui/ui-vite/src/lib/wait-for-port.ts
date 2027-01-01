import { request } from "node:http";

// Effect's Node, Bun and uWebSockets.js servers answer 503 between listening and serving.
const attempt = (port: number) =>
  new Promise<boolean>((resolve) => {
    const probe = request(
      { host: "127.0.0.1", port, method: "HEAD", path: "/__efkit_vite_ready", agent: false },
      (response) => {
        response.resume();
        resolve(response.statusCode !== 503);
      },
    );
    probe.once("error", () => resolve(false));
    probe.end();
  });

/** Resolves when the application serves HTTP on the port; rejects when `alive` turns false or time is up. */
export async function waitForPort(port: number, alive: () => boolean, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (alive() && Date.now() < deadline) {
    if (await attempt(port)) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`The Efkit application did not serve on port ${port}`);
}
