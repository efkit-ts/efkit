import { SubscriptionRef } from "effect";
import type {
  Dialog,
  DialogEffect,
  DialogOptions,
  DialogServiceShape,
  PromptOptions,
} from "../types/dialog.js";
import { described } from "./described.js";
import { nativeDialog } from "./native-dialog.js";
import { withPromise } from "./with-promise.js";

/**
 * Binds `alert`, `confirm` and `prompt` to the page's dialog service. Without a service the
 * browser's own dialogs answer; where there is no browser the call fails.
 */
export function dialogOf(service?: DialogServiceShape): Dialog {
  const ask = <A>(
    kind: "alert" | "confirm" | "prompt",
    message: string,
    options?: DialogOptions | PromptOptions,
  ): DialogEffect<A> => {
    const defaults = service
      ? SubscriptionRef.getUnsafe(service.state).context?.options
      : undefined;
    const props = described(kind, message, options ?? {}, defaults);
    return service ? service.ask<A>(props) : (withPromise(nativeDialog(props)) as DialogEffect<A>);
  };
  return {
    alert: (message, options) => ask("alert", message, options),
    confirm: (message, options) => ask("confirm", message, options),
    prompt: (message, options) => ask("prompt", message, options),
  };
}
