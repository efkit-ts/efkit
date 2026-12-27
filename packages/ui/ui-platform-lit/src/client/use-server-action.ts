import type { Answered, Work } from "@efkit/ui-platform";
import type { LevelHost } from "../types/level.js";
import { EfkitController } from "../services/efkit-controller.js";
import { ServerActionsController } from "./server-actions-controller.js";

/** Wraps a server function as a callable field that runs in the host's page environment. */
export function useServerAction<Arguments extends readonly unknown[], Result>(
  host: LevelHost | EfkitController,
  fn: (...args: Arguments) => Work<Result> | PromiseLike<Result>,
): (...args: Arguments) => Promise<Answered<Result>> {
  const controller = host instanceof EfkitController ? host : new ServerActionsController(host);
  return controller.serverAction(fn);
}
