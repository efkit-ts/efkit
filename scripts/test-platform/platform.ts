// The platform a test application runs on: Bun on Bun, Node's `node:http` on Node, and
// uWebSockets.js on Node when `EFKIT_TEST_HOST=uws`. CI runs every suite on each.
export type TestPlatform = "bun" | "node" | "uws";

export const currentPlatform: TestPlatform =
  "bun" in process.versions ? "bun" : process.env.EFKIT_TEST_HOST === "uws" ? "uws" : "node";
