import { Context, Effect, Exit, Layer, Scope } from "effect";
// @vitest-environment jsdom
import { ErrorResponse, User, UserManager } from "oidc-client-ts";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Auth, AuthOptions, AuthState } from "../src/auth.js";
import { AuthService, AuthStore } from "../src/auth.js";
import { AuthError } from "../src/errors/auth-error.js";
import { storageStore, type StorageLike } from "../src/index.js";

const origin = () => window.location.origin;

interface TestAuth extends Auth {
  get(): AuthState;
  subscribe(reader: (value: AuthState) => void): () => void;
  dispose(): Promise<void>;
}

function createAuth(options: AuthOptions = {}): TestAuth {
  const scope = Effect.runSync(Scope.make());
  const context = Effect.runSync(Scope.provide(Layer.build(AuthService.layer(options)), scope));
  const service = Context.get(context, AuthService);
  const store = Context.get(context as unknown as Context.Context<AuthStore>, AuthStore);
  let disposed = false;
  return {
    ...service,
    get: () => store.get(),
    subscribe: (reader) => store.subscribe(reader),
    dispose: async () => {
      if (disposed) {
        return;
      }
      disposed = true;
      await Effect.runPromise(Scope.close(scope, Exit.void)).then(
        () => undefined,
        () => undefined,
      );
    },
  };
}

function metadata(issuer = origin()) {
  return {
    issuer,
    authorization_endpoint: `${issuer}/authorize`,
    token_endpoint: `${issuer}/token`,
    jwks_uri: `${issuer}/jwks`,
    end_session_endpoint: `${issuer}/logout`,
  };
}

function jsonResponse(value: unknown, ok = true): Response {
  return {
    ok,
    status: ok ? 200 : 400,
    statusText: ok ? "OK" : "Bad Request",
    headers: {
      get: (name: string) => (name.toLowerCase() === "content-type" ? "application/json" : null),
    },
    json: async () => value,
  } as unknown as Response;
}

function user(overrides: Partial<ConstructorParameters<typeof User>[0]> = {}): User {
  return new User({
    access_token: "access-token",
    token_type: "Bearer",
    profile: {
      sub: "alice",
      name: "Alice",
      iss: "https://idp.example.com",
      aud: "orders-web",
      exp: Math.floor(Date.now() / 1000) + 3600,
      iat: Math.floor(Date.now() / 1000),
    },
    scope: "openid profile email",
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    userState: { returnTo: "/account?tab=1#top" },
    ...overrides,
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, "", "/");
});

