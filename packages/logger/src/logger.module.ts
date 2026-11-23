import type {
  ConfigurableModule,
  ModuleContribution,
  ModuleGraph,
  ModuleLifecycle,
} from "@effex/core/contracts";
import { LoggingService, Module, moduleLayer } from "@effex/core";
import { Context, Effect, Layer, Logger, References } from "effect";
import type { LoggerLayerOptions, LoggerModuleOptions, LoggerOptions } from "./types/logger.js";
import { isLayer } from "./lib/is-layer.js";

function validate(value: unknown) {
  return Logger.isLogger(value)
    ? Effect.succeed(value)
    : // @effect-diagnostics-next-line globalErrorInEffectFailure:off
      Effect.fail(new TypeError("LoggerModule requires an Effect Logger adapter"));
}

function install<E, R>(layer: Layer.Layer<never, E, R>) {
  return Layer.effectContext(
    Effect.gen(function* () {
      const environment = yield* Effect.context<never>();
      const logging =
        Context.getOrUndefined(environment, LoggingService.key) ?? new LoggingService(environment);
      const scope = yield* Effect.scope;
      const added = yield* Layer.buildWithScope(layer, scope);
      const providers = Context.get(added, References.CurrentLoggers);
      yield* Effect.acquireRelease(
        Effect.sync(() => logging.swapProvider(providers)),
        (previous) =>
          Effect.sync(() => {
            logging.swapProvider(previous);
          }),
      );
      return logging.context();
    }),
  );
}

@Module<ConfigurableModule<LoggerModuleOptions>>()
export class LoggerModule implements ModuleLifecycle {
  static layer<E = never, R = never, EL = never, RL = never>(
    options: LoggerOptions<E, R> | LoggerLayerOptions<EL, RL>,
  ) {
    const definition = {
      name: "logger",
    };
    if ("layer" in options) {
      if (!isLayer(options.layer)) {
        throw new TypeError("LoggerModule requires a logger Layer");
      }
      return moduleLayer(install(options.layer), definition);
    }
    const source = Effect.isEffect(options.logger)
      ? Effect.flatMap(options.logger, validate)
      : validate(options.logger);
    return moduleLayer(
      install(Logger.layer([source], { mergeWithExisting: options.mergeWithExisting ?? false })),
      definition,
    );
  }

  static configure(
    options: readonly LoggerModuleOptions[],
    graph: ModuleGraph,
  ): ModuleContribution {
    if (!options.length) {
      throw new TypeError("LoggerModule requires logger configuration");
    }
    const owners = graph.uses.filter((use) => use.module === LoggerModule).map((use) => use.owner);
    if (graph.root === LoggerModule) {
      owners.push(LoggerModule);
    }
    for (const option of options) {
      const bindings = ["logger", "layer", "useFactory"].filter((key) => key in option);
      if (bindings.length !== 1) {
        throw new TypeError("LoggerModule requires exactly one logger, layer or useFactory");
      }
      if ("applicationConfig" in option) {
        throw new TypeError("LoggerModule cannot change application settings");
      }
    }
    return {
      applicationLayers: options.map((option, index) => {
        const owner = owners[index];
        if (!owner) {
          throw new Error("Missing LoggerModule owner");
        }
        return {
          owner,
          inject: [...("useFactory" in option ? (option.inject ?? []) : []), LoggingService],
          useFactory: (...dependencies: never[]) => {
            const injected = dependencies.slice(0, -1);
            let value;
            if ("useFactory" in option) {
              value = Reflect.apply(option.useFactory, undefined, injected);
            } else if ("layer" in option) {
              value = option.layer;
            } else {
              value = option.logger;
            }
            if (isLayer(value)) {
              if ("mergeWithExisting" in option && option.mergeWithExisting !== undefined) {
                throw new TypeError("A logger Layer must configure its own merging policy");
              }
              return LoggerModule.layer({ layer: value });
            }
            return LoggerModule.layer({
              logger: value,
              ...("mergeWithExisting" in option && option.mergeWithExisting !== undefined
                ? { mergeWithExisting: option.mergeWithExisting }
                : {}),
            });
          },
        };
      }),
    };
  }

  onStartupInit() {
    return Effect.logDebug("Logger provider installed");
  }
}
