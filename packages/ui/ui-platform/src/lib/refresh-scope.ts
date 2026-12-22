import { AsyncLocalStorage } from "node:async_hooks";

/** The flag a server action sets for its call: the browser is to show the page again with the answer. */
export const refreshScope = new AsyncLocalStorage<{ requested: boolean }>();
