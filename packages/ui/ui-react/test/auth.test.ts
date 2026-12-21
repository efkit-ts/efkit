import type { AuthContext, AuthEffect, AuthState } from "@efkit/ui-react/auth";
import { createStore } from "@efkit/ui/store";
import { Effect } from "effect";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthProbe } from "./fixtures/auth.tsx";

const settle = () => new Promise((resolve) => setTimeout(resolve, 40));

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
  const auth: AuthContext = {
    get: () => store.get(),
    subscribe: (reader) => store.subscribe(reader),
    start: () => effect(async () => calls.start()),
    discover: () => effect(async () => calls.discover()),
    handleCallback: (url) => effect(async () => calls.handleCallback(url) ?? null),
    signIn: (options) => effect(async () => calls.signIn(options)),
    signOut: (options) => effect(async () => calls.signOut(options)),
    renew: () => effect(async () => calls.renew()),
    accessToken: (options) => effect(async () => calls.accessToken(options) ?? null),
    dispose: async () => undefined,
  };
  return { auth, store, calls };
}

let root: Root | undefined;
afterEach(() => {
  root?.unmount();
  root = undefined;
  document.body.innerHTML = "";
});

function render(auth: AuthContext): HTMLElement {
  const target = document.body.appendChild(document.createElement("div"));
  root = createRoot(target);
  root.render(createElement(AuthProbe, { auth }));
  return target;
}

const text = (target: HTMLElement, selector: string) =>
  target.querySelector(selector)?.textContent ?? null;
const click = (target: HTMLElement, selector: string) =>
  target.querySelector<HTMLButtonElement>(selector)!.click();

describe("React useAuth", () => {
  it("follows the auth store and starts the context on mount", async () => {
    const { auth, store, calls } = fakeAuth();
    const target = render(auth);
    await settle();
    expect(calls.start).toHaveBeenCalledTimes(1);
    expect(text(target, ".auth-status")).toBe("anonymous");

    store.set({
      status: "authenticated",
      user: { sub: "alice", profile: { sub: "alice" }, scopes: [] },
      error: null,
      returnTo: "/after",
    });
    await settle();
    expect(text(target, ".auth-status")).toBe("authenticated");
    expect(text(target, ".auth-user")).toBe("alice");
    expect(text(target, ".auth-return")).toBe("/after");
  });

  it("returns actions that delegate to the auth context", async () => {
    const { auth, calls } = fakeAuth();
    const target = render(auth);
    await settle();

    click(target, ".auth-refetch");
    click(target, ".auth-signin");
    click(target, ".auth-signout");
    click(target, ".auth-renew");
    click(target, ".auth-callback");
    click(target, ".auth-token");
    await settle();

    expect(calls.start).toHaveBeenCalledTimes(2);
    expect(calls.signIn).toHaveBeenCalledWith({ returnTo: "/x" });
    expect(calls.signOut).toHaveBeenCalledWith({ local: true });
    expect(calls.renew).toHaveBeenCalledTimes(1);
    expect(calls.handleCallback).toHaveBeenCalledWith("/cb");
    expect(calls.accessToken).toHaveBeenCalledWith({ renewIfExpired: false });
  });
});
