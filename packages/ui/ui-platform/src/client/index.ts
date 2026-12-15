/**
 * What an application's browser build gets for `@efkit/ui-platform`: the declarations and the
 * helpers the browser reads, without the server that serves them.
 */
export { UseUi } from "./use-ui.js";
export { Page } from "../decorators/page.js";
export { Layout } from "../decorators/layout.js";
export { Slot } from "../decorators/slot.js";
export { ErrorPage } from "../decorators/error-page.js";
export { uiActionsPath } from "../lib/ui-actions-path.js";
export { uiPageHeader } from "../lib/ui-page-header.js";
export { UiPageEnvironment } from "../services/page-environment.js";
export { uiMetadata } from "../services/ui-metadata.js";
export { uiPayloadId } from "../lib/ui-payload-id.js";
export { uiRootId } from "../lib/ui-root-id.js";
export { createUiRoutes } from "../lib/create-ui-routes.js";
export { matchUiRoute } from "../lib/match-ui-route.js";
export { uiPlan } from "../services/ui-plan.js";
export { uiChains } from "../lib/ui-chains.js";
export { uiPageContext } from "../services/ui-page-context.js";
export type { UiErrorMatcher } from "../lib/error-match.js";
export type * from "../types/ui.js";
export type { UiPlan } from "../services/ui-server.js";
