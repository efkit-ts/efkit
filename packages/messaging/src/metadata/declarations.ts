import type { HandlerClass } from "@efkit/events";
import { createToken } from "@efkit/core/extension";

/** What `UseMessaging` declares on a module: its handlers and the addresses it listens on. */
export interface MessagingDeclaration {
  readonly handlers: readonly HandlerClass[];
  readonly channels?: readonly string[];
}

export const messagingDeclarations =
  createToken<readonly MessagingDeclaration[]>("messaging/servers");
