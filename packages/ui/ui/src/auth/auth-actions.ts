import type { SigninPopupArgs, SigninRedirectArgs, SignoutRedirectArgs } from "oidc-client-ts";
import { Effect } from "effect";
import type { AuthErrorCode } from "./auth-error.js";
import type { AuthStateHost } from "./auth-runtime-types.js";
import type { AuthSession } from "./auth-session.js";
import type {
  Auth,
  AuthCallbackResult,
  AuthEffect,
  SignInOptions,
  SignOutOptions,
} from "./types.js";
import { authEffect } from "./auth-effect.js";
import { authError } from "./auth-error-factory.js";
import { asAuthError } from "./auth-failure.js";
import { authParams } from "./auth-params.js";
import { signInArgs } from "./auth-sign-in-args.js";
import { authUrl } from "./auth-url.js";
import { projectAuthUser } from "./auth-user.js";

/** Public auth actions over the runtime's state host, session and callback processor. */
export function createAuthActions(host: AuthStateHost, session: AuthSession): Auth {
  function runEffect<A>(code: AuthErrorCode, work: () => Promise<A>): AuthEffect<A> {
    return authEffect(
      Effect.tryPromise({
        try: work,
        catch: (error) => {
          const failure = asAuthError(code, error);
          if (failure.code !== "disposed" && failure.code !== "unavailable") {
            host.recordError(failure);
          }
          return failure;
        },
      }),
    );
  }

  function runAction<A>(
    code: AuthErrorCode,
    work: (active: Awaited<ReturnType<AuthSession["ensureReady"]>>) => Promise<A>,
  ): AuthEffect<A> {
    return runEffect(code, async () => work(await session.ensureReady()));
  }

  const start = (): AuthEffect<void> => runEffect("callback", () => session.startInternal());

  const discover = (): AuthEffect<void> =>
    runAction("discovery", async (active) => {
      await active.discover();
    });

  const handleCallback = (url?: string): AuthEffect<AuthCallbackResult | null> =>
    runEffect("callback", async () => {
      const active = await session.ensureInitialized();
      const href = url ?? window.location.href;
      const hadResponse = authUrl.responseKind(href) !== undefined;
      try {
        return await session.processCallback(active, href);
      } finally {
        if (hadResponse) {
          session.markStarted();
        }
      }
    });

  const signIn = (callOptions?: SignInOptions): AuthEffect<void> =>
    runAction("signin", async (active) => {
      const previous = host.store.get();
      try {
        const method = callOptions?.method ?? active.options.signInMethod;
        if (method !== "redirect" && method !== "popup") {
          throw authError("config", 'signIn method must be "redirect" or "popup"');
        }
        authParams.validate(callOptions?.extraQueryParams, "extraQueryParams");
        const explicitReturnTo = callOptions?.returnTo;
        if (explicitReturnTo !== undefined && !authUrl.isSafeReturnTo(explicitReturnTo)) {
          throw authError("signin", "returnTo must be a local path");
        }
        const returnTo = explicitReturnTo ?? authUrl.currentReturnTo();
        const args = signInArgs(active.options, callOptions, returnTo);
        if (method === "redirect") {
          host.writeState({
            status: "redirecting",
            user: previous.user,
            error: null,
            returnTo: undefined,
          });
          await active.userManager.signinRedirect(args as unknown as SigninRedirectArgs);
          if (host.isDisposed()) {
            return;
          }
          host.writeState({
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
        if (host.isDisposed()) {
          return;
        }
        const projected = projectAuthUser(user);
        const returnToResult = authUrl.returnToFromState(user.state);
        host.writeState({
          status: "authenticated",
          user: projected,
          error: null,
          ...(returnToResult !== undefined && { returnTo: returnToResult }),
        });
      } catch (error) {
        const failure = asAuthError("signin", error);
        if (!host.isDisposed()) {
          host.writeState({ ...previous, error: failure });
        }
        throw failure;
      }
    });

  const signOut = (callOptions?: SignOutOptions): AuthEffect<void> =>
    runAction("signout", async (active) => {
      const previous = host.store.get();
      try {
        if (callOptions?.local === true) {
          await active.userManager.removeUser();
          if (!host.isDisposed()) {
            host.writeState({ status: "anonymous", user: null, error: null, returnTo: undefined });
          }
          return;
        }
        const metadata = await active.getMetadata();
        if (
          typeof metadata.end_session_endpoint === "string" &&
          metadata.end_session_endpoint.length > 0
        ) {
          const extraQueryParams = authParams.merge(
            active.options.extraQueryParams,
            callOptions?.extraQueryParams,
          );
          const args: SignoutRedirectArgs =
            extraQueryParams !== undefined ? { extraQueryParams } : {};
          await active.userManager.signoutRedirect(args);
          if (!host.isDisposed()) {
            host.writeState({ status: "anonymous", user: null, error: null, returnTo: undefined });
          }
        } else {
          await active.userManager.removeUser();
          if (!host.isDisposed()) {
            host.writeState({ status: "anonymous", user: null, error: null, returnTo: undefined });
          }
        }
      } catch (error) {
        const failure = asAuthError("signout", error);
        if (!host.isDisposed()) {
          host.writeState({ ...previous, error: failure });
        }
        throw failure;
      }
    });

  const renew = (): AuthEffect<void> =>
    runAction("renew", async (active) => {
      await session.renewUser(active);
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
      const renewed = await session.renewUser(active);
      return renewed.access_token;
    });

  return { start, discover, handleCallback, signIn, signOut, renew, accessToken };
}
