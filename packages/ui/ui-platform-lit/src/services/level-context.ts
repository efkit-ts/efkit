import { createContext } from "@lit/context";
import type { ElementLevel } from "../types/hooks.js";

/** The Lit context a rendered level provides to its component and descendants. */
export const levelContext = createContext<ElementLevel | undefined>(Symbol("efkit-lit-level"));