describe("createAuth options and defaults", () => {
  it("uses browser defaults for a zero-config context and exposes no tokens in state", async () => {
    let settings: UserManager["settings"] | undefined;
    let args: unknown;
    vi.spyOn(UserManager.prototype, "signinRedirect").mockImplementation(async function (
      this: UserManager,
      received,
    ) {
      settings = this.settings;
      args = received;
    });
    const auth = createAuth();
    expect(auth.get()).toEqual({
      status: "loading",
      user: null,
      error: null,
      returnTo: undefined,
    });
    window.history.replaceState(null, "", "/account?tab=1#top");
    await auth.signIn().promise();

    expect(settings?.authority).toBe(origin());
    expect(settings?.client_id).toBe(origin());
    expect(settings?.redirect_uri).toBe(`${origin()}/account`);
    expect(settings?.post_logout_redirect_uri).toBe(origin());
    expect(settings?.scope).toBe("openid profile email");
    expect(settings?.response_type).toBe("code");
    expect(settings?.loadUserInfo).toBe(false);
    expect(settings?.automaticSilentRenew).toBe(false);
    expect(settings?.monitorSession).toBe(false);
    expect(settings?.metadataUrl).toBe(`${origin()}/.well-known/openid-configuration`);
    expect(args).toMatchObject({
      state: { returnTo: "/account?tab=1#top" },
    });
    expect(auth.get()).toEqual({
      status: "redirecting",
      user: null,
      error: null,
      returnTo: undefined,
    });
    expect(JSON.stringify(auth.get())).not.toContain("access-token");
  });

  it("uses supplied metadata without fetching discovery and projects users", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(UserManager.prototype, "getUser").mockResolvedValue(user());
    const auth = createAuth({
      authority: "https://idp.example.com/",
      clientId: "orders-web",
      metadata: {
        issuer: "https://idp.example.com",
        authorizationEndpoint: "https://idp.example.com/authorize",
        tokenEndpoint: "https://idp.example.com/token",
        jwksUri: "https://idp.example.com/jwks",
      },
    });
    await auth.discover().promise();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(auth.get().status).toBe("authenticated");
    expect(auth.get().user).toMatchObject({
      sub: "alice",
      profile: {
        sub: "alice",
        name: "Alice",
        iss: "https://idp.example.com",
        aud: "orders-web",
        exp: Math.floor(Date.now() / 1000) + 3600,
        iat: Math.floor(Date.now() / 1000),
      },
      scopes: ["openid", "profile", "email"],
    });
    expect(JSON.stringify(auth.get())).not.toContain("access-token");
    expect(JSON.stringify(auth.get())).not.toContain("refresh-token");
  });

  it("rejects invalid configuration with AuthError code config when started", async () => {
    const cases = [
      { responseType: "id_token" },
      { disablePkce: true },
      { clientSecret: "secret" },
      { metadataUrl: "http://[" },
      {
        metadata: {
          issuer: "https://idp.example.com",
          authorizationEndpoint: "https://idp.example.com/authorize",
          tokenEndpoint: "https://idp.example.com/token",
        },
      },
      {
        authority: "https://idp.example.com",
        metadata: {
          issuer: "https://other.example.com",
          authorizationEndpoint: "https://idp.example.com/authorize",
          tokenEndpoint: "https://idp.example.com/token",
          jwksUri: "https://idp.example.com/jwks",
        },
      },
    ];
    for (const options of cases) {
      const auth = createAuth(options);
      await expect(auth.start().promise()).rejects.toMatchObject({
        _tag: "AuthError",
        code: "config",
      });
      expect(auth.get().error?.code).toBe("config");
    }
  });
});

describe("discovery", () => {
  it("is lazy, cached per manager, and uses metadataUrl", async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL) =>
      jsonResponse(metadata("https://idp.example.com")),
    );
    vi.stubGlobal("fetch", fetchMock);
    const auth = createAuth({
      authority: "https://idp.example.com",
      clientId: "orders-web",
      metadataUrl: "https://app.example.com/oidc/discovery",
    });
    await auth.start().promise();
    expect(fetchMock).not.toHaveBeenCalled();
    await auth.discover().promise();
    await auth.discover().promise();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://app.example.com/oidc/discovery");
  });

  it("rejects an issuer mismatch and missing endpoints as discovery errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse(metadata("https://other.example.com"))),
    );
    const mismatch = createAuth({
      authority: "https://idp.example.com",
      clientId: "orders-web",
    });
    await expect(mismatch.discover().promise()).rejects.toMatchObject({
      _tag: "AuthError",
      code: "discovery",
    });
    expect(mismatch.get().error?.code).toBe("discovery");

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({
          issuer: "https://idp.example.com",
          authorization_endpoint: "https://idp.example.com/authorize",
          token_endpoint: "https://idp.example.com/token",
        }),
      ),
    );
    const missing = createAuth({
      authority: "https://idp.example.com",
      clientId: "orders-web",
    });
    await expect(missing.discover().promise()).rejects.toMatchObject({ code: "discovery" });
  });

  it("validates lazy discovery during sign-in and maps it to discovery", async () => {
    const fetchMock = vi.fn(async () => jsonResponse(metadata("https://other.example.com")));
    vi.stubGlobal("fetch", fetchMock);
    const auth = createAuth({
      authority: "https://idp.example.com",
      clientId: "orders-web",
    });
    await auth.start().promise();
    expect(fetchMock).not.toHaveBeenCalled();
    await expect(auth.signIn().promise()).rejects.toMatchObject({ code: "discovery" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(auth.get().error?.code).toBe("discovery");
  });

  it("merges metadataSeed and skips jwks requirements when signingKeys are supplied", async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL) =>
      jsonResponse({
        issuer: "https://idp.example.com",
        authorization_endpoint: "https://idp.example.com/authorize",
        token_endpoint: "https://idp.example.com/token",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const seeded = createAuth({
      authority: "https://idp.example.com",
      clientId: "orders-web",
      metadataSeed: {
        jwksUri: "https://idp.example.com/jwks",
        endSessionEndpoint: "https://idp.example.com/logout",
      },
    });
    const signout = vi.spyOn(UserManager.prototype, "signoutRedirect").mockResolvedValue(undefined);
    await seeded.discover().promise();
    await seeded.signOut().promise();
    expect(signout).toHaveBeenCalledTimes(1);

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Promise.reject(new Error("no fetch"))),
    );
    const supplied = createAuth({
      authority: "https://idp.example.com",
      clientId: "orders-web",
      signingKeys: [{ kty: "RSA", kid: "one" }],
      metadata: {
        issuer: "https://idp.example.com",
        authorizationEndpoint: "https://idp.example.com/authorize",
        tokenEndpoint: "https://idp.example.com/token",
      },
    });
    await expect(supplied.discover().promise()).resolves.toBeUndefined();
  });

  it("maps network failures to discovery errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Promise.reject(new Error("network down"))),
    );
    const auth = createAuth({
      authority: "https://idp.example.com",
      clientId: "orders-web",
    });
    await expect(auth.discover().promise()).rejects.toMatchObject({ code: "discovery" });
    expect(auth.get().error?.code).toBe("discovery");
  });
});

