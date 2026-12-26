import { Context } from "effect";
import type { WritableStore } from "../store/types.js";
import type { AuthState } from "./types.js";

/** The page's auth state store, provided in the page Layer for hooks to follow. */
export class AuthStore extends Context.Service<AuthStore, WritableStore<AuthState>>()(
  "efkit/ui/AuthStore",
) {}
