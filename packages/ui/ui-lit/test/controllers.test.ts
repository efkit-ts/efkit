import type { Auth, AuthState } from "@efkit/ui/oidc-client";
import type { SseStatus } from "@efkit/ui/sse";
import type { WsEvent, WsService, WsState } from "@efkit/ui/ws";
import { AuthService, AuthStore } from "@efkit/ui/oidc-client";
import { createStore } from "@efkit/ui/store";
import { Effect, SubscriptionRef } from "effect";
import { Schema } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createForm } from "../src/form.js";
import { FieldController, FormContextController, FormController } from "../src/form.js";
import { AuthController } from "../src/oidc-client.js";
import { SubscriptionRefController } from "../src/services.js";
import { SseController, SseEventController } from "../src/sse.js";
import { StoreController } from "../src/store.js";
import { WsController, WsSubscriptionController } from "../src/ws.js";
import { TestHost } from "./host.js";

const SignupSchema = Schema.Struct({
  email: Schema.String,
  name: Schema.String,
});
const SignupForm = createForm(SignupSchema, { mode: "onChange" });

afterEach(() => {
  vi.restoreAllMocks();
});

describe("StoreController", () => {
  it("subscribes while connected and cleans up on disconnect", () => {
    const store = createStore(0);
    const host = new TestHost();
    const controller = new StoreController(host as never, store);
    expect(controller.value).toBe(0);
    host.connect();
    store.set(1);
    expect(host.updates).toBe(1);
    expect(controller.value).toBe(1);
    host.disconnect();
    store.set(2);
    expect(host.updates).toBe(1);
  });
});

describe("SubscriptionRefController", () => {
  it("follows changes through the environment and stops on disconnect", async () => {
    const ref = Effect.runSync(SubscriptionRef.make(0));
    const host = TestHost.hostWith(TestHost.fakeEnvironment(() => undefined));
    const controller = new SubscriptionRefController(host as never, ref);
    expect(controller.value).toBe(0);
    host.connect();
    await TestHost.settle();
    host.updates = 0;
    Effect.runSync(SubscriptionRef.set(ref, 1));
    await TestHost.settle();
    expect(host.updates).toBeGreaterThan(0);
    expect(controller.value).toBe(1);
    host.disconnect();
    host.updates = 0;
    Effect.runSync(SubscriptionRef.set(ref, 2));
    await TestHost.settle();
    expect(host.updates).toBe(0);
  });
});

describe("FormController", () => {
  it("creates one form, follows its state and resolves fields and scopes", () => {
    const host = TestHost.hostWith(TestHost.fakeEnvironment(() => undefined));
    const formController = new FormController(host as never, SignupForm, {
      initialValues: { email: "", name: "" },
    });
    const form = formController.form;
    const field = new FieldController(host as never, SignupForm, "/email");
    const context = new FormContextController(host as never, SignupForm);
    const dynamic = new FormContextController(host as never, SignupForm, () => ({
      fields: ["/email"],
    }));
    host.connect();
    expect(formController.form).toBe(form);
    expect(field.value.value).toBe("");
    expect(context.value.values()).toMatchObject({ email: "", name: "" });
    expect(dynamic.value.values()).toMatchObject({ email: "" });
    host.updates = 0;
    form.setValue("/email", "ada@example.com");
    expect(host.updates).toBeGreaterThan(0);
    expect(field.value.value).toBe("ada@example.com");
    expect(context.value.values()).toMatchObject({ email: "ada@example.com" });
    host.disconnect();
    host.updates = 0;
    form.setValue("/email", "grace@example.com");
    expect(host.updates).toBe(0);
    host.connect();
    host.updates = 0;
    form.setValue("/email", "linus@example.com");
    expect(host.updates).toBeGreaterThan(0);
    expect(field.value.value).toBe("linus@example.com");
  });
});

