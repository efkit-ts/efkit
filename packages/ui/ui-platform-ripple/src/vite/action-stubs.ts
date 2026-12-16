import { actionHash } from "./action-hash.js";

/**
 * What the browser gets in place of an action file: each export becomes a call to the server
 * function's route, as an Effect so a generator reads it with `yield*` as it reads the server's
 * own function. The request is interrupted with the Effect that runs it.
 */
export function actionStubs(path: string, names: readonly string[]): string {
  return [
    `import { Effect } from "effect";`,
    `import { rpc } from "ripple/internal/client";`,
    ...names.map(
      (name) =>
        `export const ${name} = (...args) => Effect.tryPromise({ try: (signal) => rpc(${JSON.stringify(actionHash(path, name))}, args, { s: signal, r: new Set() }), catch: (error) => error });`,
    ),
  ].join("\n");
}
