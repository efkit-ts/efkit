import type { Context } from "effect";
import { hookRuntime } from "@efkit/ui-platform-lit/hooks";

/** Resolves a service from the page environment synchronously, when the page provides it. */
export function useService<I, S>(token: Context.Key<I, S>): S | undefined {
  return hookRuntime.service(token);
}
