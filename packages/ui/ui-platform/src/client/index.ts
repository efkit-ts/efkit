/**
 * What an application's browser build gets for `@efkit/ui-platform`: the declarations and the
 * helpers the browser reads, without the server that serves them.
 */
export { UseUi } from "./use-ui.js";
export { Page } from "../decorators/page.js";
export { Layout } from "../decorators/layout.js";
export { Slot } from "../decorators/slot.js";
export { declareAction as Action } from "../decorators/declare-action.js";
export { declareErrorPage as ErrorPage } from "../decorators/declare-error-page.js";
export { createUiRouter } from "./create-ui-router.js";
export { readUiPayload } from "./payload.js";
export { clientView } from "./client-view.js";
export { clientErrorView } from "./client-error-view.js";
export { createClientEnvironment } from "./client-environment.js";
export { runAnswered } from "../lib/run-answered.js";
export type { Cell, CreateUiRouterOptions } from "./create-ui-router.js";
export type { HydrateOptions, Payload } from "./payload.js";
export type { ClientEnvironment } from "./client-environment.js";
export type { Answered } from "../lib/run-answered.js";
export { actionsPath } from "../lib/ui-actions-path.js";
export { reuseHeader } from "../lib/reuse-header.js";
export { levelKey } from "../lib/level-key.js";
export { ownParams } from "../lib/own-params.js";
export { writeHave } from "../lib/write-have.js";
export { readHave } from "../lib/read-have.js";
export type { Have } from "../lib/have.js";
export { payloadPath } from "../lib/payload-path.js";
export { payloadUrl } from "../lib/payload-url.js";
export { planId } from "../lib/plan-id.js";
export { hashOf } from "../lib/hash-of.js";
export { refreshHeader } from "../lib/refresh-header.js";
export { pageHeader } from "../lib/ui-page-header.js";
export { PageEnvironment } from "../services/page-environment.js";
export { metadataTokens } from "../services/ui-metadata.js";
export { payloadId } from "../lib/ui-payload-id.js";
export { rootId } from "../lib/ui-root-id.js";
export { createRoutes } from "../lib/create-ui-routes.js";
export { matchRoute } from "../lib/match-ui-route.js";
export { routePattern } from "../lib/ui-route-pattern.js";
export { readPlan } from "../services/ui-plan.js";
export { layoutChains } from "../lib/ui-chains.js";
export { pageContext } from "../services/ui-page-context.js";
export type { ErrorMatcher } from "../lib/error-match.js";
export type { ActionContext } from "@efkit/events";
export type {
  ErrorMatch,
  ErrorPageProps,
  Environment,
  UiClass,
  LayoutInput,
  LayoutHandler,
  LayoutOptions,
  LayoutProps,
  PageContext,
  PageEvent,
  LayoutEvent,
  SlotEvent,
  PageInput,
  PageHandler,
  PageOptions,
  PageProps,
  PageRouteProps,
  SlotInput,
  SlotHandler,
  SlotProps,
  SlotsOf,
  Work,
} from "../types/ui.js";
export type { UiPlan } from "../services/ui-server.js";
