import type { UseChangeTrackerOptions } from "@efkit/change-tracker";
import type { ModuleContext } from "@efkit/core/contracts";
import type { Effect as EffectType } from "effect";
import { createApplication } from "@efkit/app";
import { ChangeTrackerService } from "@efkit/change-tracker";
import { UseChangeTracker } from "@efkit/change-tracker";
import { Module } from "@efkit/core";
import { Effect } from "effect";

export type Scenario = (
  tracker: ChangeTrackerService,
  module: ModuleContext<UseChangeTrackerOptions>,
) => EffectType.Effect<void, unknown>;

/** Boots a module with the change `options`, hands its tracker and module to `scenario` once ready, and shuts down. */
export function withTracker(options: UseChangeTrackerOptions, scenario: Scenario): Promise<void> {
  @Module()
  @UseChangeTracker(options)
  class Root {
    onApplicationExecute(module: ModuleContext<UseChangeTrackerOptions>) {
      return scenario(module.get(ChangeTrackerService), module);
    }
  }
  return Effect.runPromise(createApplication(Root));
}
