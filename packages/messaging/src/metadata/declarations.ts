import { createToken } from "@effex/core/extension";
import type { MessagingModuleOptions } from "../types/messaging.js";
import type { MessagingServerOptions } from "../types/server.js";

export const messagingDeclarations =
  createToken<readonly (MessagingModuleOptions | MessagingServerOptions)[]>("messaging/servers");
