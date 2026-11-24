import { Context, Effect } from "effect";
import { describe, expect, it } from "vitest";
import {
  DIContainer,
  Module,
  ModuleContext,
  UseLayer,
  UseModule,
  createToken,
} from "../src/index.js";
import { openRuntime } from "./support/open-runtime.js";

const shared = createToken<{ readonly kind: "shared" }>("di-session/shared");
const featureOnly = createToken<number>("di-session/feature-only");

class Marker extends Context.Service<Marker, { readonly marker: boolean }>()(
  "test/di-session/marker",
) {}

/**
 * Modules are declared exactly like application modules — decorators at class
 * definition, application decorators immediately after — so `openRuntime`'s
 * `metadata.fork()` enrolls the same declarations an application would.
 */

describe("DI runtime session (open-runtime seam)", () => {
  it("resolves committed host bindings with stable identity across gets", async () => {
    const value = Object.freeze({ kind: "shared" as const });
    @Module()
    class Root {}
    UseLayer(shared, value)(Root);
    const services = await openRuntime(Root);
    try {
      expect(services.get(shared)).toBe(value);
      expect(services.get(shared)).toBe(value);
      const container = services.get(DIContainer);
      expect(services.get(DIContainer)).toBe(container);
      expect(() => services.get(createToken("di-session/missing"))).toThrow("Missing provider");
    } finally {
      await services.close();
    }
  });

  it("roots see imported providers; imports see neither siblings nor the root", async () => {
    @Module()
    class FirstFeature {}
    UseLayer(featureOnly, 1)(FirstFeature);
    @Module()
    class SecondFeature {}
    UseLayer(shared, Object.freeze({ kind: "shared" as const }))(SecondFeature);
    @Module()
    class Root {}
    UseModule(FirstFeature)(Root);
    UseModule(SecondFeature)(Root);

    const services = await openRuntime(Root);
    try {
      // The importer sees each imported module's providers...
      expect(services.get(featureOnly)).toBe(1);
      expect(services.getFor(FirstFeature, featureOnly)).toBe(1);
      // ...an imported module sees its own providers but not a sibling's.
      expect(() => services.getFor(FirstFeature, shared)).toThrow(
        "FirstFeature cannot access provider",
      );
    } finally {
      await services.close();
    }
  });

  it("dynamic registration, replace and cross-view invalidation through the container", async () => {
    @Module()
    class Feature {}
    UseLayer(featureOnly, 1)(Feature);
    @Module()
    class Root {}
    UseModule(Feature)(Root);

    const services = await openRuntime(Root);
    try {
      const host = services.get(DIContainer);
      const view = services.getFor(Feature, DIContainer);
      const dynamic = createToken<string>("di-session/dynamic");
      // Register through the owning view; the importing root sees it too.
      await Effect.runPromise(view.register({ token: dynamic, useValue: "first" }));
      expect(await Effect.runPromise(host.resolve(dynamic))).toBe("first");
      // Memoized success effects must re-evaluate after a replacement.
      await Effect.runPromise(host.register({ token: dynamic, useValue: "after", replace: true }));
      expect(await Effect.runPromise(host.resolve(dynamic))).toBe("after");
      expect(await Effect.runPromise(view.resolve(dynamic))).toBe("after");
      // Duplicate registration without replace still fires validation.
      await expect(
        Effect.runPromise(host.register({ token: dynamic, useValue: "again" })),
      ).rejects.toThrow("Duplicate provider");
    } finally {
      await services.close();
    }
  });

  it("contextFor rebuilds after a dynamic registration", async () => {
    @Module()
    class Root {}
    UseLayer(featureOnly, 1)(Root);
    const services = await openRuntime(Root);
    try {
      const host = services.get(DIContainer);
      const surface = services.contextFor?.(Root);
      expect(surface?.mapUnsafe.has(Marker.key)).toBe(false);
      const marker = Marker.of({ marker: true });
      await Effect.runPromise(host.register({ token: Marker, useValue: marker }));
      if (!services.contextFor) {
        throw new Error("RuntimeServices.contextFor is not available");
      }
      const rebuilt = services.contextFor(Root);
      expect(rebuilt.mapUnsafe.has(Marker.key)).toBe(true);
      expect(Context.getUnsafe(rebuilt, Marker)).toBe(marker);
      // Symbol tokens are not Context services; the committed path still holds.
      expect(services.get(featureOnly)).toBe(1);
    } finally {
      await services.close();
    }
  });

  it("close clears derived caches: memoized resolves fail with the closed error", async () => {
    @Module()
    class Root {}
    UseLayer(featureOnly, 1)(Root);
    const services = await openRuntime(Root);
    const host = services.get(DIContainer);
    expect(await Effect.runPromise(host.resolve(featureOnly))).toBe(1);
    await services.close();
    expect(() => services.get(featureOnly)).toThrow("Module runtime is closed");
    await expect(Effect.runPromise(host.resolve(featureOnly))).rejects.toThrow(
      "Module runtime is closed",
    );
  });

  it("ModuleContext views are per-owner", async () => {
    @Module()
    class Feature {}
    UseLayer(featureOnly, 1)(Feature);
    @Module()
    class Root {}
    UseModule(Feature)(Root);
    const services = await openRuntime(Root);
    try {
      expect(services.getFor(Feature, ModuleContext).module).toBe(Feature);
      expect(services.get(ModuleContext).module).toBe(Root);
    } finally {
      await services.close();
    }
  });
});
