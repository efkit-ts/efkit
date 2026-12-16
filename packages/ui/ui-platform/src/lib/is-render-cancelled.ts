import { RenderCancelled } from "./render-cancelled.js";

/** Whether a failure is `cancelRender`'s. */
export const isRenderCancelled = (error: unknown): error is RenderCancelled =>
  error instanceof RenderCancelled ||
  (typeof error === "object" &&
    error !== null &&
    (error as { _tag?: unknown })._tag === "RenderCancelled");
