export { ApiError } from "./api/api-error.js";
export { generateApiPaths } from "./codegen/generate-api-paths.js";
export { fetchApi } from "./services/fetch-api.js";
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
export type {
  ApiFailure,
  ApiMethod,
  ApiOperation,
  ApiCallOptions,
  ApiSuccess,
  FetchApi,
  PathsWithMethod,
} from "./types/api.js";