describe("storageStore", () => {
  it("adapts Web Storage with a prefix and strips the prefix from keys", async () => {
    const values = new Map<string, string>();
    const storage = {
      get length() {
        return values.size;
      },
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        values.set(key, value);
      },
      removeItem: (key: string) => {
        values.delete(key);
      },
      key: (index: number) => [...values.keys()][index] ?? null,
    };
    const store = storageStore(storage, { prefix: "efkit.auth." });
    await store.set("one", "1");
    await store.set("two", "2");
    expect(values.get("efkit.auth.one")).toBe("1");
    expect(await store.get("one")).toBe("1");
    expect((await store.getAllKeys()).sort()).toEqual(["one", "two"]);
    expect(await store.remove("one")).toBe("1");
    expect(await store.get("one")).toBeNull();
    expect(values.has("efkit.auth.one")).toBe(false);
  });

  it("falls back to memory when storage is unavailable or throws", async () => {
    const failing: StorageLike = {
      get length(): number {
        throw new Error("denied");
      },
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
      removeItem: () => {
        throw new Error("denied");
      },
      key: () => {
        throw new Error("denied");
      },
    };
    const store = storageStore(failing, { prefix: "efkit.auth." });
    await store.set("key", "value");
    expect(await store.get("key")).toBe("value");
    expect(await store.getAllKeys()).toEqual(["key"]);
    expect(await store.remove("key")).toBe("value");
    expect(await store.get("key")).toBeNull();
  });

  it("uses localStorage and sessionStorage with the efkit.auth. prefix by default", async () => {
    let settings: UserManager["settings"] | undefined;
    vi.spyOn(UserManager.prototype, "signinRedirect").mockImplementation(async function (
      this: UserManager,
    ) {
      settings = this.settings;
    });
    const auth = createAuth();
    await auth.signIn().promise();
    await settings!.stateStore.set("state", "s");
    await settings!.userStore.set("user", "u");
    expect(localStorage.getItem("efkit.auth.state")).toBe("s");
    expect(sessionStorage.getItem("efkit.auth.user")).toBe("u");
  });
});

