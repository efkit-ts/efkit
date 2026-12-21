import type {
  SigninPopupArgs,
  SigninRedirectArgs,
  SignoutRedirectArgs,
  User,
} from "oidc-client-ts";
import { Effect } from "effect";
import type {
  AuthCallbackResult,
  AuthContext,
  AuthEffect,
  AuthOptions,
  AuthState,
  SignInOptions,
  SignOutOptions,
} from "../types/auth.js";
import { AuthError, type AuthErrorCode } from "../errors/auth-error.js";
import { authUrl } from "../lib/auth-url.js";
import { authEffect } from "./auth-effect.js";
import { authError } from "./auth-error.js";
import { createAuthManager, type AuthManager } from "./auth-manager.js";
import { resolveAuthOptions, type ResolvedAuthOptions } from "./auth-options.js";
import { projectAuthUser } from "./auth-user.js";
import { createStore } from "./store.js";

const RESERVED_QUERY_PARAMS = new Set([
  "state",
  "nonce",
  "clientId",
  "client_id",
  "redirectUri",
  "redirect_uri",
  "responseType",
  "response_type",
  "scope",
  "code",
  "code_challenge",
  "code_challenge_method",
  "code_verifier",
  "clientSecret",
  "client_secret",
]);

function asAuthError(code: AuthErrorCode, error: unknown): AuthError {
  return error instanceof AuthError ? error : authError(code, undefined, error);
}

function validateCallQueryParams(
  params: Readonly<Record<string, string | number | boolean>> | undefined,
): void {
  if (params === undefined) {
    return;
  }
  for (const key of Object.keys(params)) {
    if (RESERVED_QUERY_PARAMS.has(key)) {
      throw authError("config", `extraQueryParams must not contain reserved parameter ${key}`);
    }
  }
}

function mergeQueryParams(
  base: Readonly<Record<string, string | number | boolean>> | undefined,
  call: Readonly<Record<string, string | number | boolean>> | undefined,
): Record<string, string | number | boolean> | undefined {
  if (base === undefined && call === undefined) {
    return undefined;
  }
  return { ...base, ...call };
}

function mergeTokenParams(
  base: Readonly<Record<string, unknown>> | undefined,
  call: Readonly<Record<string, unknown>> | undefined,
): Record<string, unknown> | undefined {
  if (base === undefined && call === undefined) {
    return undefined;
  }
  return { ...base, ...call };
}

function signInArgs(
  options: ResolvedAuthOptions,
  call: SignInOptions | undefined,
  returnTo: string | undefined,
): Record<string, unknown> {
  const extraQueryParams = mergeQueryParams(options.extraQueryParams, call?.extraQueryParams);
  const extraTokenParams = mergeTokenParams(options.extraTokenParams, call?.extraTokenParams);
  const args: Record<string, unknown> = {};
  if (returnTo !== undefined) {
    args.state = { returnTo };
  }
  const prompt = call?.prompt ?? options.prompt;
  const display = call?.display ?? options.display;
  const loginHint = call?.loginHint ?? options.loginHint;
  const uiLocales = call?.uiLocales ?? options.uiLocales;
  const acrValues = call?.acrValues ?? options.acrValues;
  const resource = call?.resource ?? options.resource;
  const maxAge = call?.maxAge ?? options.maxAge;
  if (prompt !== undefined) {
    args.prompt = prompt;
  }
  if (display !== undefined) {
    args.display = display;
  }
  if (loginHint !== undefined) {
    args.login_hint = loginHint;
  }
  if (uiLocales !== undefined) {
    args.ui_locales = uiLocales;
  }
  if (acrValues !== undefined) {
    args.acr_values = acrValues;
  }
  if (resource !== undefined) {
    args.resource = Array.isArray(resource) ? [...resource] : resource;
  }
  if (maxAge !== undefined) {
    args.max_age = maxAge;
  }
  if (extraQueryParams !== undefined) {
    args.extraQueryParams = extraQueryParams;
  }
  if (extraTokenParams !== undefined) {
    args.extraTokenParams = extraTokenParams;
  }
  return args;
}

