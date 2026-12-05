import type { Provider, Token } from "@efkit/core/contracts";
import type { LazyOptions } from "@efkit/core/extension";
import { serviceKey } from "@efkit/core";
import { lazy } from "@efkit/core/extension";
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
 * The provider of a server adapter built from its `options`: the value, or a generator that reads
 * what it needs. A `connection` may be a token for the caller's server; a generator may read the
 * server itself and return it.
 */
export function serverProvider<A, Options extends { readonly connection?: unknown }, Connection>(
  token: Token<A>,
  options: LazyOptions<Options>,
  { name, required, accepts, make }: ServerProviderConfig<Options, Connection, A>,
): Provider<A> {
  const input = lazy(options);
  const fixed = input.known?.value;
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
    *use() {
      const { connection, ...rest } = yield* input;
      const server = isToken(connection) ? yield* serviceKey(connection) : connection;
      const valid = server === undefined ? !required : accepts(server);
      if (!valid) {
        throw new TypeError(`${name} connection must resolve to a server instance`);
      }
      return make(rest, server as Connection | undefined);
    },
  };
}
