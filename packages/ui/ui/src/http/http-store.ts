import { Context } from "effect";
import type { WritableStore } from "../store/types.js";
import type { HttpState } from "./internal-types.js";

/** Internal lifecycle state of one HTTP client, kept out of the page Layer's public services. */
export class HttpStore extends Context.Service<HttpStore, WritableStore<HttpState>>()(
  "efkit/ui/HttpStore",
) {}