/** Creates one browser OIDC auth context: a read-only auth store and its actions. */
export function createAuth(options: AuthOptions = {}): AuthContext {
  const store = createStore<AuthState>({
    status: "loading",
    user: null,
    error: null,
    returnTo: undefined,
  });
  let disposed = false;
  let manager: AuthManager | undefined;
  let initPromise: Promise<AuthManager> | undefined;
  let startPromise: Promise<void> | undefined;
  let callbackTask: { readonly promise: Promise<AuthCallbackResult | null> } | undefined;
  let renewPromise: Promise<User> | undefined;

  function writeState(next: AuthState): void {
    if (disposed) {
      return;
    }
    const current = store.get();
    if (
      current.status === next.status &&
      current.user === next.user &&
      current.error === next.error &&
      current.returnTo === next.returnTo
    ) {
      return;
    }
    store.set(next);
  }

  function recordError(error: AuthError): void {
    const current = store.get();
    writeState({ ...current, error });
  }

  const handlers = {
    onUserLoaded(user: User) {
      const current = store.get();
      writeState({
        ...current,
        status: "authenticated",
        user: projectAuthUser(user),
        error: null,
      });
    },
    onUserUnloaded() {
      writeState({ status: "anonymous", user: null, error: null, returnTo: undefined });
    },
    onSilentRenewError(error: Error) {
      const current = store.get();
      writeState({ ...current, error: authError("renew", undefined, error) });
    },
  };

  function getManager(): Promise<AuthManager> {
    if (manager !== undefined) {
      return Promise.resolve(manager);
    }
    if (initPromise === undefined) {
      initPromise = (async () => {
        const resolved = resolveAuthOptions(options);
        const created = createAuthManager(resolved, handlers);
        manager = created;
        return created;
      })().catch((error: unknown) => {
        throw asAuthError("config", error);
      });
    }
    return initPromise;
  }

  function processCallback(active: AuthManager, url?: string): Promise<AuthCallbackResult | null> {
    const href = url ?? window.location.href;
    const kind = authUrl.responseKind(href);
    if (kind === undefined) {
      return Promise.resolve(null);
    }
    if (callbackTask !== undefined) {
      return callbackTask.promise;
    }
    const promise = (async () => {
      try {
        if (kind === "signin") {
          const user = await active.userManager.signinCallback(href);
          if (!user) {
            throw authError("callback", "Sign-in callback returned no user");
          }
          if (disposed) {
            throw authError("disposed", "Auth context is disposed");
          }
          const projected = projectAuthUser(user);
          const returnTo = authUrl.returnToFromState(user.state);
          writeState({
            status: "authenticated",
            user: projected,
            error: null,
            ...(returnTo !== undefined && { returnTo }),
          });
          authUrl.cleanCurrent();
          return returnTo !== undefined ? { user: projected, returnTo } : { user: projected };
        }
        await active.userManager.signoutCallback(href);
        if (disposed) {
          throw authError("disposed", "Auth context is disposed");
        }
        writeState({ status: "anonymous", user: null, error: null, returnTo: undefined });
        authUrl.cleanCurrent();
        return null;
      } catch (error) {
        const failure = asAuthError("callback", error);
        if (!disposed) {
          writeState({ status: "anonymous", user: null, error: failure, returnTo: undefined });
        }
        authUrl.cleanCurrent();
        throw failure;
      }
    })();
    callbackTask = { promise };
    const clear = () => {
      if (callbackTask?.promise === promise) {
        callbackTask = undefined;
      }
    };
    void promise.then(clear, clear);
    return promise;
  }

  function startInternal(): Promise<void> {
    if (disposed) {
      return Promise.reject(authError("disposed", "Auth context is disposed"));
    }
    if (typeof window === "undefined") {
      return Promise.resolve();
    }
    if (startPromise !== undefined) {
      return startPromise;
    }
    startPromise = (async () => {
      const active = await getManager();
      if (disposed) {
        return;
      }
      if (callbackTask !== undefined) {
        await callbackTask.promise;
        return;
      }
      const href = window.location.href;
      if (authUrl.responseKind(href) !== undefined) {
        await processCallback(active, href);
        return;
      }
      const user = await active.userManager.getUser();
      if (disposed) {
        return;
      }
      if (user) {
        const current = store.get();
        writeState({
          status: "authenticated",
          user: projectAuthUser(user),
          error: null,
          ...(current.returnTo !== undefined && { returnTo: current.returnTo }),
        });
      } else {
        writeState({ status: "anonymous", user: null, error: null, returnTo: undefined });
      }
    })();
    return startPromise;
  }

  async function ensureInitialized(): Promise<AuthManager> {
    if (disposed) {
      throw authError("disposed", "Auth context is disposed");
    }
    if (typeof window === "undefined") {
      throw authError("unavailable", "Auth is only available in the browser");
    }
    const active = await getManager();
    if (disposed) {
      throw authError("disposed", "Auth context is disposed");
    }
    return active;
  }

  async function ensureReady(): Promise<AuthManager> {
    const active = await ensureInitialized();
    try {
      await startInternal();
    } catch {
      // start recorded its failure; actions can still retry, for example after a failed callback.
    }
    if (disposed) {
      throw authError("disposed", "Auth context is disposed");
    }
    return active;
  }

  function runAction<A>(
    code: AuthErrorCode,
    work: (active: AuthManager) => Promise<A>,
  ): AuthEffect<A> {
    return authEffect(
      Effect.tryPromise({
        try: async () => {
          const active = await ensureReady();
          return await work(active);
        },
        catch: (error) => {
          const failure = asAuthError(code, error);
          if (failure.code !== "disposed" && failure.code !== "unavailable") {
            recordError(failure);
          }
          return failure;
        },
      }),
    );
  }

  const start = (): AuthEffect<void> =>
    authEffect(
      Effect.tryPromise({
        try: () => startInternal(),
        catch: (error) => {
          const failure = asAuthError("callback", error);
          if (failure.code !== "disposed" && failure.code !== "unavailable") {
            recordError(failure);
          }
          return failure;
        },
      }),
    );

  const discover = (): AuthEffect<void> =>
    runAction("discovery", async (active) => {
      await active.discover();
    });

  const handleCallback = (url?: string): AuthEffect<AuthCallbackResult | null> =>
    authEffect(
      Effect.tryPromise({
        try: async () => {
          const active = await ensureInitialized();
          const href = url ?? window.location.href;
          const hadResponse = authUrl.responseKind(href) !== undefined;
          try {
            const result = await processCallback(active, href);
            if (hadResponse && startPromise === undefined) {
              startPromise = Promise.resolve();
            }
            return result;
          } catch (error) {
            if (hadResponse && startPromise === undefined) {
              startPromise = Promise.resolve();
            }
            throw error;
          }
        },
        catch: (error) => {
          const failure = asAuthError("callback", error);
          if (failure.code !== "disposed" && failure.code !== "unavailable") {
            recordError(failure);
          }
          return failure;
        },
      }),
    );

  const signIn = (callOptions?: SignInOptions): AuthEffect<void> =>
    runAction("signin", async (active) => {
      const previous = store.get();
      try {
        const method = callOptions?.method ?? active.options.signInMethod;
        if (method !== "redirect" && method !== "popup") {
          throw authError("config", 'signIn method must be "redirect" or "popup"');
        }
        validateCallQueryParams(callOptions?.extraQueryParams);
        const explicitReturnTo = callOptions?.returnTo;
        if (explicitReturnTo !== undefined && !authUrl.isSafeReturnTo(explicitReturnTo)) {
          throw authError("signin", "returnTo must be a local path");
        }
        const returnTo = explicitReturnTo ?? authUrl.currentReturnTo();
        const args = signInArgs(active.options, callOptions, returnTo);
        if (method === "redirect") {
          writeState({
            status: "redirecting",
            user: previous.user,
            error: null,
            returnTo: undefined,
          });
          await active.userManager.signinRedirect(args as unknown as SigninRedirectArgs);
          if (disposed) {
            return;
          }
          writeState({
            status: "redirecting",
            user: previous.user,
            error: null,
            returnTo: undefined,
          });
          return;
        }
        const user = await active.userManager.signinPopup(args as unknown as SigninPopupArgs);
        if (!user) {
          throw authError("signin", "Popup sign-in returned no user");
        }
        if (disposed) {
          return;
        }
        const projected = projectAuthUser(user);
        const returnToResult = authUrl.returnToFromState(user.state);
        writeState({
          status: "authenticated",
          user: projected,
          error: null,
          ...(returnToResult !== undefined && { returnTo: returnToResult }),
        });
      } catch (error) {
        const failure = asAuthError("signin", error);
        if (!disposed) {
          writeState({ ...previous, error: failure });
        }
        throw failure;
      }
    });

  const signOut = (callOptions?: SignOutOptions): AuthEffect<void> =>
    runAction("signout", async (active) => {
      const previous = store.get();
      try {
        if (callOptions?.local === true) {
          await active.userManager.removeUser();
          if (!disposed) {
            writeState({ status: "anonymous", user: null, error: null, returnTo: undefined });
          }
          return;
        }
        const metadata = await active.getMetadata();
        if (
          typeof metadata.end_session_endpoint === "string" &&
          metadata.end_session_endpoint.length > 0
        ) {
          const extraQueryParams = mergeQueryParams(
            active.options.extraQueryParams,
            callOptions?.extraQueryParams,
          );
          const args: SignoutRedirectArgs =
            extraQueryParams !== undefined ? { extraQueryParams } : {};
          await active.userManager.signoutRedirect(args);
          if (!disposed) {
            writeState({ status: "anonymous", user: null, error: null, returnTo: undefined });
          }
        } else {
          await active.userManager.removeUser();
          if (!disposed) {
            writeState({ status: "anonymous", user: null, error: null, returnTo: undefined });
          }
        }
      } catch (error) {
        const failure = asAuthError("signout", error);
        if (!disposed) {
          writeState({ ...previous, error: failure });
        }
        throw failure;
      }
    });

  async function renewUser(active: AuthManager): Promise<User> {
    if (renewPromise !== undefined) {
      return renewPromise;
    }
    const pending = (async () => {
      try {
        const user = await active.userManager.signinSilent();
        if (!user) {
          throw authError("renew", "Silent renewal returned no user");
        }
        if (!disposed) {
          const current = store.get();
          writeState({
            ...current,
            status: "authenticated",
            user: projectAuthUser(user),
            error: null,
          });
        }
        return user;
      } catch (error) {
        const failure = asAuthError("renew", error);
        if (!disposed) {
          const current = store.get();
          writeState({ ...current, error: failure });
        }
        throw failure;
      }
    })();
    renewPromise = pending;
    const clear = () => {
      if (renewPromise === pending) {
        renewPromise = undefined;
      }
    };
    void pending.then(clear, clear);
    return pending;
  }

  const renew = (): AuthEffect<void> =>
    runAction("renew", async (active) => {
      await renewUser(active);
    });

  const accessToken = (tokenOptions?: {
    readonly renewIfExpired?: boolean | undefined;
  }): AuthEffect<string | null> =>
    runAction("renew", async (active) => {
      const user = await active.userManager.getUser();
      if (!user) {
        return null;
      }
      if (tokenOptions?.renewIfExpired === false) {
        return user.access_token;
      }
      if (typeof user.expires_at !== "number") {
        return user.access_token;
      }
      const now = Date.now() / 1000;
      if (user.expires_at > now + 30) {
        return user.access_token;
      }
      const renewed = await renewUser(active);
      return renewed.access_token;
    });

  const dispose = async (): Promise<void> => {
    if (disposed) {
      return;
    }
    disposed = true;
    const pending = initPromise;
    if (pending !== undefined) {
      try {
        const active = await pending;
        active.dispose();
      } catch {
        // Initialization failed, so there is no manager to dispose.
      }
    }
  };

  return {
    get: () => store.get(),
    subscribe: (reader) => store.subscribe(reader),
    start,
    discover,
    handleCallback,
    signIn,
    signOut,
    renew,
    accessToken,
    dispose,
  };
}
