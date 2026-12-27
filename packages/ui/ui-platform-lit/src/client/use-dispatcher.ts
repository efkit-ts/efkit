import type { Answered, Work } from "@efkit/ui-platform";
import { runAnswered } from "@efkit/ui-platform";
import { Schema } from "effect";
import { LitUiEnvironment } from "../services/lit-environment.js";

type ActionClass = Schema.Constraint &
  (abstract new (...args: never[]) => { readonly _tag: string });
type InputOf<A extends ActionClass> = InstanceType<A>;
type ResultOf<A extends ActionClass> = Answered<
  InstanceType<A> extends { readonly "~result": infer R } ? R : unknown
>;
interface CallOptions {
  readonly signal?: AbortSignal;
}
type Send = (action: unknown, signal?: AbortSignal) => Work<unknown>;

export function useDispatcher<A extends ActionClass>(
  action: A,
  send?: Send,
): (input: InputOf<A>, options?: CallOptions) => Promise<ResultOf<A>> {
  const environment = LitUiEnvironment.get();
  if (!environment) {
    throw new Error(
      "useDispatcher reads the environment of its page's module: render the component through Efkit",
    );
  }
  if (!send) {
    throw new Error(
      `useDispatcher needs the Vite plugin: add efkit({ renderer: lit() }) to vite.config.ts and import useDispatcher from "@efkit/ui-platform-lit/hydration"`,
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