describe("callbacks and URL handling", () => {
  it("processes a callback once, cleans only OIDC params, and keeps unrelated query and hash", async () => {
    const callback = vi
      .spyOn(UserManager.prototype, "signinCallback")
      .mockResolvedValue(user({ userState: { returnTo: "/dashboard?tab=2" } }));
    window.history.replaceState(null, "", "/callback?code=abc&state=st&keep=1#section");
    const auth = createAuth({
      authority: "https://idp.example.com",
      clientId: "orders-web",
      metadata: {
        issuer: "https://idp.example.com",
        authorizationEndpoint: "https://idp.example.com/authorize",
        tokenEndpoint: "https://idp.example.com/token",
        jwksUri: "https://idp.example.com/jwks",
      },
    });
    await auth.start().promise();
    expect(callback).toHaveBeenCalledTimes(1);
    expect(auth.get()).toMatchObject({
      status: "authenticated",
      user: { sub: "alice" },
      error: null,
      returnTo: "/dashboard?tab=2",
    });
    expect(window.location.search).toBe("?keep=1");
    expect(window.location.hash).toBe("#section");
    expect(await auth.handleCallback().promise()).toBeNull();
    await auth.start().promise();
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it("shares one callback task between start and handleCallback and preserves its state", async () => {
    let resolveCallback!: (value: User) => void;
    const callback = vi.spyOn(UserManager.prototype, "signinCallback").mockImplementation(
      () =>
        new Promise<User>((resolve) => {
          resolveCallback = resolve;
        }),
    );
    window.history.replaceState(null, "", "/callback?code=abc&state=st");
    const auth = createAuth({
      authority: "https://idp.example.com",
      clientId: "orders-web",
      metadata: {
        issuer: "https://idp.example.com",
        authorizationEndpoint: "https://idp.example.com/authorize",
        tokenEndpoint: "https://idp.example.com/token",
        jwksUri: "https://idp.example.com/jwks",
      },
    });
    const started = auth.start().promise();
    const handled = auth.handleCallback().promise();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(callback).toHaveBeenCalledTimes(1);
    resolveCallback(user({ userState: { returnTo: "/after" } }));
    await started;
    expect(await handled).toMatchObject({ returnTo: "/after" });
    await auth.start().promise();
    expect(auth.get()).toMatchObject({ status: "authenticated", returnTo: "/after" });
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it("keeps the state from a direct handleCallback when start runs later", async () => {
    vi.spyOn(UserManager.prototype, "signinCallback").mockResolvedValue(
      user({ userState: { returnTo: "/after" } }),
    );
    vi.spyOn(UserManager.prototype, "getUser").mockResolvedValue(null);
    window.history.replaceState(null, "", "/callback?code=abc&state=st");
    const auth = createAuth({
      authority: "https://idp.example.com",
      clientId: "orders-web",
      metadata: {
        issuer: "https://idp.example.com",
        authorizationEndpoint: "https://idp.example.com/authorize",
        tokenEndpoint: "https://idp.example.com/token",
        jwksUri: "https://idp.example.com/jwks",
      },
    });
    const result = await auth.handleCallback().promise();
    expect(result?.returnTo).toBe("/after");
    await auth.start().promise();
    expect(auth.get()).toMatchObject({
      status: "authenticated",
      user: { sub: "alice" },
      returnTo: "/after",
      error: null,
    });
  });

  it("handles an explicit callback URL directly without a prior start", async () => {
    vi.spyOn(UserManager.prototype, "signinCallback").mockResolvedValue(
      user({ userState: { returnTo: "/after" } }),
    );
    const url = `${origin()}/callback?code=abc&state=st&keep=1`;
    window.history.replaceState(null, "", "/callback?code=abc&state=st&keep=1");
    const auth = createAuth({
      authority: "https://idp.example.com",
      clientId: "orders-web",
      metadata: {
        issuer: "https://idp.example.com",
        authorizationEndpoint: "https://idp.example.com/authorize",
        tokenEndpoint: "https://idp.example.com/token",
        jwksUri: "https://idp.example.com/jwks",
      },
    });
    const result = await auth.handleCallback(url).promise();
    expect(result).toMatchObject({ user: { sub: "alice" }, returnTo: "/after" });
    expect(window.location.search).toBe("?keep=1");
    expect(await auth.handleCallback().promise()).toBeNull();
  });

  it("records provider callback errors, cleans the URL and remains usable", async () => {
    vi.spyOn(UserManager.prototype, "signinCallback").mockRejectedValue(
      new ErrorResponse({
        error: "access_denied",
        error_description: "User denied access",
      }),
    );
    window.history.replaceState(null, "", "/callback?state=st&error=access_denied&keep=1");
    const auth = createAuth({
      authority: "https://idp.example.com",
      clientId: "orders-web",
      metadata: {
        issuer: "https://idp.example.com",
        authorizationEndpoint: "https://idp.example.com/authorize",
        tokenEndpoint: "https://idp.example.com/token",
        jwksUri: "https://idp.example.com/jwks",
      },
    });
    await expect(auth.start().promise()).rejects.toBeInstanceOf(AuthError);
    const state = auth.get();
    expect(state.status).toBe("anonymous");
    expect(state.error?.code).toBe("callback");
    expect(state.error?.details).toMatchObject({
      error: "access_denied",
      errorDescription: "User denied access",
      error_description: "User denied access",
    });
    expect(window.location.search).toBe("?keep=1");

    vi.spyOn(UserManager.prototype, "signinRedirect").mockResolvedValue(undefined);
    await auth.signIn().promise();
    expect(auth.get()).toMatchObject({
      status: "redirecting",
      error: null,
      returnTo: undefined,
    });
  });

  it("handles sign-out callbacks and clears the user", async () => {
    vi.spyOn(UserManager.prototype, "signoutCallback").mockResolvedValue(undefined);
    window.history.replaceState(null, "", "/callback?state=logout&keep=1");
    const auth = createAuth({
      authority: "https://idp.example.com",
      clientId: "orders-web",
      metadata: {
        issuer: "https://idp.example.com",
        authorizationEndpoint: "https://idp.example.com/authorize",
        tokenEndpoint: "https://idp.example.com/token",
        jwksUri: "https://idp.example.com/jwks",
      },
    });
    expect(await auth.handleCallback().promise()).toBeNull();
    expect(auth.get()).toMatchObject({ status: "anonymous", user: null, error: null });
    expect(window.location.search).toBe("?keep=1");
  });

  it("validates returnTo paths and ignores unsafe callback state", async () => {
    const auth = createAuth({
      authority: "https://idp.example.com",
      clientId: "orders-web",
      metadata: {
        issuer: "https://idp.example.com",
        authorizationEndpoint: "https://idp.example.com/authorize",
        tokenEndpoint: "https://idp.example.com/token",
        jwksUri: "https://idp.example.com/jwks",
      },
    });
    await auth.start().promise();
    await expect(auth.signIn({ returnTo: "https://evil.example" }).promise()).rejects.toMatchObject(
      { code: "signin" },
    );
    expect(auth.get().error?.code).toBe("signin");

    vi.spyOn(UserManager.prototype, "signinCallback").mockResolvedValue(
      user({ userState: { returnTo: "https://evil.example" } }),
    );
    window.history.replaceState(null, "", "/callback?code=abc&state=st");
    const result = await auth.handleCallback().promise();
    expect(result?.returnTo).toBeUndefined();
    expect(auth.get().returnTo).toBeUndefined();
  });
});

describe("manager events", () => {
  it("projects userLoaded, userUnloaded and silentRenewError without storing tokens", async () => {
    let manager: UserManager | undefined;
    const captureManager = (value: UserManager) => {
      manager = value;
    };
    vi.spyOn(UserManager.prototype, "getUser").mockImplementation(async function (
      this: UserManager,
    ) {
      captureManager(this);
      return null;
    });
    const auth = createAuth({
      authority: "https://idp.example.com",
      clientId: "orders-web",
      metadata: {
        issuer: "https://idp.example.com",
        authorizationEndpoint: "https://idp.example.com/authorize",
        tokenEndpoint: "https://idp.example.com/token",
        jwksUri: "https://idp.example.com/jwks",
      },
    });
    await auth.start().promise();
    expect(manager).toBeDefined();
    const loaded = user();
    await manager!.events.load(loaded, true);
    expect(auth.get()).toMatchObject({
      status: "authenticated",
      user: { sub: "alice" },
      error: null,
    });
    await manager!.events._raiseSilentRenewError(new Error("renew failed"));
    expect(auth.get().status).toBe("authenticated");
    expect(auth.get().user?.sub).toBe("alice");
    expect(auth.get().error?.code).toBe("renew");

    await manager!.events.load(loaded, true);
    expect(auth.get().error).toBeNull();
    await manager!.events.unload();
    expect(auth.get()).toMatchObject({ status: "anonymous", user: null, error: null });
  });
});

describe("sign-in, sign-out and token freshness", () => {
  it("merges extra params and maps standard options to snake_case args", async () => {
    let args: Record<string, unknown> | undefined;
    vi.spyOn(UserManager.prototype, "signinRedirect").mockImplementation(async function (
      this: UserManager,
      received,
    ) {
      args = received as Record<string, unknown>;
    });
    const auth = createAuth({
      authority: "https://idp.example.com",
      clientId: "orders-web",
      metadata: {
        issuer: "https://idp.example.com",
        authorizationEndpoint: "https://idp.example.com/authorize",
        tokenEndpoint: "https://idp.example.com/token",
        jwksUri: "https://idp.example.com/jwks",
      },
      extraQueryParams: { audience: "api", tenant: "base" },
      extraTokenParams: { resource: "base" },
    });
    await auth
      .signIn({
        prompt: "login",
        loginHint: "ada@example.com",
        uiLocales: "en",
        acrValues: "loa2",
        resource: ["https://api.example.com"],
        maxAge: 60,
        display: "popup",
        extraQueryParams: { tenant: "call" },
        extraTokenParams: { audience: "call" },
      })
      .promise();
    expect(args).toMatchObject({
      prompt: "login",
      login_hint: "ada@example.com",
      ui_locales: "en",
      acr_values: "loa2",
      resource: ["https://api.example.com"],
      max_age: 60,
      display: "popup",
      extraQueryParams: { audience: "api", tenant: "call" },
      extraTokenParams: { resource: "base", audience: "call" },
    });
  });

  it("restores the previous status on redirect and popup failures", async () => {
    vi.spyOn(UserManager.prototype, "signinRedirect").mockRejectedValue(new Error("nope"));
    const auth = createAuth({
      authority: "https://idp.example.com",
      clientId: "orders-web",
      metadata: {
        issuer: "https://idp.example.com",
        authorizationEndpoint: "https://idp.example.com/authorize",
        tokenEndpoint: "https://idp.example.com/token",
        jwksUri: "https://idp.example.com/jwks",
      },
    });
    await auth.start().promise();
    await expect(auth.signIn().promise()).rejects.toMatchObject({ code: "signin" });
    expect(auth.get()).toMatchObject({ status: "anonymous", error: { code: "signin" } });

    vi.spyOn(UserManager.prototype, "signinPopup").mockResolvedValue(
      user({ userState: { returnTo: "/popup" } }),
    );
    await auth.signIn({ method: "popup" }).promise();
    expect(auth.get()).toMatchObject({
      status: "authenticated",
      user: { sub: "alice" },
      error: null,
      returnTo: "/popup",
    });
  });

  it("signs out through the provider when end_session_endpoint is advertised", async () => {
    let args: Record<string, unknown> | undefined;
    vi.spyOn(UserManager.prototype, "signoutRedirect").mockImplementation(async function (
      this: UserManager,
      received,
    ) {
      args = received as Record<string, unknown>;
    });
    const auth = createAuth({
      authority: "https://idp.example.com",
      clientId: "orders-web",
      metadata: {
        issuer: "https://idp.example.com",
        authorizationEndpoint: "https://idp.example.com/authorize",
        tokenEndpoint: "https://idp.example.com/token",
        jwksUri: "https://idp.example.com/jwks",
        endSessionEndpoint: "https://idp.example.com/logout",
      },
      extraQueryParams: { tenant: "base" },
    });
    await auth.signOut({ extraQueryParams: { tenant: "call" } }).promise();
    expect(args).toMatchObject({ extraQueryParams: { tenant: "call" } });
    expect(auth.get()).toMatchObject({ status: "anonymous", user: null, error: null });
  });

  it("uses local removeUser when metadata has no end_session_endpoint or local is true", async () => {
    const remove = vi.spyOn(UserManager.prototype, "removeUser").mockResolvedValue(undefined);
    const signout = vi.spyOn(UserManager.prototype, "signoutRedirect");
    const auth = createAuth({
      authority: "https://idp.example.com",
      clientId: "orders-web",
      metadata: {
        issuer: "https://idp.example.com",
        authorizationEndpoint: "https://idp.example.com/authorize",
        tokenEndpoint: "https://idp.example.com/token",
        jwksUri: "https://idp.example.com/jwks",
      },
    });
    await auth.signOut().promise();
    expect(remove).toHaveBeenCalledTimes(1);
    expect(signout).not.toHaveBeenCalled();

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Promise.reject(new Error("offline"))),
    );
    const local = createAuth({ authority: "https://idp.example.com", clientId: "orders-web" });
    await local.signOut({ local: true }).promise();
    expect(remove).toHaveBeenCalledTimes(2);
    expect(local.get().status).toBe("anonymous");
  });

  it("fails sign-out with discovery when discovery fails unless local", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Promise.reject(new Error("offline"))),
    );
    const remove = vi.spyOn(UserManager.prototype, "removeUser").mockResolvedValue(undefined);
    const auth = createAuth({ authority: "https://idp.example.com", clientId: "orders-web" });
    await expect(auth.signOut().promise()).rejects.toMatchObject({ code: "discovery" });
    expect(remove).not.toHaveBeenCalled();
    expect(auth.get().error?.code).toBe("discovery");
  });

  it("returns raw tokens without renewal and renews expired tokens with single-flight", async () => {
    const now = Math.floor(Date.now() / 1000);
    const oldUser = user({ expires_at: now + 10, access_token: "old-token" });
    vi.spyOn(UserManager.prototype, "getUser").mockResolvedValue(oldUser);
    let resolveSilent!: (value: User) => void;
    const silent = vi.spyOn(UserManager.prototype, "signinSilent").mockImplementation(
      () =>
        new Promise<User>((resolve) => {
          resolveSilent = resolve;
        }),
    );
    const auth = createAuth({
      authority: "https://idp.example.com",
      clientId: "orders-web",
      metadata: {
        issuer: "https://idp.example.com",
        authorizationEndpoint: "https://idp.example.com/authorize",
        tokenEndpoint: "https://idp.example.com/token",
        jwksUri: "https://idp.example.com/jwks",
      },
    });
    await auth.start().promise();
    expect(await auth.accessToken({ renewIfExpired: false }).promise()).toBe("old-token");
    expect(silent).not.toHaveBeenCalled();

    const first = auth.accessToken().promise();
    const second = auth.accessToken().promise();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(silent).toHaveBeenCalledTimes(1);
    resolveSilent(user({ access_token: "new-token", expires_at: now + 3600 }));
    expect(await first).toBe("new-token");
    expect(await second).toBe("new-token");
    expect(auth.get()).toMatchObject({ status: "authenticated", error: null });
  });

  it("keeps the stored user and records renew errors when renewal fails", async () => {
    const now = Math.floor(Date.now() / 1000);
    const oldUser = user({ expires_at: now - 10, access_token: "old-token" });
    vi.spyOn(UserManager.prototype, "getUser").mockResolvedValue(oldUser);
    vi.spyOn(UserManager.prototype, "signinSilent").mockRejectedValue(new Error("no session"));
    const auth = createAuth({
      authority: "https://idp.example.com",
      clientId: "orders-web",
      metadata: {
        issuer: "https://idp.example.com",
        authorizationEndpoint: "https://idp.example.com/authorize",
        tokenEndpoint: "https://idp.example.com/token",
        jwksUri: "https://idp.example.com/jwks",
      },
    });
    await auth.start().promise();
    await expect(auth.accessToken().promise()).rejects.toMatchObject({ code: "renew" });
    expect(auth.get().error?.code).toBe("renew");
    expect(auth.get().status).toBe("authenticated");
    expect(auth.get().user?.sub).toBe("alice");
  });

  it("returns the stored token without renewing when expiry is unknown", async () => {
    const stored = new User({
      access_token: "unknown-expiry",
      token_type: "Bearer",
      profile: user().profile,
      scope: "openid profile email",
    });
    vi.spyOn(UserManager.prototype, "getUser").mockResolvedValue(stored);
    const silent = vi.spyOn(UserManager.prototype, "signinSilent");
    const auth = createAuth({
      authority: "https://idp.example.com",
      clientId: "orders-web",
      metadata: {
        issuer: "https://idp.example.com",
        authorizationEndpoint: "https://idp.example.com/authorize",
        tokenEndpoint: "https://idp.example.com/token",
        jwksUri: "https://idp.example.com/jwks",
      },
    });
    expect(await auth.accessToken().promise()).toBe("unknown-expiry");
    expect(silent).not.toHaveBeenCalled();
  });

  it("returns null for accessToken without a user", async () => {
    vi.spyOn(UserManager.prototype, "getUser").mockResolvedValue(null);
    const silent = vi.spyOn(UserManager.prototype, "signinSilent");
    const auth = createAuth({
      authority: "https://idp.example.com",
      clientId: "orders-web",
      metadata: {
        issuer: "https://idp.example.com",
        authorizationEndpoint: "https://idp.example.com/authorize",
        tokenEndpoint: "https://idp.example.com/token",
        jwksUri: "https://idp.example.com/jwks",
      },
    });
    expect(await auth.accessToken().promise()).toBeNull();
    expect(silent).not.toHaveBeenCalled();
  });
});

