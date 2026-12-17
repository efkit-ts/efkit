import type { ActionDefinition } from "@efkit/ui-platform";
import type { Schema } from "effect";
import { callsPath } from "@efkit/ui-platform";
import { Schema as S } from "effect";

/** What a call of the action takes, as the browser sends it. */
type InputOf<A extends ActionDefinition> = Schema.Codec.Encoded<A["input"]>;

/** What a call answers: the definition's `output`, decoded; otherwise the JSON the handler returned. */
type OutputOf<A extends ActionDefinition> = A extends {
  readonly output: infer O extends Schema.Constraint;
}
  ? Schema.Schema.Type<O>
  : unknown;

/**
 * The browser's call of a server action: a function of the action's input that posts it to the
 * server, where the action's handler validates it and runs in its module. The answer is decoded by
 * the definition's `output` Schema when it has one. A failed call rejects with the response status.
 */
export function useServerAction<A extends ActionDefinition>(
  action: A,
): (input: InputOf<A>) => Promise<OutputOf<A>> {
  return async (input) => {
    const response = await globalThis.fetch(`${callsPath}${action.name}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    });
    if (!response.ok) {
      throw new Error(`The action "${action.name}" failed with status ${response.status}`);
    }
    const value: unknown = await response.json();
    return (
      action.output === undefined ? value : S.decodeUnknownSync(action.output as never)(value)
    ) as OutputOf<A>;
  };
}
