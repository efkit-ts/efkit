export { fetchClient } from "./services/fetch-client.js";
export type { FetchCallContext, FetchClientOptions } from "./types/fetch.js";
export { OidcAuthMiddleware } from "./middleware/oidc-auth.js";
export { StaticAuthMiddleware } from "./middleware/static-auth.js";
export { TokenEndpointAuthMiddleware } from "./middleware/token-endpoint-auth.js";
export type {
  OAuthClientOptions,
  OidcAuthOptions,
  StaticAuthOptions,
  TokenEndpointAuthOptions,
} from "./types/auth.js";