describe("silent renew and errors", () => {
  it("starts silent renew after setup only when opted in and stops it on dispose", async () => {
    const startSilent = vi
      .spyOn(UserManager.prototype, "startSilentRenew")
      .mockImplementation(() => {});
    const stopSilent = vi
      .spyOn(UserManager.prototype, "stopSilentRenew")
      .mockImplementation(() => {});
    const auth = createAuth({
      authority: "https://idp.example.com",
      clientId: "orders-web",
      automaticSilentRenew: true,
      metadata: {
        issuer: "https://idp.example.com",
        authorizationEndpoint: "https://idp.example.com/authorize",
        tokenEndpoint: "https://idp.example.com/token",
        jwksUri: "https://idp.example.com/jwks",
      },
    });
    await auth.start().promise();
    expect(startSilent).toHaveBeenCalledTimes(1);
    await auth.dispose();
    expect(stopSilent).toHaveBeenCalled();
  });

  it("records signout errors and keeps the previous state", async () => {
    vi.spyOn(UserManager.prototype, "signoutRedirect").mockRejectedValue(
      new Error("logout failed"),
    );
    const auth = createAuth({
      authority: "https://idp.example.com",
      clientId: "orders-web",
      metadata: {
        issuer: "https://idp.example.com",
        authorizationEndpoint: "https://idp.example.com/authorize",
        tokenEndpoint: "https://idp.example.com/token",
        jwksUri: "https://idp.example.com/jwks",
        endSessionEndpoint: "https://idp.example.com/logout",
      },
    });
    await auth.start().promise();
    await expect(auth.signOut().promise()).rejects.toMatchObject({ code: "signout" });
    expect(auth.get()).toMatchObject({
      status: "anonymous",
      user: null,
      error: { code: "signout" },
    });
  });
});

