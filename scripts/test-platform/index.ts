// The platform test applications run on, imported as `#test-platform`. A test takes the services
// and host of the platform its target selects, so the same suite proves Bun, Node and Node with
// uWebSockets.js.
export type { TestPlatform } from "./platform.js";
export type { PlatformServices } from "./platform-services.js";
export type { HttpHost } from "./http-host.js";
export { currentPlatform } from "./platform.js";
export { platformServices } from "./platform-services.js";
export { httpHost } from "./http-host.js";
export { collectGarbage } from "./collect-garbage.js";
export { serveApplication } from "./serve-application.js";
export type { ServeOptions } from "./serve-application.js";
