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
import { createToken, Module, serviceKey, UseLayer } from "@efkit/core";

const Email = createToken<Mailer>("email");

class OrderMail {
  *confirm(address: string, orderId: string) {
    const mailer = yield* serviceKey(Email);
    return yield* mailer
      .draft({
        subject: "Order confirmed",
        body: `Order ${orderId} is confirmed.`,
        type: "text",
      })
      .send({ to: address, bcc: "audit@example.com" });
  }
}

@Module()
@UseClient({
  token: Email,
  adapter: smtpMailer({
    transport: { host: "smtp.example.com", port: 587, pool: true },
    defaults: { from: "orders@example.com" },
  }),
})
@UseLayer(OrderMail)
class DeliveryModule {}
```

The example sends plain text. HTML is the default; prepare or
[render](/extensions/renderer-react/) the HTML before creating the draft.
`to`, `cc`, and `bcc` accept Nodemailer's address formats. `send` yields
`accepted` and `rejected` recipients and propagates transport failures.
Acceptance is not a delivery receipt. Interrupting a send aborts the SMTP
operation but cannot undo server acceptance.

## Rewrite a draft before sending

Add `middleware: [PrefixSubject]` to the `UseClient` registration to identify
mail from a test environment:

```ts
import type { MailCallContext } from "@efkit/client-mailer";
import { ClientLifecycle } from "@efkit/client";
import { Middleware, OnStage } from "@efkit/events";

@Middleware()
class PrefixSubject {
  @OnStage(ClientLifecycle, "envelope")
  prefix(context: MailCallContext) {
    context.request = { ...context.request, subject: `[Test] ${context.request.subject}` };
  }
}
```

Use an `smtpMailer` options generator to read connection settings from
module-visible providers rather than building a transporter per send.

See the [`@efkit/client-mailer` reference](/api/client-mailer/).
