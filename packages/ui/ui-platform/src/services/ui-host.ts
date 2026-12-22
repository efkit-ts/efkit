import type { DIContainer, Token } from "@efkit/core/contracts";
import type { FactoryHost } from "@efkit/core/runtime";

/** Reads what a generator yields through a module's container view. */
export function uiHost(container: DIContainer, subject: string): FactoryHost {
  return { subject, resolve: (token: Token) => container.resolve(token), managed: () => undefined };
}
