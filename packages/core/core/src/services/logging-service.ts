import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Logger from "effect/Logger";
import * as References from "effect/References";
import type {
  ApplicationHookContext,
  LoggerInstall,
  ModuleContext,
  ModuleUse,
} from "../types/core.js";
import { DECLARATION_WRITER } from "../composition/declaration-writer.js";

export class LoggingService {
  static readonly key = Context.Service<LoggingService, LoggingService>("efkit/LoggingService");
  #providers: ReadonlySet<Logger.Logger<unknown, unknown>>;
  readonly #router: Logger.Logger<unknown, void>;
  readonly #parent: LoggingService | undefined;
  readonly #annotations: Readonly<Record<string, unknown>>;
  readonly loggers: ReadonlySet<Logger.Logger<unknown, unknown>>;

  constructor(
    private readonly environment: Context.Context<never>,
    child?: {
      readonly parent: LoggingService;
      readonly annotations: Readonly<Record<string, unknown>>;
    },
  ) {
    if (child) {
      this.#parent = child.parent;
      this.#annotations = child.annotations;
      this.#providers = new Set();
      this.#router = child.parent.#router;
      this.loggers = child.parent.loggers;
    } else {
      this.#parent = undefined;
      this.#annotations = {};
      this.#providers = new Set(Context.get(environment, References.CurrentLoggers));
      this.#router = Logger.make((options) => {
        for (const provider of this.#providers) {
          provider.log(options);
        }
      });
      this.loggers = new Set([this.#router]);
    }
    Object.freeze(this);
  }

  /** A view writing to the same providers, with `annotations` added to every log. */
  child(annotations: Readonly<Record<string, unknown>>): LoggingService {
    const parent = this.#parent ?? this;
    return new LoggingService(this.environment, {
      parent,
      annotations: { ...this.#annotations, ...annotations },
    });
  }

  swapProvider(
    provider: Logger.Logger<unknown, unknown> | ReadonlySet<Logger.Logger<unknown, unknown>>,
  ): ReadonlySet<Logger.Logger<unknown, unknown>> {
    if (this.#parent) {
      return this.#parent.swapProvider(provider);
    }
    const previous = this.#providers;
    const providers = Logger.isLogger(provider) ? [provider] : [...provider];
    if (providers.some((entry) => !Logger.isLogger(entry))) {
      throw new TypeError("Logging providers must be Effect Logger adapters");
    }
    this.#providers = new Set(
      providers.flatMap((entry) => (entry === this.#router ? [...previous] : [entry])),
    );
    return previous;
  }

  /**
   * Queues a logger Layer built in the registration owner's scope. It installs before ordinary
   * providers acquire, so their acquisition and release logs reach the installed providers.
   */
  stageInstall(
    context: ApplicationHookContext | ModuleContext,
    registration: ModuleUse,
    install: LoggerInstall,
  ): void {
    const writer: unknown = Reflect.get(context, DECLARATION_WRITER);
    if (typeof writer !== "function") {
      throw new TypeError("Logger installs may only be staged during an active init hook");
    }
    Reflect.apply(writer, undefined, [registration, install]);
  }

  context(): Context.Context<LoggingService> {
    if (this.#parent) {
      return this.#parent.context();
    }
    return Context.make(LoggingService.key, this).pipe(
      Context.add(References.CurrentLoggers, this.loggers),
    );
  }

  info(...message: readonly unknown[]): void {
    this.#write(Effect.logInfo(...message));
  }
  warn(...message: readonly unknown[]): void {
    this.#write(Effect.logWarning(...message));
  }
  error(...message: readonly unknown[]): void {
    this.#write(Effect.logError(...message));
  }
  debug(...message: readonly unknown[]): void {
    this.#write(Effect.logDebug(...message));
  }

  #write(effect: Effect.Effect<void>): void {
    if (this.#parent) {
      this.#parent.#write(effect.pipe(Effect.annotateLogs(this.#annotations)));
      return;
    }
    // Synchronous public API boundary for modules that do not return Effects.
    Effect.runSync(
      effect.pipe(Effect.provideContext(Context.merge(this.environment, this.context()))),
    );
  }
}
