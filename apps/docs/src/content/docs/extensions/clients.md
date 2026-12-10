---
title: Outbound clients and publishing
description: Add outbound facades and share an adapter when needed.
---

`@efkit/client` registers outbound facades through `UseClient`. Give each
facade a token and a client definition or adapter. Client middleware uses
`ClientLifecycle`; it is registered with the client that uses it.

## Supported clients

- **HTTP:** `fetchClient` or `fetchApi` from
  [`@efkit/client-fetch`](/api/client-fetch/).
- **Unary gRPC:** `grpcClient` from [`@efkit/client-grpc`](/api/client-grpc/).
- **Kafka publishing:** `kafkaClient` from
  [`@efkit/client-kafka`](/api/client-kafka/), or `kafka` from
  [`@efkit/messaging-kafka`](/api/messaging-kafka/) when also consuming.
- **SMTP mail:** `smtpMailer` from [`@efkit/client-mailer`](/api/client-mailer/).

`UseClient` also accepts an application-provided `ClientAdapter`.

## SMTP mail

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

## HTTP and gRPC

`@efkit/client-fetch` supplies Effect HTTP clients. `fetchClient` exposes
Effect's `HttpClient`; `fetchApi<Paths>` adds request and response types from a
`Paths` interface. Run the [HTTP client example](/guides/http-client/)
without an external server.

`@efkit/client-grpc` wraps generated grpc-js unary clients. The application
supplies the generated client class, address, and credentials. Interrupting a
call cancels it. Closing the client scope closes its channel.

For a `greeter.proto` whose package is `greeter.v1`, generate the client
types, then load the same proto at runtime:

```sh
pnpm exec efkit type:generate --type protobuf --schema ./greeter.proto
```

```ts
import { UseClient } from "@efkit/client";
import { grpcClient, type GrpcClient } from "@efkit/client-grpc";
import { createToken, Module, serviceKey } from "@efkit/core";
import { On, UseEvents } from "@efkit/events";
import { credentials, loadPackageDefinition } from "@grpc/grpc-js";
import { loadSync } from "@grpc/proto-loader";
import type { ProtoGrpcType } from "./generated/grpc/greeter.js";
import type { GreeterClient } from "./generated/grpc/greeter/v1/Greeter.js";

const proto = loadPackageDefinition(loadSync("./greeter.proto")) as unknown as ProtoGrpcType;
const Greeter = createToken<GrpcClient<GreeterClient>>("greeter");

@On("greet")
class Greet {
  *handle() {
    const client = yield* serviceKey(Greeter);
    return yield* client.SayHello({ name: "Ada" });
  }
}

@Module()
@UseClient({
  token: Greeter,
  client: grpcClient({
    client: proto.greeter.v1.Greeter,
    address: "127.0.0.1:50051",
    credentials: credentials.createInsecure(),
  }),
})
@UseEvents({ handlers: [Greet] })
class GreeterClientModule {}
```

Install `@efkit/client`, `@efkit/client-grpc`, `@grpc/grpc-js`, and
`@grpc/proto-loader` in the client project. The cast describes the dynamic
grpc-js package definition; regenerate the types if the proto changes.

### Generate types from OpenAPI

In a project created with the [Efkit CLI](/tooling/scaffolding/), generate
`Paths` from an OpenAPI 3.0 or 3.1 document in JSON or YAML:

```sh
pnpm exec efkit type:generate --type openapi --schema ./openapi.json
```

The command writes `src/generated/paths.ts` by default. Import `Paths` and
use it when creating the client definition for `UseClient`:

```ts
import { UseClient } from "@efkit/client";
import { fetchApi, type FetchApi } from "@efkit/client-fetch";
import { createToken, Module } from "@efkit/core";
import type { Paths } from "./generated/paths.js";

const OrdersApi = createToken<FetchApi<Paths>>("orders-api");

@Module()
@UseClient({
  token: OrdersApi,
  client: fetchApi<Paths>({ baseUrl: "https://api.example.com" }),
})
class OrdersClientModule {}
```

The generated types check paths, parameters, and JSON request bodies at
compile time and type the declared responses. They do not validate responses
at runtime. For a custom build script, call
[`generateApiPaths`](/api/client-fetch/functions/generateapipaths/) with a
parsed OpenAPI document.

## Kafka publishing

Use `@efkit/client-kafka` with `@efkit/client` to publish without installing a
consumer. Its producer connects on first publish and disconnects when its
scope closes. The application-supplied KafkaJS factory remains externally
owned.

```ts
import { UseClient, type MessagingClient } from "@efkit/client";
import { kafkaClient } from "@efkit/client-kafka";
import { createToken, Module, serviceKey } from "@efkit/core";
import { On, UseEvents } from "@efkit/events";
import { Kafka } from "kafkajs";

const Orders = createToken<MessagingClient>("orders-client");

@On("publish-order")
class PublishOrder {
  *handle() {
    const client = yield* serviceKey(Orders);
    yield* client.publish({
      destination: "orders",
      type: "created",
      data: { id: "42" },
    });
  }
}

@Module()
@UseClient({
  token: Orders,
  adapter: kafkaClient({ connection: new Kafka({ brokers: ["127.0.0.1:9092"] }) }),
})
@UseEvents({ handlers: [PublishOrder] })
class OrdersPublisherModule {}
```

Register and dispatch `publish-order` after the app starts. `destination` is
the Kafka topic. A publication is a CloudEvents 1.0 envelope: `type` names the event and `data`
is its payload, and the client adds the application prefix (`com.<app.name>`, `com.efkit` when
the application names none) and the `messaging` namespace, so the envelope's `type` is
`com.efkit.messaging.created`. The client generates `id` and `time`; pass `source` or
`correlationid` or `causationid` to set them. A publication made while an event is being handled
continues that event's chain: it carries its `correlationid` and names it the cause. The default JSON codec encodes the envelope; this publish-only
client does not create a topic or subscribe to one.

When an application both consumes and publishes, `@efkit/messaging-kafka`
provides one adapter implementing both interfaces. Pass the adapter definition
to one decorator and its token to the other so they share the connection.
The [Kafka example](https://github.com/efkit-ts/efkit/tree/main/apps/example-kafka)
shows both sides.

See the [`@efkit/client` reference](/api/client/) for registration.
