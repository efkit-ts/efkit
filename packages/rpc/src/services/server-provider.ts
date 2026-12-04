import type { Provider, Token } from "@efkit/core/contracts";
import type { LazyOptions } from "@efkit/core/extension";
import { serviceKey } from "@efkit/core";
import { Context } from "effect";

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
): Provider<A> {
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
  const inject: readonly Token[] = injected ? [injected] : [...(factory?.inject ?? [])];
  return {
    token,
    *use() {
      const values: unknown[] = [];
      for (const dependency of inject) {
        values.push(yield* serviceKey(dependency));
      }
      const { connection, ...rest } = (
        factory ? (factory.useFactory as (...values: unknown[]) => Options)(...values) : fixed!
      ) as Options;
      const server = injected ? values[0] : connection;
      const valid = server === undefined ? !required : accepts(server);
      if (!valid) {
        throw new TypeError(`${name} connection must resolve to a server instance`);
      }
      return make(rest, server as Connection | undefined);
    },
  };
}
