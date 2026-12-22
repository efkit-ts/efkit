import type { Environment } from "@efkit/ui-platform";
import { createContext } from "react";

/**
 * The environment of the page or layout being rendered. Each level of the tree provides its own
 * around its component, so a hook reads the environment of the module its component belongs to.
 */
export const LevelEnvironment = createContext<Environment | undefined>(undefined);
