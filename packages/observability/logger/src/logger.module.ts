import type { LazyOptions } from "@efkit/core";
import type {
  ApplicationHookContext,
  ConfiguredModule,
  ModuleConfig,
  ModuleLifecycle,
} from "@efkit/core/contracts";
import { LoggingService, Module, moduleLayer, serviceKey } from "@efkit/core";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Logger from "effect/Logger";
import * as References from "effect/References";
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

@Module({ rootOnly: true, unique: true })
export class LoggerModule implements ModuleLifecycle<LoggerModuleOptions> {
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
    options: LazyOptions<LoggerModuleOptions>,
  ): ConfiguredModule<typeof LoggerModule, LoggerModuleOptions> {
    return { module: LoggerModule, options };
  }

  onStartupInit(config: ModuleConfig<LoggerModuleOptions>, context: ApplicationHookContext) {
    if (
      !config.registrations.length ||
      config.registrations.some(({ options }) => options === undefined)
    ) {
      throw new TypeError("LoggerModule requires logger configuration");
    }
    const registrations = config.registrations.map(({ options }) => ({ option: options! }));
    for (const { option } of registrations) {
      const bindings = ["logger", "layer", "adapter"].filter((key) => key in option);
      if (bindings.length !== 1) {
        throw new TypeError("LoggerModule requires exactly one logger, layer or adapter");
      }
      if ("applicationConfig" in option) {
        throw new TypeError("LoggerModule cannot change application settings");
      }
      if (
        "adapter" in option &&
        typeof option.adapter !== "symbol" &&
        typeof option.adapter !== "function" &&
        !Context.isKey(option.adapter)
      ) {
        throw new TypeError("LoggerModule requires an adapter token");
      }
    }
    const logging = context.get(LoggingService);
    for (const [index, { option }] of registrations.entries()) {
      logging.stageInstall(context, config.registrations[index]!, {
        layer: function* () {
          let value: unknown;
          if ("adapter" in option) {
            if (
              typeof option.adapter !== "symbol" &&
              typeof option.adapter !== "function" &&
              !Context.isKey(option.adapter)
            ) {
              throw new TypeError("LoggerModule requires an adapter token");
            }
            value = yield* serviceKey(option.adapter);
            if (!Logger.isLogger(value)) {
              throw new TypeError("LoggerModule requires an Effect Logger adapter");
            }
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
            logger: value as LoggerOptions["logger"],
            ...("mergeWithExisting" in option && option.mergeWithExisting !== undefined
              ? { mergeWithExisting: option.mergeWithExisting }
              : {}),
          });
        },
      });
    }
  }

  onStartupStart() {
    return Effect.logDebug("Logger provider installed");
  }
}
