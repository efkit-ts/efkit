import type { ActionContext } from "@efkit/ui-platform";
import { serviceKey } from "@efkit/core";
import { Action } from "@efkit/ui-platform";
import { CounterService } from "../services/counter.service.js";
import { Bump } from "./bump.actions.js";

/** Runs in the counter module, with the action decoded from the plain input the browser sent. */
@Action(Bump)
export class BumpAction {
  *handle({ payload }: ActionContext<typeof Bump>) {
    const counter = yield* serviceKey(CounterService);
    return counter.bump(payload.delta);
  }
}
