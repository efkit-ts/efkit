import { RenderCancelled } from "./render-cancelled.js";

/**
 * Stops the page's render from a `handle()`: a document request is answered with 204 and the
 * browser keeps what it shows; a navigation keeps the page it is on and its address.
 */
export function cancel(): never {
  throw new RenderCancelled();
}
