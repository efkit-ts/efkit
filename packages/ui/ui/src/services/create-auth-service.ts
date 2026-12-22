import { createOidcClient } from "./create-oidc-client.js";

/** @deprecated Use `createOidcClient` from `@efkit/ui/oidc-client`. */
export const createAuthService = createOidcClient;
