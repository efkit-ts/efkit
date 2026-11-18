import { Context, Effect, Logger, References } from "effect";

export class LoggingService {
  static readonly key = Context.Service<LoggingService, LoggingService>("effex/LoggingService");
  #providers: ReadonlySet<Logger.Logger<unknown, unknown>>;
  readonly #router: Logger.Logger<unknown, void>;
  readonly loggers: ReadonlySet<Logger.Logger<unknown, unknown>>;

  constructor(private readonly environment: Context.Context<never>) {
    this.#providers = new Set(Context.get(environment, References.CurrentLoggers));
    this.#router = Logger.make((options) => {
      for (const provider of this.#providers) {
        provider.log(options);
      }
    });
    this.loggers = new Set([this.#router]);
    Object.freeze(this);
  }

  swapProvider(
    provider: Logger.Logger<unknown, unknown> | ReadonlySet<Logger.Logger<unknown, unknown>>,
  ): ReadonlySet<Logger.Logger<unknown, unknown>> {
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

  context(): Context.Context<LoggingService> {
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
    // Synchronous public API boundary for modules that do not return Effects.
    Effect.runSync(
      effect.pipe(Effect.provideContext(Context.merge(this.environment, this.context()))),
    );
  }
}
