import type { RpcAdapter, RpcServeContext } from "@efkit/rpc";
import type { HttpServerRequest } from "effect/http";
import { documentation } from "@efkit/core";
import { FetchHandler } from "@efkit/http";
import { HostCalls } from "@efkit/rpc";
import { Cause, Effect, Exit } from "effect";
import { RpcSerialization } from "effect/rpc";
import { InvalidJsonRpcParams } from "../errors/invalid-params.js";
import { jsonRpcCall } from "./json-rpc-call.js";
import { jsonRpcMethods } from "./json-rpc-methods.js";
import { jsonRpcOpenRpc } from "./json-rpc-open-rpc.js";

/** A message the serializer decoded; a call carries `tag`, and `isNotification` when it has no `id`. */
interface Decoded {
  readonly _tag: string;
  readonly id: string | number;
  readonly tag: unknown;
  readonly payload: unknown;
  readonly isNotification?: true;
}

/** A response the serializer encodes: a call's exit, or a defect it answers with `-32600` and a null `id`. */
type Reply =
  | {
      readonly _tag: "Exit";
      readonly requestId: string | number;
      readonly exit:
        | { readonly _tag: "Success"; readonly value: unknown }
        | {
            readonly _tag: "Failure";
            readonly cause: readonly [{ readonly _tag: "Fail"; readonly error: unknown }];
          };
    }
  | { readonly _tag: "Defect"; readonly defect: unknown };

type Failure = readonly [code: number, message: string];

/** What one adapter serves: its handlers' calls and the document `rpc.discover` answers. */
interface Served {
  readonly calls: HostCalls;
  readonly methods: ReadonlyMap<string, (params: unknown) => Effect.Effect<unknown, unknown>>;
  readonly document: unknown;
}

const methodNotFound: Failure = [-32601, "Method not found"];
const invalidRequest: Failure = [-32600, "Invalid Request"];
const invalidParams: Failure = [-32602, "Invalid params"];
const internalError: Failure = [-32603, "Internal error"];

const serialization = RpcSerialization.jsonRpc({ controlMessages: false });

/** The response to a body that is not JSON, built here because nothing was decoded to answer. */
const parseError = JSON.stringify({
  jsonrpc: "2.0",
  id: null,
  error: { code: -32700, message: "Parse error" },
});

/** A dropped or non-call item; the serializer answers it with `-32600` and a null `id`. */
const notARequest = (): Reply => ({
  _tag: "Defect",
  defect: new RpcSerialization.JsonRpcDecodeError(),
});

/** A failed call. The adapter builds it so the failure's own message and cause stay off the wire. */
function failure(requestId: string | number, [code, message]: Failure): Reply {
  return {
    _tag: "Exit",
    requestId,
    exit: { _tag: "Failure", cause: [{ _tag: "Fail", error: { code, message } }] },
  };
}

/** A call's response: its result, or a fixed error. An `undefined` result is JSON `null`. */
function exitOf(requestId: string | number, exit: Exit.Exit<unknown, unknown> | undefined): Reply {
  if (exit !== undefined && Exit.isSuccess(exit)) {
    return { _tag: "Exit", requestId, exit: { _tag: "Success", value: exit.value ?? null } };
  }
  const invalid = exit !== undefined && Cause.squash(exit.cause) instanceof InvalidJsonRpcParams;
  return failure(requestId, invalid ? invalidParams : internalError);
}

function respond(body: string): Response {
  return new Response(body, { headers: { "content-type": serialization.contentType } });
}

/** Answers one POST body: every call's response, or nothing when the body holds only notifications. */
async function answer(req: Request, { calls, methods, document }: Served): Promise<Response> {
  const text = await req.text();
  const replies: Reply[] = [];
  // The parser keeps a batch's bookkeeping, so each request decodes with its own.
  const parser = serialization.makeUnsafe({
    onDecodeError: () => {
      replies.push(notARequest());
    },
  });
  let messages: ReadonlyArray<Decoded>;
  try {
    messages = parser.decode(text) as typeof messages;
  } catch (error) {
    if (!(error instanceof SyntaxError)) {
      throw error;
    }
    return respond(parseError);
  }
  const runs: Promise<void>[] = [];
  for (const message of messages) {
    const request = message._tag === "Request" ? message : undefined;
    const tag = request?.tag;
    if (request === undefined || typeof tag !== "string") {
      // A response, or a call whose method is not a string: not valid JSON-RPC.
      replies.push(
        request && !request.isNotification ? failure(request.id, invalidRequest) : notARequest(),
      );
      continue;
    }
    const reply = (response: Reply) => {
      if (!request.isNotification) {
        replies.push(response);
      }
    };
    if (tag === "rpc.discover") {
      reply({ _tag: "Exit", requestId: request.id, exit: { _tag: "Success", value: document } });
      continue;
    }
    const call = methods.get(tag);
    if (!call) {
      reply(failure(request.id, methodNotFound));
      continue;
    }
    // A rejected run was aborted or died; it answers the internal error like any other failure.
    const done = (exit?: Exit.Exit<unknown, unknown>) => reply(exitOf(request.id, exit));
    // Without `params` the call receives the empty by-name parameters.
    runs.push(
      calls.run(Effect.exit(call(request.payload ?? {})), req.signal).then(done, () => done()),
    );
  }
  await Promise.all(runs);
  const body = parser.encode(replies);
  if (typeof body !== "string") {
    return new Response(null, { status: 204 });
  }
  // The serializer writes a single response as an object; a batch answers an array.
  return respond(isBatch(text) && body.startsWith("{") ? `[${body}]` : body);
}

/** A batch is an Array with at least one value; an empty array is answered as one object. */
function isBatch(text: string): boolean {
  return /^\s*\[\s*[^\s\]]/.test(text);
}

export interface JsonRpcAdapterOptions {
  readonly path?: string;
}

/**
 * Serves JSON-RPC 2.0 through a host-selected Effect HTTP server. `anyPath` is set when
 * `path` was read at bootstrap: the route then matches every path and the adapter
 * answers 404 outside it.
 */
export class JsonRpcAdapter implements RpcAdapter {
  readonly #http = new FetchHandler();

  constructor(
    readonly path?: string,
    private readonly anyPath = false,
  ) {}

  handle(request: HttpServerRequest.HttpServerRequest) {
    return this.#http.handle(request);
  }

  serve({ bus, metadata, registrations, ready }: RpcServeContext) {
    const http = this.#http;
    const { path, anyPath } = this;
    return Effect.gen(function* () {
      const calls = new HostCalls(yield* Effect.context<never>());
      const methods = jsonRpcMethods(registrations, metadata);
      const served: Served = {
        calls,
        methods: new Map(methods.map((method) => [method.name, jsonRpcCall(bus, ready, method)])),
        document: jsonRpcOpenRpc(
          methods,
          new Map(
            methods.map((method) => [
              method.handler,
              metadata.get(documentation.operation, method.handler),
            ]),
          ),
          path ?? "/",
        ),
      };
      yield* http.prepare((req) => {
        if (anyPath && new URL(req.url).pathname !== (path ?? "/")) {
          return Promise.resolve(new Response(null, { status: 404 }));
        }
        return req.method === "POST"
          ? answer(req, served)
          : Promise.resolve(new Response(null, { status: 405, headers: { allow: "POST" } }));
      });
      yield* Effect.addFinalizer(calls.abortAll);
      return Effect.never;
    });
  }
}
