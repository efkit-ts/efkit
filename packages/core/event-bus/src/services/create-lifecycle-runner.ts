import type { LifecycleRunner } from "@efkit/core/contracts";
import { createModuleRuntime } from "@efkit/core";

/** A lifecycle runner for a standalone bus, without an application or module graph. */
export function createLifecycleRunner(): LifecycleRunner {
  return createModuleRuntime().lifecycle;
}
