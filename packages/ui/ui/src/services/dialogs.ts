import { Effect } from "effect";
import { Atom, AtomRegistry } from "effect/reactivity";
import type { AskedDialog, DialogOptions, DialogProps } from "../types/dialog.js";

/** A dialog asked and not yet answered, with the call that waits for its answer. */
export interface Waiting {
  readonly dialog: AskedDialog;
  resume(answer: Effect.Effect<unknown>): void;
}

/**
 * What an application gives its dialogs, as a provider would give a context: `view` is what shows
 * them, for a component of the application's to draw, and `options` what every dialog says.
 */
export interface DialogContext<View = unknown> {
  readonly view: View;
  readonly options: DialogOptions;
}

interface Dialogs {
  readonly registry: AtomRegistry.AtomRegistry;
  /** The dialogs asked and not yet answered, oldest first; a view shows the first. */
  readonly waiting: Atom.Writable<readonly Waiting[]>;
  /** The context; absent while the browser's own dialogs answer. */
  readonly context: Atom.Writable<DialogContext | undefined>;
  /** The dialog a view shows, with the ways it ends the call that asked; absent when none is waiting. */
  readonly shown: Atom.Atom<DialogProps | undefined>;
}

/** Ends the call that asked `entry`: a confirm with `value` as a boolean, a prompt with its text or `null`, an alert with nothing. */
function answered(entry: Waiting, value: boolean | string | null): void {
  const { registry, waiting } = dialogs;
  const entries = registry.get(waiting);
  if (!entries.includes(entry)) {
    return;
  }
  registry.set(
    waiting,
    entries.filter((other) => other !== entry),
  );
  const { kind } = entry.dialog;
  let answer: Effect.Effect<unknown>;
  if (kind === "confirm") {
    answer = Effect.succeed(value === true);
  } else if (kind === "prompt") {
    answer = Effect.succeed(typeof value === "string" ? value : null);
  } else {
    answer = Effect.void;
  }
  entry.resume(answer);
}

/** The props of each dialog waiting, the same object for as long as it waits. */
const props = new WeakMap<Waiting, DialogProps>();

/** The dialog the view draws: what it says, beside the ways the view ends it. */
function show(entry: Waiting | undefined): DialogProps | undefined {
  if (!entry) {
    return undefined;
  }
  let dialog = props.get(entry);
  if (!dialog) {
    const { kind } = entry.dialog;
    dialog = {
      ...entry.dialog,
      onSubmit: (value) => answered(entry, value ?? true),
      onCancel: () => answered(entry, kind === "prompt" ? null : false),
    };
    props.set(entry, dialog);
  }
  return dialog;
}

/** The dialogs of the page in Effect `Atom`s: the context that shows them, and the one being shown. */
export const dialogs: Dialogs = {
  registry: AtomRegistry.make(),
  // State a call reads back with no one listening yet: the registry never disposes these.
  waiting: Atom.keepAlive(Atom.make<readonly Waiting[]>([])),
  context: Atom.keepAlive(Atom.make<DialogContext | undefined>(undefined)),
  shown: Atom.make((get) => show(get(dialogs.waiting)[0])),
};
