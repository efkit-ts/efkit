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
import { hookRuntime } from "@efkit/ui-platform-lit/hooks";
import { AuthError, AuthService, AuthStore } from "@efkit/ui/oidc-client";
import { createStore } from "@efkit/ui/store";
import { Effect } from "effect";
import { ConnectController } from "../services/connect-controller.js";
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

/** What `useAuth` returns: the followed state and the auth service's actions. */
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

/** Follows the page's auth store and starts the auth service when the component mounts. */
export function useAuth(token?: AuthServiceToken): UseAuthResult {
  const service = useService<unknown, Auth>(token ?? AuthService);
  const store = useService<unknown, Store<AuthState>>(token?.store ?? AuthStore);
  const state = useStore(store ?? idleStore);
  const connect = hookRuntime.controller(() => new ConnectController<Auth | undefined>());
  connect.configure(service, (active) => {
    if (active) {
      void active
        .start()
        .promise()
        .catch(() => undefined);
    }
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
