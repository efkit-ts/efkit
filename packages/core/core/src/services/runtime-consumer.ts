import type * as Effect from "effect/Effect";
import type { ModuleClass, ProviderPlan, Token } from "../types/core.js";
import { assertLifetimeEdge } from "../providers/assert-lifetime-edge.js";

/** A module's option factory, named as the planner named an injected configuration input. */
interface ModuleOption {
  readonly owner: ModuleClass;
  readonly requester: string;
}

type AcquireConsumer = ProviderPlan | ModuleClass | ModuleOption;

/** Resolves a token a factory read: acquires its provider when needed, then returns its value. */
export type AcquireResolve = (
  token: Token,
  consumer: AcquireConsumer,
) => Effect.Effect<unknown, unknown>;

/** Demands plans the acquisition does not hold yet; set only before init. */
export type AcquireDemand = (token: Token, consumer: AcquireConsumer) => readonly ProviderPlan[];

function ownerOf(consumer: AcquireConsumer): ModuleClass | undefined {
  if (typeof consumer === "function") {
    return consumer;
  }
  if ("provider" in consumer) {
    return consumer.owners?.values().next().value;
  }
  return consumer.owner;
}

/** A factory read of a scoped provider from a singleton factory captures it; reject it. */
function assertFactoryLifetime(target: ProviderPlan, consumer: AcquireConsumer): void {
  if (
    typeof consumer !== "function" &&
    "provider" in consumer &&
    consumer.lifetime === "singleton" &&
    target.lifetime !== "singleton"
  ) {
    assertLifetimeEdge(consumer, target.provider.token, target.lifetime);
  }
}

function ownersOf(consumer: AcquireConsumer): ReadonlySet<ModuleClass> | undefined {
  if (typeof consumer === "function") {
    return new Set([consumer]);
  }
  return "provider" in consumer ? consumer.owners : new Set([consumer.owner]);
}

/** Consumer-shape helpers shared by acquisition and startup demand. */
export const runtimeConsumer = {
  ownerOf,
  assertFactoryLifetime,
  ownersOf,
} as const;
