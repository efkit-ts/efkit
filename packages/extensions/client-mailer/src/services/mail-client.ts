import type { ClientAdapter, ClientIntercept } from "@efkit/client";
import type { Token } from "@efkit/core/contracts";
import type { AdapterDefinition, LazyOptions } from "@efkit/core/extension";
import { createToken, lazy } from "@efkit/core/extension";
import { Effect } from "effect";
import nodemailer from "nodemailer";
import type { MailClientOptions, Mailer, MailRequest, MailResult } from "../types/mailer.js";
import { mailer } from "./mailer.js";

/**
 * A mail adapter over the Nodemailer transport the application configures:
 * `UseClient({ token, adapter: mailClient({ transport, defaults }) })`. Both go to
 * `nodemailer.createTransport` unchanged, so a bundled transport, a connection URL or a
 * transport plugin instance all work, and every draft is sent through that transport.
 */
export function mailClient(
  options: LazyOptions<MailClientOptions>,
  token: Token<ClientAdapter<Mailer>> = createToken<ClientAdapter<Mailer>>("client/mailer"),
): AdapterDefinition<ClientAdapter<Mailer>> {
  return {
    token,
    provider: {
      token,
      *use() {
        const { transport, defaults } = yield* lazy(options);
        const transporter = yield* Effect.acquireRelease(
          Effect.sync(() => nodemailer.createTransport(transport, defaults)), // NOSONAR: transport options, not a URL
          (owned) => Effect.sync(() => owned.close()),
        );
        const send = (request: MailRequest): Effect.Effect<MailResult, unknown> =>
          // @effect-diagnostics-next-line unknownInEffectCatch:off
          Effect.tryPromise({
            try: async (signal) =>
              transporter.sendMail({
                to: request.to,
                cc: request.cc,
                bcc: request.bcc,
                subject: request.subject,
                signal,
                ...(request.type === "text" ? { text: request.body } : { html: request.body }),
              }),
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
