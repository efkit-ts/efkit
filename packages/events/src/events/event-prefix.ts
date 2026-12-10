/** A usable application name: letters, digits, hyphens or underscores, with single separators. */
const appNamePattern = /^[a-z][a-z0-9_]*(?:[. _-][a-z0-9_]+)*$/;

/** The prefix of an application that names itself with nothing usable. */
const fallbackAppName = "efkit";

/**
 * The application's CloudEvents prefix: `com.<app.name>`, so `acme` has the
 * prefix `com.acme`. The prefix is the application's own concern: handlers
 * declare only `<namespace>:<event>`, and the prefix is what third parties see.
 * An application that names itself with nothing usable is `com.efkit`.
 */
export function eventPrefix(appName: string | undefined): string {
  const name =
    appName
      ?.trim()
      .toLowerCase()
      .replace(/[. _-]+/g, "_") ?? "";
  return `com.${appNamePattern.test(name) ? name : fallbackAppName}`;
}
