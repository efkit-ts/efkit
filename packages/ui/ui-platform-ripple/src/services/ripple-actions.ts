import type {
  AsyncContext,
  HandleRpcOptions,
  RpcEntry,
  RuntimePrimitives,
} from "@ripple-ts/adapter/rpc";
import {
  publicFailure,
  runAnswered,
  type ServerFunctions,
  type UiPlatformContract,
  type Work,
} from "@efkit/ui-platform";
import { runtime as node } from "@ripple-ts/adapter-node";
import { build_rpc_lookup, handle_rpc_request } from "@ripple-ts/adapter/rpc";
import { executeServerFunction } from "ripple/server";
import { rippleRpcPath } from "../lib/ripple-rpc-path.js";

/** The `__efkitInline` exports of each `.tsrx` module the build compiled, by root-relative path. */
export type RippleServerFunctions = ServerFunctions;

type Call = NonNullable<UiPlatformContract["call"]>;

/**
 * Serves the server functions of `useServerAction`: the functions indexed by the hash Ripple's runtime gives
 * them, each call decoded by Ripple and run in the environment of the page the browser named.
 * A function that returns an Effect `Stream` is answered as a stream: Ripple sends each element
 * as it is produced, and the stream ends when the browser stops reading or the request aborts.
 * A call that names no page, or a function nobody declared, is not found. A failure answers
 * only the message `publicFailure` allows.
 */
export function rippleActions(
  serverFunctions: RippleServerFunctions,
  runtime: RuntimePrimitives = node,
): Call {
  const lookup: Map<string, RpcEntry> = build_rpc_lookup(serverFunctions, runtime.hash);
  const asyncContext: AsyncContext = runtime.createAsyncContext();
  return (hash, request, environment) => {
    // Ripple's handler reads the hash from its own path; the request keeps its body and headers.
    const web = new Request(new URL(`${rippleRpcPath}${hash}`, request.url), request);
    const options: HandleRpcOptions = {
      resolveFunction: (hash) => {
        const entry = lookup.get(hash);
        const fn = entry?.serverObj[entry.funcName];
        return typeof fn === "function" && environment
          ? (...args: unknown[]) =>
              runAnswered(environment, () => fn(...args) as Work<unknown>).catch(
                async (error: unknown) => {
                  throw await publicFailure(environment, error);
                },
              )
          : null;
      },
      executeServerFunction: executeServerFunction as HandleRpcOptions["executeServerFunction"],
      asyncContext,
      trustProxy: false,
    };
    return handle_rpc_request(web, options);
  };
}
