import { Effect } from "effect";
import type { AskedDialog } from "../types/dialog.js";

/**
 * The browser's own dialog, which answers as the call blocks. Where there is no browser, such as
 * while the server renders, the call fails instead of waiting for an answer that cannot come.
 */
export function nativeDialog(props: AskedDialog): Effect.Effect<unknown> {
  return Effect.suspend(() => {
    if (typeof window === "undefined") {
      return Effect.die(
        new Error(
          "A dialog is asked in the browser: call alert, confirm and prompt from an event handler",
        ),
      );
    }
    return Effect.sync(() => {
      if (props.kind === "confirm") {
        return window.confirm(props.message);
      }
      return props.kind === "prompt"
        ? window.prompt(props.message, props.defaultText)
        : window.alert(props.message);
    });
  });
}
