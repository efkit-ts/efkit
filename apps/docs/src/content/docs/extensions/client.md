---
title: Outbound clients
description: Add outbound facades and share an adapter when needed.
---

`@efkit/client` registers outbound facades through `UseClient`. Give each
facade a token and a client definition or adapter. Client middleware uses
`ClientLifecycle`; it is registered with the client that uses it.

## Supported clients

- [HTTP client](/extensions/client-fetch/): `fetchClient` or `fetchApi` from
  `@efkit/client-fetch`.
- [gRPC client](/extensions/client-grpc/): `grpcClient` from `@efkit/client-grpc`.
- [Kafka client](/extensions/client-kafka/): `kafkaClient` from
  `@efkit/client-kafka`.
- [SMTP mailer](/extensions/client-mailer/): `smtpMailer` from
  `@efkit/client-mailer`.

`UseClient` also accepts an application-provided `ClientAdapter`.

See the [`@efkit/client` reference](/api/client/) for registration.
