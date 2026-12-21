import { Effect, Layer, SubscriptionRef } from "effect";
import type {
  AskedDialog,
  DialogEffect,
  DialogOptions,
  DialogServiceShape,
  DialogState,
  Waiting,
} from "../types/dialog.js";
import { DialogService } from "./dialog-service.js";
import { nativeDialog } from "./native-dialog.js";
import { withPromise } from "./with-promise.js";

function append(state: SubscriptionRef.SubscriptionRef<DialogState>, entry: Waiting): void {
  const current = SubscriptionRef.getUnsafe(state);
  Effect.runSync(SubscriptionRef.set(state, { ...current, waiting: [...current.waiting, entry] }));
}

function remove(state: SubscriptionRef.SubscriptionRef<DialogState>, entry: Waiting): void {
  const current = SubscriptionRef.getUnsafe(state);
  if (!current.waiting.includes(entry)) {
    return;
  }
  Effect.runSync(
    SubscriptionRef.set(state, {
      ...current,
      waiting: current.waiting.filter((other) => other !== entry),
    }),
  );
}

/** Asks the view for the dialog: an Effect that ends when the view answers, and closes the dialog when the call is interrupted first. */
function asked(
  state: SubscriptionRef.SubscriptionRef<DialogState>,
  props: AskedDialog,
): Effect.Effect<unknown> {
  return Effect.callback<unknown, never>((resume) => {
    const entry: Waiting = { dialog: props, resume };
    append(state, entry);
    return Effect.sync(() => {
      remove(state, entry);
    });
  });
}

function ask<A>(
  state: SubscriptionRef.SubscriptionRef<DialogState>,
  props: AskedDialog,
): DialogEffect<A> {
  const view = typeof window !== "undefined" && SubscriptionRef.getUnsafe(state).context;
  return withPromise(view ? asked(state, props) : nativeDialog(props)) as DialogEffect<A>;
}

function render(
  state: SubscriptionRef.SubscriptionRef<DialogState>,
  view: unknown,
  options: DialogOptions = {},
): () => void {
  const previous = SubscriptionRef.getUnsafe(state).context;
  const current = SubscriptionRef.getUnsafe(state);
  Effect.runSync(SubscriptionRef.set(state, { ...current, context: { view, options } }));
  return () => {
    const next = SubscriptionRef.getUnsafe(state);
    if (next.context?.view === view) {
      Effect.runSync(SubscriptionRef.set(state, { ...next, context: previous }));
    }
  };
}

/** The page's dialog service, provided once per page; its state is one `SubscriptionRef`. */
export const dialogLayer: Layer.Layer<DialogService> = Layer.effect(
  DialogService,
  Effect.gen(function* () {
    const state = yield* SubscriptionRef.make<DialogState>({ context: undefined, waiting: [] });
    const service: DialogServiceShape = {
      state,
      ask: <A>(props: AskedDialog) => ask<A>(state, props),
      render: (view, options) => render(state, view, options),
    };
    return service;
  }),
);
