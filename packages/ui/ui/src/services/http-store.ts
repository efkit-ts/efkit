import { Context } from "effect";
import type { HttpState } from "../types/http-internal.js";
import type { WritableStore } from "../types/store.js";

/** Internal lifecycle state of one HTTP client, kept out of the page Layer's public services. */
export class HttpStore extends Context.Service<HttpStore, WritableStore<HttpState>>()(
  "efkit/ui/HttpStore",
) {}
