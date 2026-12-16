"use server";

import { serviceKey } from "@efkit/core";
import { DashboardService } from "../services/dashboard.service.js";

/** Runs on the server, in the page's module scope: a query in the browser reaches this module's service through it. */
export function* stats() {
  const dashboard = yield* serviceKey(DashboardService);
  return dashboard.stats();
}
