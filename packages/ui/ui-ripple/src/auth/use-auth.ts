import type {
  Auth,
  AuthCallbackResult,
  AuthEffect,
  AuthServiceToken,
  AuthState,
  SignInOptions,
  SignOutOptions,
} from "@efkit/ui/oidc-client";
import type { Store } from "@efkit/ui/store";
import type { Tracked } from "ripple";
import { AuthError, AuthService, AuthStore } from "@efkit/ui/oidc-client";
import { createStore } from "@efkit/ui/store";
import { Effect } from "effect";
import { effect } from "ripple";
import { useService } from "../services/use-service.js";
import { useStore } from "../services/use-store.js";

const idleStore = createStore<AuthState>({
  status: "loading",
  user: null,
  error: null,
  returnTo: undefined,
});

function unavailable<A>(): AuthEffect<A> {
  const effect = Effect.fail(
    new AuthError({ code: "unavailable", message: "Auth is not available" }),
  );
  return Object.assign(effect, { promise: () => Effect.runPromise(effect) }) as AuthEffect<A>;
}

/** What `useAuth` returns: the tracked state and the auth service's actions. */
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

/** Follows the page's auth store in a tracked value and starts the auth service on mount. */
export function useAuth(token?: AuthServiceToken): UseAuthResult {
  const service = useService<unknown, Auth>(token ?? AuthService);
  const store = useService<unknown, Store<AuthState>>(token?.store ?? AuthStore);
  const state = useStore(store ?? idleStore);
  effect(() => {
    void service
      ?.start()
      .promise()
      .catch(() => undefined);
  });
  return {
    state,
    refetch: () => (service ? service.start() : unavailable()),
    signIn: (options) => (service ? service.signIn(options) : unavailable()),
    signOut: (options) => (service ? service.signOut(options) : unavailable()),
    renew: () => (service ? service.renew() : unavailable()),
    handleCallback: (url) => (service ? service.handleCallback(url) : unavailable()),
    accessToken: (options) => (service ? service.accessToken(options) : unavailable()),
  };
}
