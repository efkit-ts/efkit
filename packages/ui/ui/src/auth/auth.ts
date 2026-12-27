import type { WritableStore } from "../store/types.js";
import type { AuthError } from "./auth-error.js";
import type { AuthStateHost } from "./auth-runtime-types.js";
import type { Auth, AuthChannelEvents, AuthOptions, AuthState } from "./types.js";
import { createChannelRuntime } from "../channel/channel-runtime.js";
import { localChannelTransport } from "../channel/local-transport.js";
import { createAuthActions } from "./auth-actions.js";
import { createAuthSession } from "./auth-session.js";

/** Creates one browser OIDC auth runtime over its state store and local event channel. */
export function createAuthRuntime(
  store: WritableStore<AuthState>,
  options: AuthOptions = {},
): {
  readonly auth: Auth;
  readonly channel: ReturnType<typeof createChannelRuntime<AuthChannelEvents>>["client"];
  readonly dispose: () => Promise<void>;
} {
  const channel = createChannelRuntime<AuthChannelEvents>("efkit:ui/auth", {
    transport: localChannelTransport,
  });
  let disposed = false;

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
    channel.client.emit("state", next);
    if (next.error !== null && next.error !== current.error) {
      channel.client.emit("error", next.error);
    }
  }

  function recordError(error: AuthError): void {
    const current = store.get();
    writeState({ ...current, error });
  }

  const host: AuthStateHost = {
    store,
    writeState,
    recordError,
    isDisposed: () => disposed,
  };
  const session = createAuthSession(options, host);
  const auth = createAuthActions(host, session);

  const dispose = async (): Promise<void> => {
    if (disposed) {
      return;
    }
    disposed = true;
    channel.dispose();
    await session.dispose();
  };

  return { auth, channel: channel.client, dispose };
}
