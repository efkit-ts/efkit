import type { Effect } from "effect";

export type HealthStatus = "healthy" | "unhealthy";

export interface HealthReport {
  readonly status: HealthStatus;
  readonly services: Readonly<Record<string, { readonly status: HealthStatus }>>;
}

export interface HealthServiceCheck {
  readonly name: string;
  readonly run: () => Effect.Effect<boolean, unknown>;
}
