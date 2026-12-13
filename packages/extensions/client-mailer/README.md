# @efkit/client-mailer

[![npm](https://img.shields.io/npm/v/@efkit/client-mailer/alpha)](https://www.npmjs.com/package/@efkit/client-mailer)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/extensions/client-mailer)

Send subject/body drafts through a Nodemailer transport you configure, with [`@efkit/client`](../client/README.md).
Install `@efkit/client`, `@efkit/client-mailer`, `@efkit/core`, `effect`, and `nodemailer`.

```ts
import { UseClient } from "@efkit/client";
import { mailClient, type Mailer } from "@efkit/client-mailer";
import { createToken, Module, serviceKey } from "@efkit/core";

const Email = createToken<Mailer>("email");

@Module()
@UseClient({
  token: Email,
  adapter: mailClient({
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

`transport` and `defaults` go to `nodemailer.createTransport` unchanged: a bundled
transport's options, a connection URL or a transport plugin instance. Draft bodies are
HTML by default; set `type: "text"` for plain text. `to`, `cc`, and `bcc` accept
Nodemailer's address formats. `send` returns an Effect with the transport's result and
propagates send failures. Every bundled transport sets `envelope` and `messageId`; the
rest depends on the transport, such as the `accepted` and `rejected` recipients of SMTP,
whose acceptance does not guarantee final delivery. Interrupting a send aborts the SMTP
operation and a transport that declares `supportsAbortSignal`, but cannot undo a message
already accepted by the server.

Render or otherwise prepare the body before creating the draft. If that work fails, no
email is sent. The adapter accepts plain options or a generator that reads module-visible
settings. Each adapter owns one transporter, closed when its scope shuts down or startup
rolls back. The adapter can be shared by registering its token with another `UseClient`.

Pass `middleware` to `UseClient` to run the outbound `ClientLifecycle`.
`MailCallContext` exposes the subject, body, type and recipients as `context.request`,
and the transport's result as `context.result`.
