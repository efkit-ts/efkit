import type { EventLifecycle } from "@efkit/events";

/**
 * One upload request: `file-name` names every file before storage, the
 * storage handler saves them all, `uploaded` reacts to the saved files and
 * `response` shapes their entries in the HTTP response.
 */
export const UploadLifecycle = Object.freeze({
  before: Object.freeze(["file-name"] as const),
  after: Object.freeze(["uploaded", "response"] as const),
}) satisfies EventLifecycle;