describe("AuthController", () => {
  it("resolves auth from the environment, follows state, starts on connect and delegates actions", async () => {
    const store = createStore<AuthState>({
      status: "loading",
      user: null,
      error: null,
      returnTo: undefined,
    });
    const start = vi.fn(() => ({ promise: () => Promise.resolve() }));
    const signIn = vi.fn(() => ({ promise: () => Promise.resolve() }));
    const service = { start, signIn } as unknown as Auth;
    const environment = TestHost.fakeEnvironment((token) => {
      if (token === AuthService) {
        return service as never;
      }
      if (token === AuthStore) {
        return store as never;
      }
      return undefined;
    });
    const host = TestHost.hostWith(environment);
    const controller = new AuthController(host as never);
    host.connect();
    expect(start).toHaveBeenCalledOnce();
    expect(controller.state.status).toBe("loading");
    host.updates = 0;
    const next: AuthState = {
      status: "anonymous",
      user: null,
      error: null,
      returnTo: undefined,
    };
    store.set(next);
    expect(host.updates).toBe(1);
    expect(controller.state).toBe(next);
    controller.signIn();
    expect(signIn).toHaveBeenCalledOnce();
    host.disconnect();
    host.updates = 0;
    store.set({ ...next, status: "loading" });
    expect(host.updates).toBe(0);
  });
});

describe("WsController and WsSubscriptionController", () => {
  it("follows connection state, delegates connect/close and manages subscriptions", async () => {
    const storeToken = { name: "ws-store" };
    const token = { store: storeToken } as unknown as WsService;
    const state = createStore<WsState>({
      status: "idle",
      socketId: null,
      retryAttempt: 0,
      nextRetryAt: null,
      lastClose: null,
      error: null,
    });
    const off = vi.fn();
    const on = vi.fn((_pattern: string, _listener: (event: unknown) => void) => off);
    const connect = vi.fn();
    const close = vi.fn(() => Promise.resolve());
    const client = { connect, close, on };
    const environment = TestHost.fakeEnvironment((candidate) => {
      if (candidate === token) {
        return client as never;
      }
      if (candidate === storeToken) {
        return state as never;
      }
      return undefined;
    });
    const host = TestHost.hostWith(environment);
    const controller = new WsController(host as never, token);
    const handler = vi.fn();
    const subscription = new WsSubscriptionController(
      host as never,
      token,
      "product_update:{prodId}",
      handler,
    );
    host.connect();
    expect(connect).toHaveBeenCalled();
    expect(on).toHaveBeenCalledWith("product_update:{prodId}", expect.any(Function));
    expect(controller.state.status).toBe("idle");
    host.updates = 0;
    state.set({ ...state.get(), status: "connected" });
    expect(host.updates).toBe(1);
    expect(controller.state.status).toBe("connected");
    controller.connect();
    expect(connect).toHaveBeenCalledTimes(3);
    await controller.close();
    expect(close).toHaveBeenCalledOnce();
    const listener = on.mock.calls[0]![1] as (event: WsEvent) => void;
    listener({ name: "product_update" } as WsEvent);
    await TestHost.settle();
    expect(handler).toHaveBeenCalledOnce();
    host.disconnect();
    expect(off).toHaveBeenCalledOnce();
    expect(subscription).toBeDefined();
  });
});

describe("SseController and SseEventController", () => {
  it("follows status, delegates connect/close and manages event subscriptions", async () => {
    const storeToken = { name: "sse-store" };
    const token = { store: storeToken } as never;
    const status = createStore<SseStatus>("idle");
    const off = vi.fn();
    const on = vi.fn((_name: string, _listener: (event: unknown) => void) => off);
    const connect = vi.fn();
    const close = vi.fn();
    const client = { connect, close, on };
    const environment = TestHost.fakeEnvironment((candidate) => {
      if (candidate === token) {
        return client as never;
      }
      if (candidate === storeToken) {
        return status as never;
      }
      return undefined;
    });
    const host = TestHost.hostWith(environment);
    const controller = new SseController(host as never, token);
    const handler = vi.fn();
    const subscription = new SseEventController(host as never, token, "greeting", handler);
    host.connect();
    expect(connect).not.toHaveBeenCalled();
    expect(on).toHaveBeenCalledWith("greeting", expect.any(Function));
    expect(controller.status).toBe("idle");
    host.updates = 0;
    status.set("connected");
    expect(host.updates).toBe(1);
    expect(controller.status).toBe("connected");
    controller.connect();
    controller.close();
    expect(connect).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
    const listener = on.mock.calls[0]![1] as (event: MessageEvent<string>) => void;
    listener({ data: "hi" } as MessageEvent<string>);
    await TestHost.settle();
    expect(handler).toHaveBeenCalledOnce();
    host.disconnect();
    expect(off).toHaveBeenCalledOnce();
    expect(subscription).toBeDefined();
  });
});
