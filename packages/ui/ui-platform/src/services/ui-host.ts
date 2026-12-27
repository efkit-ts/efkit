import type { DIContainer, Token } from "@efkit/core/contracts";
import type { FactoryHost } from "@efkit/core/runtime";

const hosts = new WeakMap<DIContainer, Map<string, FactoryHost>>();
const noManaged = () => undefined;

/** Reads what a generator yields through a module's container view. */
export function uiHost(container: DIContainer, subject: string): FactoryHost {
  let bySubject = hosts.get(container);
  if (bySubject === undefined) {
    bySubject = new Map();
    hosts.set(container, bySubject);
  }
  let host = bySubject.get(subject);
  if (host === undefined) {
    host = {
      subject,
      resolve: (token: Token) => container.resolve(token),
      managed: noManaged,
    };
    bySubject.set(subject, host);
  }
  return host;
}
