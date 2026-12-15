/** Packages that only run on the server: the browser build drops the decorators they provide. */
export const serverPackages: readonly string[] = ["@efkit/http", "@efkit/events"];
