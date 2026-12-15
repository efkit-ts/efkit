"use server";

import { serviceKey } from "@efkit/core";
import { VisitorsService } from "../services/visitors.service.js";

/**
 * The visit count now, then after every visit. It returns an Effect `Stream`: the browser reads
 * each element as the server produces it, and stops the stream when the page goes away.
 */
export function* visitors() {
  const service = yield* serviceKey(VisitorsService);
  return service.visits;
}
