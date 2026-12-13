---
title: Mail client
description: Send mail through a Nodemailer transport and an outbound client.
---

Install `@efkit/client-mailer` and `nodemailer` with `@efkit/client`, `@efkit/core`,
and `effect`. Register `mailClient` with `UseClient` and give it the `transport` and
`defaults` that `nodemailer.createTransport` takes: a bundled transport's options, a
connection URL or a transport plugin instance. Its scoped transporter closes on shutdown
or startup rollback. Pass outbound middleware to `UseClient` to inspect or rewrite a
`MailCallContext`.

```ts
import { UseClient } from "@efkit/client";
import { mailClient, type Mailer } from "@efkit/client-mailer";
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
  adapter: mailClient({
    transport: { host: "smtp.example.com", port: 587, pool: true },
    defaults: { from: "orders@example.com" },
  }),
})
@UseLayer(OrderMail)
class DeliveryModule {}
```

The example sends plain text over SMTP. HTML is the default; prepare or
[render](/extensions/renderer-react/) the HTML before creating the draft.
`to`, `cc`, and `bcc` accept Nodemailer's address formats. `send` yields the
transport's result and propagates send failures. Every bundled transport sets
`envelope` and `messageId`; the SMTP transports add the `accepted` and `rejected`
recipients, whose acceptance is not a delivery receipt. Interrupting a send aborts
the SMTP operation but cannot undo server acceptance.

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

Use a `mailClient` options generator to read connection settings from
module-visible providers rather than building a transporter per send.

See the [`@efkit/client-mailer` reference](/api/client-mailer/).
