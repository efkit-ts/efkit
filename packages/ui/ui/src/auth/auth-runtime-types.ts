import type { WritableStore } from "../store/types.js";
import type { AuthError } from "./auth-error.js";
import type { AuthState } from "./types.js";

/** State-store operations shared by the auth runtime modules. */
export interface AuthStateHost {
  readonly store: WritableStore<AuthState>;
  writeState(next: AuthState): void;
  recordError(error: AuthError): void;
  isDisposed(): boolean;
}
