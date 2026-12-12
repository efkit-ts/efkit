import type { EventLifecycle } from "@efkit/events";

/**
 * One uploaded file: `file-name` selects the name it is stored under, the
 * storage handler saves its bytes, `uploaded` reacts to the saved file and
 * `response` shapes its entry in the HTTP response.
 */
export const UploadLifecycle = Object.freeze({
  before: Object.freeze(["file-name"] as const),
  after: Object.freeze(["uploaded", "response"] as const),
}) satisfies EventLifecycle;
