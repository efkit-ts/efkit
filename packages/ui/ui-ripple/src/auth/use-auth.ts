import type {
  AuthCallbackResult,
  AuthContext,
  AuthEffect,
  AuthState,
  SignInOptions,
  SignOutOptions,
} from "@efkit/ui/auth";
import type { Tracked } from "ripple";
import { effect } from "ripple";
import { useStore } from "../services/use-store.js";

/** What `useAuth` returns: the tracked state and the context's actions. */
export interface UseAuthResult {
  readonly state: Tracked<AuthState>;
  refetch(this: void): AuthEffect<void>;
  signIn(this: void, options?: SignInOptions): AuthEffect<void>;
  signOut(this: void, options?: SignOutOptions): AuthEffect<void>;
  renew(this: void): AuthEffect<void>;
  handleCallback(this: void, url?: string): AuthEffect<AuthCallbackResult | null>;
  accessToken(
    this: void,
    options?: { readonly renewIfExpired?: boolean | undefined },
  ): AuthEffect<string | null>;
}

/** Follows one auth context in a tracked value and starts it in a browser effect on mount. */
export function useAuth(auth: AuthContext): UseAuthResult {
  const state = useStore(auth);
  effect(() => {
    void auth
      .start()
      .promise()
      .catch(() => undefined);
  });
  return {
    state,
    refetch: () => auth.start(),
    signIn: (options) => auth.signIn(options),
    signOut: (options) => auth.signOut(options),
    renew: () => auth.renew(),
    handleCallback: (url) => auth.handleCallback(url),
    accessToken: (options) => auth.accessToken(options),
  };
}
