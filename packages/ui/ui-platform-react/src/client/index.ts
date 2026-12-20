/**
 * What an application's browser build gets for `@efkit/ui-platform-react`: the call hooks, the
 * request they compile into, and the host that hydrates the page.
 */
export { useDispatcher } from "./use-dispatcher.js";
export { useServerAction } from "./use-server-action.js";
export { rpc } from "./rpc.js";
export type { RpcOptions } from "./rpc.js";
export { ReactBrowser } from "./react-browser.js";
export type { ReactBrowserOptions } from "./react-browser.js";
export { Browser } from "./browser.js";
export type { BrowserHost } from "./browser.js";
export { pageHeader } from "@efkit/ui-platform";
export { createClientEnvironment } from "@efkit/ui-platform/hydration";
export type { ClientEnvironment, Payload } from "@efkit/ui-platform/hydration";
export type {
  ErrorPageProps,
  LayoutProps,
  PageProps,
  PageRouteProps,
  SlotProps,
} from "../types/props.js";
