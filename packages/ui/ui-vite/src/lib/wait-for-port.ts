import { connect } from "node:net";

const attempt = (port: number) =>
  new Promise<boolean>((resolve) => {
    const socket = connect(port, "127.0.0.1");
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => resolve(false));
  });

/** Resolves when something accepts connections on the port; rejects when `alive` turns false or time is up. */
export async function waitForPort(port: number, alive: () => boolean, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (alive() && Date.now() < deadline) {
    if (await attempt(port)) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`The Efkit application did not listen on port ${port}`);
}
