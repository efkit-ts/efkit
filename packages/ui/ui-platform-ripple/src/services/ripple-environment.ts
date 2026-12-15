import type { UiEnvironment } from "@efkit/ui-platform";
import { Context } from "ripple";

/** The environment of the page or layout being rendered. The adapter's root sets it; hooks read it. */
export const RippleUiEnvironment = new Context<UiEnvironment>();
