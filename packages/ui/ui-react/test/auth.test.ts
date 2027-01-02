import type { Environment } from "@efkit/ui-platform-react/environment";
import type { Auth, AuthEffect, AuthServiceToken, AuthState } from "@efkit/ui-react/oidc-client";
import { createClientEnvironment, LevelEnvironment } from "@efkit/ui-platform-react/hydration";
import { AuthService, AuthStore, createOidcClient } from "@efkit/ui-react/oidc-client";
import { createStore, type WritableStore } from "@efkit/ui/store";
import { Effect, Layer } from "effect";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthProbe } from "./fixtures/auth.tsx";

function effect<A>(run: () => Promise<A>): AuthEffect<A> {
  const result = Object.assign(Effect.promise(run), { promise: run }) as unknown as AuthEffect<A>;
  return result;
}

function fakeAuth() {
  const store = createStore<AuthState>({
    status: "loading",
    user: null,
    error: null,
    returnTo: undefined,
  });
  const calls = {
    start: vi.fn(() => {
      store.set({ status: "anonymous", user: null, error: null, returnTo: undefined });
    }),
    discover: vi.fn(),
    handleCallback: vi.fn(),
    signIn: vi.fn(),
    signOut: vi.fn(),
    renew: vi.fn(),
    accessToken: vi.fn(),
  };
  const auth: Auth = {
    start: () => effect(async () => calls.start()),
    discover: () => effect(async () => calls.discover()),
    handleCallback: (url) => effect(async () => calls.handleCallback(url) ?? null),
    signIn: (options) => effect(async () => calls.signIn(options)),
    signOut: (options) => effect(async () => calls.signOut(options)),
    renew: () => effect(async () => calls.renew()),
    accessToken: (options) => effect(async () => calls.accessToken(options) ?? null),
  };
  return { auth, store, calls };
}

let root: Root | undefined;
let environment: (Environment & { dispose(): Promise<void> }) | undefined;
afterEach(async () => {
  root?.unmount();
  root = undefined;
  await environment?.dispose();
  environment = undefined;
  document.body.innerHTML = "";
});

async function page(auth: Auth, store: WritableStore<AuthState>, token?: AuthServiceToken) {
  environment = await createClientEnvironment(
    token
      ? Layer.merge(Layer.succeed(token.store, store), Layer.succeed(token, auth))
      : Layer.merge(Layer.succeed(AuthStore, store), Layer.succeed(AuthService, auth)),
  );
  return environment;
}

function render(env: Environment, token?: AuthServiceToken): HTMLElement {
  const target = document.body.appendChild(document.createElement("div"));
  root = createRoot(target);
  root.render(createElement(LevelEnvironment, { value: env }, createElement(AuthProbe, { token })));
  return target;
}

const text = (target: HTMLElement, selector: string) =>
  target.querySelector(selector)?.textContent ?? null;
const click = (target: HTMLElement, selector: string) =>
  target.querySelector<HTMLButtonElement>(selector)!.click();

describe("React useAuth", () => {
  it("follows the auth store and starts the context on mount", async () => {
    const { auth, store, calls } = fakeAuth();
    const target = render(await page(auth, store));
    await vi.waitFor(() => {
      expect(calls.start).toHaveBeenCalledTimes(1);
      expect(text(target, ".auth-status")).toBe("anonymous");
    });

    store.set({
      status: "authenticated",
      user: { sub: "alice", profile: { sub: "alice" }, scopes: [] },
      error: null,
      returnTo: "/after",
    });
    await vi.waitFor(() => {
      expect(text(target, ".auth-status")).toBe("authenticated");
      expect(text(target, ".auth-user")).toBe("alice");
      expect(text(target, ".auth-return")).toBe("/after");
    });
  });

  it("follows the configured token's state and delegates actions to its service", async () => {
    const token = createOidcClient();
    const { auth, store, calls } = fakeAuth();
    const target = render(await page(auth, store, token), token);
    await vi.waitFor(() => expect(text(target, ".auth-status")).toBe("anonymous"));

    click(target, ".auth-refetch");
    click(target, ".auth-signin");
    click(target, ".auth-signout");
    click(target, ".auth-renew");
    click(target, ".auth-callback");
    click(target, ".auth-token");

    await vi.waitFor(() => {
      expect(calls.start).toHaveBeenCalledTimes(2);
      expect(calls.signIn).toHaveBeenCalledWith({ returnTo: "/x" });
      expect(calls.signOut).toHaveBeenCalledWith({ local: true });
      expect(calls.renew).toHaveBeenCalledTimes(1);
      expect(calls.handleCallback).toHaveBeenCalledWith("/cb");
      expect(calls.accessToken).toHaveBeenCalledWith({ renewIfExpired: false });
    });
  });
});
