import type { Provider } from "@efkit/core/contracts";
import { invoke, serviceKey } from "@efkit/core";
import { CurrentLifecycleContext } from "@efkit/core/runtime";
import { Context, Effect, Exit } from "effect";
import type { FeaturePlan, FeatureSubject } from "../types/feature.js";
import { FeatureFlagAdapter } from "../contracts/abstracts/feature-flag-adapter.js";
import { featureSubject } from "../runtime/subject.js";

/** The branch an evaluation selects: a string, a number or a boolean names the branch of that value. */
function branchName(value: unknown): string | undefined {
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean"
    ? String(value)
    : undefined;
}

/** Reads the adapter and the branches once and decides its feature per operation. */
class FeatureReader {
  constructor(
    private readonly key: string,
    private readonly adapter: FeatureFlagAdapter,
    private readonly branches: ReadonlyMap<string, unknown>,
    private readonly fallback: string,
  ) {}

  decide(subject: FeatureSubject): Effect.Effect<unknown> {
    return Effect.gen({ self: this }, function* () {
      const exit = yield* Effect.exit(
        invoke(() => this.adapter.evaluate(this.key, subject)) as Effect.Effect<unknown, unknown>,
      );
      const name = branchName(Exit.isSuccess(exit) ? exit.value : undefined);
      return name !== undefined && this.branches.has(name)
        ? this.branches.get(name)
        : this.branches.get(this.fallback);
    });
  }
}

/** The providers `UseFeatures` declares for one feature, each built in its module's scope. */
export function featureProviders(plan: FeaturePlan): Provider[] {
  const { token, reader } = plan;
  return [
    ...plan.built,
    {
      token: reader,
      *use() {
        const adapter = yield* serviceKey(FeatureFlagAdapter);
        const branches = new Map<string, unknown>();
        for (const [name, branch] of plan.branches) {
          branches.set(name, yield* serviceKey(branch));
        }
        return new FeatureReader(plan.key, adapter, branches, plan.default);
      },
    },
    {
      token,
      lifetime: "request",
      *use() {
        const decisions = yield* serviceKey(reader);
        const context = yield* Effect.context<never>();
        return yield* decisions.decide(
          featureSubject(Context.get(context, CurrentLifecycleContext)),
        );
      },
    },
  ];
}
