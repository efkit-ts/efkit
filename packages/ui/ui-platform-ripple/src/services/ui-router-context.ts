import { Context } from "ripple";
import type { Router } from "./ui-router.js";

/** The router of the page being rendered. The root sets it; `useRouter` reads it. */
export const RouterContext = new Context<Router>();
