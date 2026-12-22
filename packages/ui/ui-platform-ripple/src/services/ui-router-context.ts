import type { Route, Router } from "@efkit/ui-platform/router";
import { Context } from "ripple";

/** The router of the page being rendered. The root sets it; `useRouter` reads it. */
export const RouterContext = new Context<Router<Route>>();
