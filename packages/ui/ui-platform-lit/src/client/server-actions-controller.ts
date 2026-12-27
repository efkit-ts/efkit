import type { Answered, Work } from "@efkit/ui-platform";
import { runAnswered } from "@efkit/ui-platform";
import { Schema } from "effect";
import type { LevelHost } from "../types/level.js";
import { EfkitController } from "../services/efkit-controller.js";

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

/** Calls server actions from a LitElement through the page Effect environment. */
export class ServerActionsController extends EfkitController {
  constructor(host: LevelHost) {
    super(host);
  }

  dispatcher<A extends ActionClass>(
    action: A,
    send?: Send,
  ): (input: InputOf<A>, options?: CallOptions) => Promise<ResultOf<A>> {
    const environment = this.requireEnvironment();
    if (!send) {
      throw new Error(
        `useDispatcher needs the Vite plugin: add efkit({ renderer: lit() }) to vite.config.ts and import from "@efkit/ui-platform-lit/hydration"`,
      );
    }
    return (input, options) =>
      runAnswered(
        environment,
        () => send(encoderOf(action)(input), options?.signal),
        options?.signal,
      ) as Promise<ResultOf<A>>;
  }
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
