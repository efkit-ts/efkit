import type { Provider, Token } from "@efkit/core/contracts";
import type { JsonRegistry, TaskAdapter } from "@efkit/tasks";
import type { Agenda, AgendaBackend } from "agenda";
import { serviceKey } from "@efkit/core";
import { createToken } from "@efkit/core/extension";
import { isTaskName } from "@efkit/tasks";
import { Context } from "effect";
import type { AgendaTasksDefinition, AgendaTasksOptions } from "../types/agenda.js";
import { AgendaTasks } from "./agenda-tasks.js";

const isToken = (value: unknown): boolean =>
  typeof value === "symbol" || typeof value === "function" || Context.isKey(value);

const isBackend = (value: unknown): value is AgendaBackend =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as AgendaBackend).connect === "function" &&
  typeof (value as AgendaBackend).repository === "object";

/**
 * An Agenda adapter. Pass it to `UseTasks`; its `agenda` is the Agenda instance it runs, provided on the
 * declaring module for jobs of your own. `token` names the adapter for injection; one is generated when omitted.
 */
export function agendaTasks<const S extends JsonRegistry<S>>(
  options: AgendaTasksOptions,
  token = createToken<TaskAdapter<S>>("tasks/agenda"),
): AgendaTasksDefinition<S> {
  const { backend, jobs, namespace, processEvery } = options;
  if (!isTaskName(namespace)) {
    throw new TypeError(
      `agendaTasks needs a namespace of letters, digits, "_", "." and "-": ${String(namespace)}`,
    );
  }
  const injected = isToken(backend);
  if (!injected && !isBackend(backend)) {
    throw new TypeError("agendaTasks requires an Agenda backend, or a token that resolves to one");
  }
  const agenda = createToken<Agenda>(`tasks/agenda:agenda:${namespace}`);
  return {
    token,
    provider: {
      token,
      *use() {
        const resolved = injected
          ? yield* serviceKey(backend as Token<AgendaBackend>)
          : (backend as AgendaBackend);
        return new AgendaTasks(namespace, resolved, jobs, processEvery);
      },
    } as Provider<TaskAdapter<S>>,
    providers: [
      {
        token: agenda,
        *use() {
          const adapter = (yield* serviceKey(token)) as AgendaTasks;
          return adapter.agenda;
        },
      },
    ],
    agenda,
  };
}
