import type { Effect } from "effect";
import type { Mailer, MailRequest, MailResult } from "../types/mailer.js";

export function mailer(send: (request: MailRequest) => Effect.Effect<MailResult, unknown>): Mailer {
  return {
    draft: (content) => ({
      send: (recipients) => send({ ...content, ...recipients }),
    }),
  };
}
