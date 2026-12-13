import type { Provider, ProviderLifetime } from "../types/core.js";

/** The lifetime a provider declares; Layer providers and the default are singletons. */
export function providerLifetime(provider: Provider): ProviderLifetime {
  return "use" in provider ? (provider.lifetime ?? "singleton") : "singleton";
}
