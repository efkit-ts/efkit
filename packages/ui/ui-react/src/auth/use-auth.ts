import type {
  AuthCallbackResult,
  AuthContext,
  AuthEffect,
  AuthState,
  SignInOptions,
  SignOutOptions,
} from "@efkit/ui/auth";
import { useEffect } from "react";
import { useStore } from "../services/use-store.js";

/** What `useAuth` returns: the followed state and the context's actions. */
export interface UseAuthResult {
  readonly state: AuthState;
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

/** Follows one auth context and starts it in the browser when the component mounts. */
export function useAuth(auth: AuthContext): UseAuthResult {
  const state = useStore(auth);
  useEffect(() => {
    void auth
      .start()
      .promise()
      .catch(() => undefined);
  }, [auth]);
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
