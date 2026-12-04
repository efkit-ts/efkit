import type { ComposableDecorator } from "@efkit/utils";
import { applyDecorators } from "@efkit/utils";
import type { LazyGenerator, ModuleClass } from "../types/core.js";
import type { Lazy } from "../types/lazy-options.js";
import { lazy } from "../runtime/lazy.js";

type ModuleDecorator = (target: ModuleClass) => void;
type Input<T> = T | Lazy<T> | LazyGenerator<T>;

/** How a capability decorator takes its static part and its options. */
export interface DecoratorDefinition<Options, Statics, Resolved> {
  /** Used in error messages, for example "UseRetry". */
  readonly name: string;
  /** Whether the static part comes before the options or after them. */
  readonly input: "statics-first" | "options-first";
  /** Options used when the call omits them. Without it, omitted options throw. */
  readonly defaults?: Options;
  /** Normalizes or rejects options: at decoration for values, at bootstrap for generators. */
  readonly check?: (options: Options) => Resolved;
  readonly decorate: (
    options: Lazy<Resolved>,
    statics: Statics,
  ) => readonly (ModuleDecorator | ComposableDecorator)[];
}

function decorator(
  definition: DecoratorDefinition<unknown, unknown, unknown>,
  statics: unknown,
  options: unknown,
): ModuleDecorator {
  if (options === undefined) {
    if (definition.defaults === undefined) {
      throw new TypeError(`${definition.name} requires options`);
    }
    options = definition.defaults;
  }
  const input = lazy(options);
  const check = definition.check;
  // A value is checked now, so its error surfaces at decoration; a generator is checked at bootstrap.
  const resolved = check
    ? input.known
      ? lazy(check(input.known.value))
      : lazy(function* () {
          return check(yield* input);
        })
    : input;
  return applyDecorators(...definition.decorate(resolved as Lazy<never>, statics));
}

/**
 * Builds a module decorator from its static part and its options. A `statics-first` decorator is
 * called `(statics, options?)`, an `options-first` decorator `(options?, statics?)`. `decorate`
 * receives the options as a `Lazy`: `yield* options` inside a provider factory gives the value.
 */
export function createDecorator<Options, Statics, Resolved = Options>(
  definition: DecoratorDefinition<Options, Statics, Resolved> & {
    readonly input: "statics-first";
  },
): (statics: Statics, options?: Input<Options>) => ModuleDecorator;
export function createDecorator<Options, Statics = undefined, Resolved = Options>(
  definition: DecoratorDefinition<Options, Statics, Resolved> & {
    readonly input: "options-first";
  },
): (options?: Input<Options>, statics?: Statics) => ModuleDecorator;
export function createDecorator(
  definition: DecoratorDefinition<unknown, unknown, unknown>,
): (...args: unknown[]) => ModuleDecorator {
  return definition.input === "statics-first"
    ? (statics, options) => decorator(definition, statics, options)
    : (options, statics) => decorator(definition, statics, options);
}
