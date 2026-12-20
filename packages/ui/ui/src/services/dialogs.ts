import { Effect } from "effect";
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

/** A value a component or service reads and follows. */
interface Store<A> {
  get(this: void): A;
  subscribe(this: void, reader: (value: A) => void): () => void;
}

/** A store that can be written. */
interface WritableStore<A> extends Store<A> {
  set(this: void, value: A): void;
}

interface Dialogs {
  /** The dialogs asked and not yet answered, oldest first; a view shows the first. */
  readonly waiting: WritableStore<readonly Waiting[]>;
  /** The context; absent while the browser's own dialogs answer. */
  readonly context: WritableStore<DialogContext | undefined>;
  /** The dialog a view shows, with the ways it ends the call that asked; absent when none is waiting. */
  readonly shown: Store<DialogProps | undefined>;
}

/** A store that tells its readers when it changes; `changed` runs after a new value is set. */
function createStore<A>(initial: A, changed?: () => void): WritableStore<A> {
  let value = initial;
  const readers = new Set<(value: A) => void>();
  return {
    get: () => value,
    set: (next) => {
      if (Object.is(next, value)) {
        return;
      }
      value = next;
      changed?.();
      for (const reader of readers) {
        reader(value);
      }
    },
    subscribe: (reader) => {
      readers.add(reader);
      return () => {
        readers.delete(reader);
      };
    },
  };
}

/** Ends the call that asked `entry`: a confirm with `value` as a boolean, a prompt with its text or `null`, an alert with nothing. */
function answered(entry: Waiting, value: boolean | string | null): void {
  const { waiting } = dialogs;
  const entries = waiting.get();
  if (!entries.includes(entry)) {
    return;
  }
  waiting.set(entries.filter((other) => other !== entry));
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

const shownStore = createStore<DialogProps | undefined>(undefined);

/** The dialog a view draws; it follows the first dialog waiting. */
const shown: Store<DialogProps | undefined> = {
  get: () => shownStore.get(),
  subscribe: (reader) => shownStore.subscribe(reader),
};

/** The dialogs of the page: the context that shows them, and the one being shown. */
export const dialogs: Dialogs = {
  // State a call reads back with no one listening yet: the stores keep their value.
  waiting: createStore<readonly Waiting[]>([], () => updateShown()),
  context: createStore<DialogContext | undefined>(undefined),
  shown,
};

function updateShown(): void {
  shownStore.set(show(dialogs.waiting.get()[0]));
}
