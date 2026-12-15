import type { UiEnvironment, UiPlatformContract, UiWork } from "@efkit/ui-platform";
import type {
  AsyncContext,
  HandleRpcOptions,
  RpcEntry,
  RuntimePrimitives,
} from "@ripple-ts/adapter/rpc";
import { runtime as node } from "@ripple-ts/adapter-node";
import { build_rpc_lookup, handle_rpc_request } from "@ripple-ts/adapter/rpc";
import { Stream } from "effect";
import { executeServerFunction } from "ripple/server";
import { rippleRpcPath } from "../lib/ripple-rpc-path.js";

type ServerFunction = (...args: never[]) => unknown;

/** The `_$_server_$_` export of each `.tsrx` module with `module server`, by root-relative path. */
export type RippleServerFunctions = Record<string, Record<string, ServerFunction>>;

type Call = NonNullable<UiPlatformContract["call"]>;

/**
 * One call of a server function. A function that returns an Effect `Stream` is answered as a
 * stream: Ripple sends each element as it is produced and the browser reads them as they arrive.
 * The stream runs with the services of the page the call came from, and ends when the browser
 * stops reading or the request is aborted.
 */
async function streamed(environment: UiEnvironment, call: () => unknown): Promise<unknown> {
  const result = await environment.run(call as () => UiWork<unknown>);
  return Stream.isStream(result)
    ? environment.run(() => Stream.toAsyncIterableEffect(result) as UiWork<unknown>)
    : result;
}

/**
 * Serves Ripple's server functions: the functions indexed by the hash Ripple's compiler gives
 * them, each call decoded by Ripple and run in the environment of the page the browser named.
 * A call that names no page, or a function nobody declared, is not found.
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
          ? (...args: unknown[]) => streamed(environment, () => fn(...args))
          : null;
      },
      executeServerFunction: executeServerFunction as HandleRpcOptions["executeServerFunction"],
      asyncContext,
      trustProxy: false,
    };
    return handle_rpc_request(web, options);
  };
}
