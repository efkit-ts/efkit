"use server";

import { serviceKey } from "@efkit/core";
import { CounterService } from "../../application/services/counter.service.js";

/** Runs on the server, in the page's module scope; the browser calls it through the platform. */
export function* bump(delta: number) {
  const counter = yield* serviceKey(CounterService);
  return counter.bump(delta);
}
