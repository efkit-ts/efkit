import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

const enabled = new WeakSet<object>();

/** Decodes through Effect Schema, enabling lazy JIT compilation once per non-Unknown model. */
export function decodeCompiled(model: Schema.Constraint, value: unknown) {
  const ast = model === Schema.Unknown ? undefined : (model as { ast?: object }).ast;
  if (ast === undefined || enabled.has(ast)) {
    return Schema.decodeUnknownEffect(model)(value);
  }
  return Effect.flatMap(
    Effect.promise(() => import("effect/schema/SchemaJITCompiler")),
    ({ enable }) => {
      if (!enabled.has(ast)) {
        enable(ast as Parameters<typeof enable>[0]);
        enabled.add(ast);
      }
      return Schema.decodeUnknownEffect(model)(value);
    },
  );
}
