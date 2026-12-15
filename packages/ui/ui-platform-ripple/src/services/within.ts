import type { UiComponent, UiEnvironment } from "@efkit/ui-platform";
import { RippleUiEnvironment } from "./ripple-environment.js";

type Props = Record<string, unknown>;

/** Wraps a component so it and everything below it read `environment`. */
export function within(component: UiComponent, environment: UiEnvironment) {
  return (props: Props) => {
    RippleUiEnvironment.set(environment);
    return component(props as never);
  };
}
