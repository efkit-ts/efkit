import type { Answered, Work } from "@efkit/ui-platform";
import { runAnswered } from "@efkit/ui-platform";
import { Schema } from "effect";
import { useContext } from "react";
import { LevelEnvironment } from "../services/level-environment.js";

/** An action: a class made with `Schema.TaggedClass`, shared by the browser and the server. */
type ActionClass = Schema.Constraint &
  (abstract new (...args: never[]) => { readonly _tag: string });

/** What the call takes: an instance of the action's class. */
type InputOf<A extends ActionClass> = InstanceType<A>;

/**
 * What the call answers: what the action's class declares as `"~result"`, otherwise unknown. A
 * declared `Stream.Stream<A>` is answered as an `AsyncIterable<A>`.
 */
type ResultOf<A extends ActionClass> = Answered<
  InstanceType<A> extends { readonly "~result": infer R } ? R : unknown
>;

/** What a call may be given beside the action. */
interface CallOptions {
  /** Aborts the call: the request in the browser, the work in the page's environment on the server. */
  readonly signal?: AbortSignal;
}

/** The server function the Vite plugin adds to the call: the dispatching body on the server, a request in the browser. */
type Send = (action: unknown, signal?: AbortSignal) => Work<unknown>;

/**
 * A component's call of an action through the dispatcher: a function of the action, an instance
 * of its class. The Vite plugin compiles `useDispatcher(Action)` into a server function that
 * dispatches the action, so the dispatcher stays on the server and the browser gets a request in
 * its place; the action crosses as its plain encoded form, and the handler's schema decodes it.
 * Call it in an event handler or an effect: it returns a Promise of what the handler returned, or
 * of an `AsyncIterable` of the elements when the handler returned an Effect `Stream`. While the
 * server renders, the function runs in the page's environment, in process.
 */
export function useDispatcher<A extends ActionClass>(
  action: A,
  send?: Send,
): (input: InputOf<A>, options?: CallOptions) => Promise<ResultOf<A>> {
  const environment = useContext(LevelEnvironment);
  if (!environment) {
    throw new Error(
      "useDispatcher reads the environment of its page's module: render the component through Efkit",
    );
  }
  if (!send) {
    throw new Error(
      `useDispatcher needs the Vite plugin: add efkit({ renderer: react() }) to vite.config.ts and import useDispatcher from "@efkit/ui-platform-react/hydration"`,
    );
  }
  return (input, options) =>
    runAnswered(
      environment,
      () => send(encoderOf(action)(input), options?.signal),
      options?.signal,
    ) as Promise<ResultOf<A>>;
}

const encoders = new WeakMap<object, (input: unknown) => unknown>();

function encoderOf(action: ActionClass): (input: unknown) => unknown {
  let encode = encoders.get(action);
  if (encode === undefined) {
    encode = Schema.encodeSync(action as never) as unknown as (input: unknown) => unknown;
    encoders.set(action, encode);
  }
  return encode;
}
