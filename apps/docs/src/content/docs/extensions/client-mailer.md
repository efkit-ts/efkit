---
title: SMTP mailer
description: Send SMTP mail through an outbound client.
---

Install `@efkit/client-mailer` and `nodemailer` with `@efkit/client`, `@efkit/core`,
and `effect`. Register `smtpMailer` with `UseClient`; its scoped transporter
closes on shutdown or startup rollback. Pass outbound middleware to `UseClient`
to inspect or rewrite a `MailCallContext`.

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

function* sendConfirmation(body: string) {
  const mailer = yield* serviceKey(Email);
  return yield* mailer.draft({ subject: "Order confirmed", body }).send({
    to: "customer@example.com",
    bcc: "audit@example.com",
  });
}
```

Prepare the body before creating the draft. HTML is the default; set `type` to
`"text"` for plain text. The result contains SMTP-accepted and rejected
recipients, and transport failures propagate.
Interrupting a send aborts the SMTP operation; it cannot undo acceptance by
the server.

See the [`@efkit/client-mailer` reference](/api/client-mailer/).
