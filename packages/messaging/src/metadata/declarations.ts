import type { HandlerClass } from "@effex/events";
import { createToken } from "@effex/core/extension";

/** What `UseMessaging` declares on a module: its handlers and the addresses it listens on. */
export interface MessagingDeclaration {
  readonly handlers: readonly HandlerClass[];
  readonly channels?: readonly string[];
}

export const messagingDeclarations =
  createToken<readonly MessagingDeclaration[]>("messaging/servers");
