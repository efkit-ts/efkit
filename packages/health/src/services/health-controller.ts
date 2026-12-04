import { Get } from "@efkit/http";
import { Effect } from "effect";
import { HttpServerResponse } from "effect/http";
import { HealthRegistry } from "./health-registry.js";
import { healthReport } from "./health-report.js";

@Get("/")
export class HealthController {
  constructor(private readonly registry: HealthRegistry) {}

  handle() {
    return healthReport(this.registry).pipe(
      Effect.flatMap((report) =>
        HttpServerResponse.json(report, {
          status: report.status === "healthy" ? 200 : 503,
        }),
      ),
    );
  }
}
