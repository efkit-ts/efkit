import { Context } from "ripple";
import type { UiRouter } from "./ui-router.js";

/** The router of the page being rendered. The root sets it; `useRouter` reads it. */
export const UiRouterContext = new Context<UiRouter>();
