# @efkit/client-mailer

Send subject/body drafts through Nodemailer SMTP with [`@efkit/client`](../client/README.md).
Install `@efkit/client`, `@efkit/client-mailer`, `@efkit/core`, `effect`, and `nodemailer`.

```ts
import { UseClient } from "@efkit/client";
import { smtpMailer, type Mailer } from "@efkit/client-mailer";
import { createToken, Module, serviceKey } from "@efkit/core";

const Email = createToken<Mailer>("email");

@Module()
@UseClient({
  token: Email,
  adapter: smtpMailer({
    transport: { host: "smtp.example.com", port: 587, pool: true },
    defaults: { from: "orders@example.com" },
  }),
})
class DeliveryModule {}

function* confirmOrder(body: string) {
  const mailer = yield* serviceKey(Email);
  return yield* mailer.draft({ subject: "Order confirmed", body }).send({
    to: "customer@example.com",
    cc: "orders@example.com",
  });
}
```

Draft bodies are HTML by default; set `type: "text"` for plain text. `to`, `cc`,
and `bcc` accept Nodemailer's address formats. `send` returns an Effect with
the SMTP server's `accepted` and `rejected` recipients and propagates transport
failures. Acceptance by SMTP does not guarantee final delivery.
Interrupting a send aborts the SMTP operation, but cannot undo a message
already accepted by the server.

Render or otherwise prepare the body before creating the draft. If that work
fails, no email is sent. The adapter accepts plain options or a generator that
reads module-visible settings. Each adapter owns one transporter, closed when
its scope shuts down or startup rolls back. The adapter can be shared by
registering its token with another `UseClient`.

Pass `middleware` to `UseClient` to run the outbound `ClientLifecycle`.
`MailCallContext` exposes the subject, body, type and recipients as
`context.request`, and the accepted/rejected result as `context.result`.
