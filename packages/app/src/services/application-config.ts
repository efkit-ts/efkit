export { ApplicationConfig } from "@efkit/core";

declare module "@efkit/core" {
  interface ApplicationHostSettings {
    /**
     * Run as a command-line process. Modules still configure themselves, but serving work started
     * through `BackgroundWork` (servers, consumers, jobs that run until cancelled) does not start.
     */
    readonly cli?: { readonly enable?: boolean };
  }
}
