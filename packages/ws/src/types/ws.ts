import type { ServiceClass } from "@effex/core/contracts";
import type { EventContext, EventHandler } from "@effex/events";
import type { Socket } from "effect/socket/Socket";
import type { HttpRouter, HttpServerRequest } from "effect/http";
import type { Schema } from "effect";

export type WsFrame = string | Uint8Array;

export interface WsCodec {
  decode(frame: WsFrame): unknown;
  encode(message: unknown): WsFrame;
}

export interface WsEventContext<M = unknown> extends EventContext<M> {
  readonly request: HttpServerRequest.HttpServerRequest;
  readonly socket: Socket;
  readonly message: M;
  readonly rawMessage: WsFrame;
}

export interface WsEventHandler<M = unknown, R = unknown> extends EventHandler<
  WsEventContext<M>,
  R
> {}

export interface UseWSOptions {
  readonly server: { readonly url: HttpRouter.PathInput };
  readonly handlers: readonly ServiceClass<WsEventHandler>[];
  readonly codec?: WsCodec;
  readonly envelope?: Schema.Constraint;
}
