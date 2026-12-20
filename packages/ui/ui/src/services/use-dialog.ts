import { Effect } from "effect";
import type { AskedDialog, Dialog, DialogEffect, PromptOptions } from "../types/dialog.js";
import { dialogs, type Waiting } from "./dialogs.js";

/** What the dialog a call asks says: over what the application set for every dialog, beside the labels' defaults. */
function described(
  kind: AskedDialog["kind"],
  message: string,
  options: PromptOptions,
): AskedDialog {
  const { registry, context } = dialogs;
  const settings = { ...registry.get(context)?.options, ...options };
  const text = {
    kind,
    message,
    ...(settings.title !== undefined && { title: settings.title }),
    submitLabel: settings.submitLabel ?? "OK",
  };
  if (kind === "alert") {
    return text;
  }
  return {
    ...text,
    cancelLabel: settings.cancelLabel ?? "Cancel",
    ...(kind === "prompt" &&
      settings.defaultText !== undefined && { defaultText: settings.defaultText }),
  };
}

/**
 * The browser's own dialog, which answers as the call blocks. Where there is no browser, such as
 * while the server renders, the call fails instead of waiting for an answer that cannot come.
 */
function native(props: AskedDialog): Effect.Effect<unknown> {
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

/** Asks the view for the dialog: an Effect that ends when the view answers, and closes the dialog when the call is interrupted first. */
function asked(props: AskedDialog): Effect.Effect<unknown> {
  const { registry, waiting } = dialogs;
  return Effect.callback<unknown, never>((resume) => {
    const entry: Waiting = { dialog: props, resume };
    registry.set(waiting, [...registry.get(waiting), entry]);
    return Effect.sync(() => {
      const entries = registry.get(waiting);
      if (entries.includes(entry)) {
        registry.set(
          waiting,
          entries.filter((other) => other !== entry),
        );
      }
    });
  });
}

/**
 * Asks the dialog `props` names: the view in the context shows it in the browser, and otherwise
 * the browser's own dialog answers, which fails where there is none, such as while the server
 * renders, instead of waiting for an answer that cannot come.
 */
function ask<A>(props: AskedDialog): DialogEffect<A> {
  const { registry, context } = dialogs;
  const view = typeof window !== "undefined" && registry.get(context);
  return withPromise(view ? asked(props) : native(props)) as DialogEffect<A>;
}

/** The Effect with the Promise an event handler awaits instead of running it. */
function withPromise<A>(effect: Effect.Effect<A>): DialogEffect<A> {
  return Object.assign(effect, { promise: () => Effect.runPromise(effect) });
}

/**
 * `useDialog()` returns the dialogs of the page: `alert`, `confirm` and `prompt`, named as the
 * browser's own are, each an Effect that ends with the answer, with `promise()` for an event
 * handler that awaits it. A call's options say what its dialog says, over what `renderDialog` set
 * for every dialog. In the browser, a dialog is shown by the view in the context `renderDialog`
 * set, which a host draws from `dialogs.shown`, or by the browser's own dialogs until there is
 * one; where there is no browser, the call fails. Dialogs asked together wait in turn.
 */
export function useDialog(): Dialog {
  return {
    alert: (message, options) => ask(described("alert", message, options ?? {})),
    confirm: (message, options) => ask(described("confirm", message, options ?? {})),
    prompt: (message, options) => ask(described("prompt", message, options ?? {})),
  };
}
