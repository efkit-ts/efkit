import { Context } from "effect";
import type { AuthState } from "../types/auth.js";
import type { WritableStore } from "../types/store.js";

/** The page's auth state store, provided in the page Layer for hooks to follow. */
export class AuthStore extends Context.Service<AuthStore, WritableStore<AuthState>>()(
  "efkit/ui/AuthStore",
) {}
