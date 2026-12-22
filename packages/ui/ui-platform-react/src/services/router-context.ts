import type { Route, Router } from "@efkit/ui-platform/router";
import { createContext } from "react";
import type { Cells } from "./cells.js";

/** What a component's router reads: the router of the page, and the cells it keeps its state in. */
export interface RouterHost {
  readonly router: Router<Route>;
  readonly cells: Cells;
}

/** The router of the page being rendered. The root provides it; `useRouter` reads it. */
export const RouterContext = createContext<RouterHost | undefined>(undefined);
