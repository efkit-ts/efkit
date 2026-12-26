import type { Effect, SubscriptionRef } from "effect";

/**
 * What a dialog says beside its message: an application sets it for every dialog in the
 * dialog context, and a call for its own.
 */
export interface DialogOptions {
  /** Its title. */
  readonly title?: string | undefined;
  /** The label of the button that answers: `OK` when neither says. */
  readonly submitLabel?: string | undefined;
  /** The label of the button that dismisses: `Cancel` when neither says. */
  readonly cancelLabel?: string | undefined;
}

/** What a prompt says beside a dialog's options. */
export interface PromptOptions extends DialogOptions {
  /** The text the answer starts with. */
  readonly defaultText?: string | undefined;
}

/** A dialog waiting for its answer: what a view draws, and how it ends the call that asked. */
export interface DialogProps {
  /** Which of the three dialogs it is. */
  readonly kind: "alert" | "confirm" | "prompt";
  readonly message: string;
  readonly title?: string;
  /** The text a prompt's input starts with. */
  readonly defaultText?: string;
  /** The label of the button that answers. */
  readonly submitLabel: string;
  /** The label of the button that dismisses; an alert has none. */
  readonly cancelLabel?: string;
  /** Ends the call with the dialog answered: a confirm with `true`, a prompt with the text entered. */
  onSubmit(this: void, value?: string): void;
  /** Ends the call with the dialog dismissed: a confirm with `false`, a prompt with `null`. */
  onCancel(this: void): void;
}

/** What a dialog says, before the view says how it ends it. */
export type AskedDialog = Omit<DialogProps, "onSubmit" | "onCancel">;

/** What `alert`, `confirm` and `prompt` return: an Effect that ends with the answer, and the Promise of it. */
export interface DialogEffect<A> extends Effect.Effect<A> {
  /** The answer, for an event handler that awaits it instead of running the Effect. */
  promise(): Promise<A>;
}

/** The page's dialog service and the dialogs a component asks, named as `window` gives them. */
export interface Dialog {
  /** Ends when the dialog is dismissed. */
  alert(this: void, message: string, options?: DialogOptions): DialogEffect<void>;
  /** Ends with `true` when the dialog is confirmed and `false` when it is dismissed. */
  confirm(this: void, message: string, options?: DialogOptions): DialogEffect<boolean>;
  /** Ends with the text that was entered, or `null` when the dialog is dismissed. */
  prompt(this: void, message: string, options?: PromptOptions): DialogEffect<string | null>;
}

/**
 * What an application gives its dialogs, as a provider would give a context: `view` is what shows
 * them, for a component of the application's to draw, and `options` what every dialog says.
 */
export interface DialogContext<View = unknown> {
  readonly view: View;
  readonly options: DialogOptions;
}

/** A dialog asked and not yet answered, with the call that waits for its answer. */
export interface Waiting {
  readonly dialog: AskedDialog;
  resume(answer: Effect.Effect<unknown>): void;
}

/** The state of the page's dialogs: the view context, and the dialogs waiting oldest first. */
export interface DialogState {
  readonly context: DialogContext | undefined;
  readonly waiting: readonly Waiting[];
}

/** The page's dialog store: its state, the calls that ask, and the view context it shows. */
export interface DialogStoreShape {
  readonly state: SubscriptionRef.SubscriptionRef<DialogState>;
  ask<A>(props: AskedDialog): DialogEffect<A>;
  render(view: unknown, options?: DialogOptions): () => void;
}
