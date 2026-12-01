import type { Token } from "@effex/core/contracts";
import type { MessagingAdapterDefinition } from "@effex/messaging";
import { createToken } from "@effex/core/extension";
import { JsonMessageCodec } from "@effex/messaging";
import { Context, Effect } from "effect";
import { Server } from "socket.io";
import { SocketIoAdapter } from "./socket-io-adapter.js";

export interface SocketIoOptions {
  readonly connection: Server | Token<Server>;
  readonly events: readonly string[];
  readonly namespace?: string;
  /** When supplied, this registration owns listening and closes the server. */
  readonly port?: number;
}

/** A Socket.IO adapter. `token` names it for injection; one is generated when omitted. */
export function socketio(
  options: SocketIoOptions,
  token: Token<SocketIoAdapter> = createToken<SocketIoAdapter>("messaging/socket-io"),
): MessagingAdapterDefinition<SocketIoAdapter> {
  const { connection } = options;
  const injected =
    typeof connection === "symbol" || typeof connection === "function" || Context.isKey(connection);
  if (
    (!injected && !(connection instanceof Server)) ||
    !options.events?.length ||
    options.events.some((event) => typeof event !== "string" || !event)
  ) {
    throw new TypeError("socketio requires a Socket.IO Server connection and event names");
  }
  return {
    token,
    provider: {
      token,
      inject: injected ? [connection] : [],
      useEffect: (resolved: Server) =>
        Effect.sync(() => {
          const server = injected ? resolved : (connection as Server);
          if (!(server instanceof Server)) {
            throw new TypeError("socketio connection must resolve to a Socket.IO Server");
          }
          return new SocketIoAdapter(server, options);
        }),
    },
    channels: options.events,
    codec: JsonMessageCodec,
  };
}
