export { createApplication } from "./bootstrap/create-application.js";
// Re-exported because this module also declares the host settings that only @efkit/app adds.
export { ApplicationConfig } from "./services/application-config.js";
export type { ApplicationOptions } from "./types/application.js";
