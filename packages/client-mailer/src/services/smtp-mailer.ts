import type { ClientAdapter, ClientIntercept } from "@efkit/client";
import type { Token } from "@efkit/core/contracts";
import type { AdapterDefinition, LazyOptions } from "@efkit/core/extension";
import { createToken, lazy } from "@efkit/core/extension";
import { Effect } from "effect";
import nodemailer from "nodemailer";
import type { Mailer, MailRequest, SmtpMailerOptions } from "../types/mailer.js";
import { mailer } from "./mailer.js";

export function smtpMailer(
  options: LazyOptions<SmtpMailerOptions>,
  token: Token<ClientAdapter<Mailer>> = createToken<ClientAdapter<Mailer>>("client/mailer"),
): AdapterDefinition<ClientAdapter<Mailer>> {
  return {
    token,
    provider: {
      token,
      *use() {
        const { transport, defaults } = yield* lazy(options);
        const transporter = yield* Effect.acquireRelease(
          Effect.sync(() => nodemailer.createTransport(transport, defaults)),
          (owned) => Effect.sync(() => owned.close()),
        );
        const send = (request: MailRequest) =>
          // @effect-diagnostics-next-line unknownInEffectCatch:off
          Effect.tryPromise({
            try: async (signal) => {
              const message = {
                to: request.to,
                cc: request.cc,
                bcc: request.bcc,
                subject: request.subject,
                signal,
                ...(request.type === "text" ? { text: request.body } : { html: request.body }),
              };
              const info = await transporter.sendMail(message);
              return { accepted: info.accepted, rejected: info.rejected };
            },
            catch: (error) => error,
          });
        return {
          client: mailer(send),
          intercept: (call: ClientIntercept) => mailer((request) => call(request, send)),
        };
      },
    },
  };
}
