import type { User } from "oidc-client-ts";
import type { AuthStateHost } from "./auth-runtime-types.js";
import type { AuthCallbackResult } from "./types.js";
import type { AuthOptions } from "./types.js";
import { authError } from "./auth-error-factory.js";
import { asAuthError } from "./auth-failure.js";
import { createAuthManager, type AuthManager } from "./auth-manager.js";
import { resolveAuthOptions } from "./auth-options.js";
import { authUrl } from "./auth-url.js";
import { projectAuthUser } from "./auth-user.js";

export interface AuthSession {
  startInternal(): Promise<void>;
  ensureInitialized(): Promise<AuthManager>;
  ensureReady(): Promise<AuthManager>;
  processCallback(active: AuthManager, url?: string): Promise<AuthCallbackResult | null>;
  markStarted(): void;
  renewUser(active: AuthManager): Promise<User>;
  dispose(): Promise<void>;
}

/** Manager lifecycle, startup state and single-flight token renewal for one auth runtime. */
export function createAuthSession(options: AuthOptions, host: AuthStateHost): AuthSession {
  let manager: AuthManager | undefined;
  let initPromise: Promise<AuthManager> | undefined;
  let startPromise: Promise<void> | undefined;
  let renewPromise: Promise<User> | undefined;
  let callbackTask: { readonly promise: Promise<AuthCallbackResult | null> } | undefined;

  const handlers = {
    onUserLoaded(user: User) {
      const current = host.store.get();
      host.writeState({
        ...current,
        status: "authenticated",
        user: projectAuthUser(user),
        error: null,
      });
    },
    onUserUnloaded() {
      host.writeState({ status: "anonymous", user: null, error: null, returnTo: undefined });
    },
    onSilentRenewError(error: Error) {
      const current = host.store.get();
      host.writeState({ ...current, error: authError("renew", undefined, error) });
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
          if (host.isDisposed()) {
            throw authError("disposed", "Auth context is disposed");
          }
          const projected = projectAuthUser(user);
          const returnTo = authUrl.returnToFromState(user.state);
          host.writeState({
            status: "authenticated",
            user: projected,
            error: null,
            ...(returnTo !== undefined && { returnTo }),
          });
          authUrl.cleanCurrent();
          return returnTo !== undefined ? { user: projected, returnTo } : { user: projected };
        }
        await active.userManager.signoutCallback(href);
        if (host.isDisposed()) {
          throw authError("disposed", "Auth context is disposed");
        }
        host.writeState({ status: "anonymous", user: null, error: null, returnTo: undefined });
        authUrl.cleanCurrent();
        return null;
      } catch (error) {
        const failure = asAuthError("callback", error);
        if (!host.isDisposed()) {
          host.writeState({ status: "anonymous", user: null, error: failure, returnTo: undefined });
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
    if (host.isDisposed()) {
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
      if (host.isDisposed()) {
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
      if (host.isDisposed()) {
        return;
      }
      if (user) {
        const current = host.store.get();
        host.writeState({
          status: "authenticated",
          user: projectAuthUser(user),
          error: null,
          ...(current.returnTo !== undefined && { returnTo: current.returnTo }),
        });
      } else {
        host.writeState({ status: "anonymous", user: null, error: null, returnTo: undefined });
      }
    })();
    return startPromise;
  }

  async function ensureInitialized(): Promise<AuthManager> {
    if (host.isDisposed()) {
      throw authError("disposed", "Auth context is disposed");
    }
    if (typeof window === "undefined") {
      throw authError("unavailable", "Auth is only available in the browser");
    }
    const active = await getManager();
    if (host.isDisposed()) {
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
    if (host.isDisposed()) {
      throw authError("disposed", "Auth context is disposed");
    }
    return active;
  }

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
        if (!host.isDisposed()) {
          const current = host.store.get();
          host.writeState({
            ...current,
            status: "authenticated",
            user: projectAuthUser(user),
            error: null,
          });
        }
        return user;
      } catch (error) {
        const failure = asAuthError("renew", error);
        if (!host.isDisposed()) {
          const current = host.store.get();
          host.writeState({ ...current, error: failure });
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

  return {
    startInternal,
    ensureInitialized,
    ensureReady,
    processCallback,
    markStarted() {
      if (startPromise === undefined) {
        startPromise = Promise.resolve();
      }
    },
    renewUser,
    async dispose() {
      const pending = initPromise;
      if (pending !== undefined) {
        try {
          const active = await pending;
          active.dispose();
        } catch {
          // Initialization failed, so there is no manager to dispose.
        }
      }
    },
  };
}
