import { Effect, SubscriptionRef } from "effect";
import type { DialogProps, DialogServiceShape, DialogState, Waiting } from "../types/dialog.js";

/** The props of each dialog waiting, the same object for as long as it waits. */
const props = new WeakMap<Waiting, DialogProps>();

/** Ends the call that asked `entry`: a confirm with `value` as a boolean, a prompt with its text or `null`, an alert with nothing. */
function answered(
  service: DialogServiceShape,
  entry: Waiting,
  value: boolean | string | null,
): void {
  const state = SubscriptionRef.getUnsafe(service.state);
  if (!state.waiting.includes(entry)) {
    return;
  }
  Effect.runSync(
    SubscriptionRef.set(service.state, {
      ...state,
      waiting: state.waiting.filter((other) => other !== entry),
    }),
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

/** The dialog the view draws: what it says, beside the ways the view ends it. */
function show(service: DialogServiceShape, entry: Waiting | undefined): DialogProps | undefined {
  if (!entry) {
    return undefined;
  }
  let dialog = props.get(entry);
  if (!dialog) {
    const { kind } = entry.dialog;
    dialog = {
      ...entry.dialog,
      onSubmit: (value) => answered(service, entry, value ?? true),
      onCancel: () => answered(service, entry, kind === "prompt" ? null : false),
    };
    props.set(entry, dialog);
  }
  return dialog;
}

/** The first waiting dialog, with the ways it ends the call that asked; absent when none is waiting. */
export function shownDialog(
  service: DialogServiceShape,
  state: DialogState,
): DialogProps | undefined {
  return show(service, state.waiting[0]);
}
