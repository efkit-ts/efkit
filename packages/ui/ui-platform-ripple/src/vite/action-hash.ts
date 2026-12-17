import { createHash } from "node:crypto";

/** The id Ripple's runtime gives a server function: eight hex digits of its path and name. */
export const actionHash = (path: string, name: string) =>
  createHash("sha256").update(`${path}#${name}`).digest("hex").slice(0, 8);