describe("SSR and disposal", () => {
  it("keeps loading and fails actions unavailable without a window", async () => {
    vi.stubGlobal("window", undefined);
    const auth = createAuth();
    expect(auth.get()).toMatchObject({ status: "loading", user: null, error: null });
    await auth.start().promise();
    expect(auth.get()).toMatchObject({ status: "loading", user: null, error: null });
    await expect(auth.discover().promise()).rejects.toMatchObject({ code: "unavailable" });
    await expect(auth.handleCallback().promise()).rejects.toMatchObject({ code: "unavailable" });
    await expect(auth.signIn().promise()).rejects.toMatchObject({ code: "unavailable" });
    await expect(auth.signOut().promise()).rejects.toMatchObject({ code: "unavailable" });
    await expect(auth.renew().promise()).rejects.toMatchObject({ code: "unavailable" });
    await expect(auth.accessToken().promise()).rejects.toMatchObject({ code: "unavailable" });
    expect(auth.get()).toMatchObject({ status: "loading", user: null, error: null });
    await auth.dispose();
  });

  it("disposes silently, removes listeners and rejects later actions as disposed", async () => {
    let manager: UserManager | undefined;
    const captureManager = (value: UserManager) => {
      manager = value;
    };
    vi.spyOn(UserManager.prototype, "getUser").mockImplementation(async function (
      this: UserManager,
    ) {
      captureManager(this);
      return null;
    });
    const stop = vi.spyOn(UserManager.prototype, "stopSilentRenew").mockImplementation(() => {});
    const auth = createAuth({
      authority: "https://idp.example.com",
      clientId: "orders-web",
      metadata: {
        issuer: "https://idp.example.com",
        authorizationEndpoint: "https://idp.example.com/authorize",
        tokenEndpoint: "https://idp.example.com/token",
        jwksUri: "https://idp.example.com/jwks",
      },
    });
    await auth.start().promise();
    await auth.dispose();
    expect(stop).toHaveBeenCalled();
    await manager!.events.load(user(), true);
    expect(auth.get().status).toBe("anonymous");
    await expect(auth.signIn().promise()).rejects.toMatchObject({ code: "disposed" });
    await expect(auth.accessToken().promise()).rejects.toMatchObject({ code: "disposed" });
    await expect(auth.handleCallback().promise()).rejects.toMatchObject({ code: "disposed" });
    await auth.dispose();
  });
});
