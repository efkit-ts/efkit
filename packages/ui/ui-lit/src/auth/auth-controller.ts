import type { LevelHost } from "@efkit/ui-platform-lit/controllers";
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
import { EfkitController } from "@efkit/ui-platform-lit/controllers";
import { AuthError, AuthService, AuthStore } from "@efkit/ui/oidc-client";
import { createStore } from "@efkit/ui/store";
import { Effect } from "effect";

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

/** What an auth controller exposes: the followed state and the auth service's actions. */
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

/** Follows the page's auth store and starts the auth service while the host is connected. */
export class AuthController extends EfkitController implements UseAuthResult {
  readonly #token: AuthServiceToken | undefined;
  #service: Auth | undefined;
  #store: Store<AuthState> | undefined;
  #unsubscribe: (() => void) | undefined;
  #connected = false;
  #started: Auth | undefined;

  constructor(host: LevelHost, token?: AuthServiceToken) {
    super(host);
    this.#token = token;
  }

  get state(): AuthState {
    this.#sync();
    return this.#store?.get() ?? idleStore.get();
  }

  refetch(): AuthEffect<void> {
    this.#sync();
    return this.#service ? this.#service.start() : unavailable();
  }

  signIn(options?: SignInOptions): AuthEffect<void> {
    this.#sync();
    return this.#service ? this.#service.signIn(options) : unavailable();
  }

  signOut(options?: SignOutOptions): AuthEffect<void> {
    this.#sync();
    return this.#service ? this.#service.signOut(options) : unavailable();
  }

  renew(): AuthEffect<void> {
    this.#sync();
    return this.#service ? this.#service.renew() : unavailable();
  }

  handleCallback(url?: string): AuthEffect<AuthCallbackResult | null> {
    this.#sync();
    return this.#service ? this.#service.handleCallback(url) : unavailable();
  }

  accessToken(options?: {
    readonly renewIfExpired?: boolean | undefined;
  }): AuthEffect<string | null> {
    this.#sync();
    return this.#service ? this.#service.accessToken(options) : unavailable();
  }

  hostConnected(): void {
    this.#connected = true;
    this.#sync();
  }

  hostDisconnected(): void {
    this.#connected = false;
    this.#unsubscribe?.();
    this.#unsubscribe = undefined;
    this.#started = undefined;
  }

  hostUpdate(): void {
    this.#sync();
  }

  #sync(): void {
    const service = this.resolve<unknown, Auth>(this.#token ?? AuthService);
    const store =
      this.resolve<unknown, Store<AuthState>>(this.#token?.store ?? AuthStore) ?? idleStore;
    if (store !== this.#store) {
      this.#unsubscribe?.();
      this.#unsubscribe = undefined;
      this.#store = store;
    }
    if (this.#connected && store && !this.#unsubscribe) {
      this.#unsubscribe = store.subscribe(() => {
        this.host.requestUpdate();
      });
    }
    this.#service = service;
    if (this.#connected && service && service !== this.#started) {
      this.#started = service;
      void service
        .start()
        .promise()
        .catch(() => undefined);
    }
  }
}
