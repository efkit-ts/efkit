import type { AsyncContext, RpcEntry, RuntimePrimitives } from "@ripple-ts/adapter/rpc";
import { build_rpc_lookup } from "@ripple-ts/adapter/rpc";
import { Context } from "effect";
import type { RippleServerFunctions } from "./ripple-actions.js";

interface RippleRpcPlan {
  readonly lookup: Map<string, RpcEntry>;
  readonly asyncContext: AsyncContext;
}

/** What serves Ripple's server functions: the functions by Ripple's hash, and the call context. */
export class RippleRpc extends Context.Service<RippleRpc, RippleRpcPlan>()("efkit/ui/ripple/Rpc") {
  /** Indexes the declared server functions the way Ripple's compiler stamps their calls. */
  static from(functions: RippleServerFunctions, runtime: RuntimePrimitives): RippleRpcPlan {
    return {
      lookup: build_rpc_lookup(functions, runtime.hash),
      asyncContext: runtime.createAsyncContext(),
    };
  }
}
