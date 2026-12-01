import type { EffectProvider, Token } from "@effex/core/contracts";
import type { LazyOptions } from "@effex/core/extension";
import { Context, Effect } from "effect";

interface ServerProviderConfig<Options, Connection, A> {
  readonly name: string;
  /** Fail when no connection is given, instead of letting the adapter create its own. */
  readonly required: boolean;
  readonly accepts: (value: unknown) => value is Connection;
  readonly make: (options: Omit<Options, "connection">, connection: Connection | undefined) => A;
}

function isToken(value: unknown): value is Token {
  return typeof value === "symbol" || typeof value === "function" || Context.isKey(value);
}

/**
 * The provider of a server adapter built from its `options`: given directly, or from
 * `{ inject, useFactory }`. A static `connection` may be a token for the caller's server; a factory
 * injects the server itself and returns it.
 */
export function serverProvider<
  A,
  Options extends { readonly connection?: unknown },
  Connection,
  Deps extends readonly Token[],
>(
  token: Token<A>,
  options: LazyOptions<Options, Deps>,
  { name, required, accepts, make }: ServerProviderConfig<Options, Connection, A>,
): EffectProvider<A> {
  const factory =
    "useFactory" in options && typeof options.useFactory === "function" ? options : undefined;
  const fixed = factory ? undefined : (options as Options);
  const injected = fixed && isToken(fixed.connection) ? fixed.connection : undefined;
  if (
    fixed &&
    !injected &&
    (fixed.connection === undefined ? required : !accepts(fixed.connection))
  ) {
    throw new TypeError(`${name} requires a server instance or injection token`);
  }
  return {
    token,
    inject: injected ? [injected] : [...(factory?.inject ?? [])],
    useEffect: (...resolved: never[]) => {
      const { connection, ...rest } = (
        factory ? (factory.useFactory as (...values: never[]) => Options)(...resolved) : fixed!
      ) as Options;
      const server = injected ? resolved[0] : connection;
      const valid = server === undefined ? !required : accepts(server);
      return valid
        ? Effect.succeed(make(rest, server as Connection | undefined))
        : // @effect-diagnostics-next-line globalErrorInEffectFailure:off
          Effect.fail(new TypeError(`${name} connection must resolve to a server instance`));
    },
  };
}
