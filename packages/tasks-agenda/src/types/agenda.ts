import type { Token } from "@efkit/core/contracts";
import type { TypedToken } from "@efkit/core/extension";
import type { JsonRegistry, TaskAdapter, TaskAdapterDefinition, TaskSchemas } from "@efkit/tasks";
import type { Agenda, AgendaBackend, JobDefinition } from "agenda";

/** Agenda job options for every job the adapter defines. No retries by default. */
export type AgendaJobOptions = Partial<
  Pick<JobDefinition, "backoff" | "concurrency" | "lockLifetime">
>;

export interface AgendaTasksOptions {
  /** The Agenda backend, or a token that resolves to one. The application owns it and its connection. */
  readonly backend: AgendaBackend | Token<AgendaBackend>;
  /** The job names this registration shares with its other workers. Required; there is no default. */
  readonly namespace: string;
  /** Retries, lock lifetime and concurrency of the jobs the adapter defines. */
  readonly jobs?: AgendaJobOptions;
  /** How often the worker looks for due jobs; Agenda's default is five seconds. */
  readonly processEvery?: string | number;
}

/** What `agendaTasks()` returns: the adapter definition, and its Agenda instance under a token. */
export interface AgendaTasksDefinition<S extends TaskSchemas> extends TaskAdapterDefinition<S> {
  /** The adapter's Agenda instance, for jobs of your own through the same backend. */
  readonly agenda: TypedToken<Agenda>;
}

export type { JsonRegistry, TaskAdapter };
