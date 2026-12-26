import { Get } from "@efkit/http";
import * as Effect from "effect/Effect";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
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
