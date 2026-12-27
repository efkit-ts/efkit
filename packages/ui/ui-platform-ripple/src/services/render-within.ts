import type { Environment, UiComponent } from "@efkit/ui-platform";
import { RippleUiEnvironment } from "./ripple-environment.js";

/** Runs a component immediately with `environment` as the page environment, without a wrapper closure. */
export function renderWithin(
  component: UiComponent,
  environment: Environment,
  props: Record<string, unknown>,
): unknown {
  RippleUiEnvironment.set(environment);
  return component(props as never);
}
