import { Context } from "effect";

export class DashboardService extends Context.Service<DashboardService, { title(): string }>()(
  "test/DashboardService",
) {}
