---
title: gRPC client
description: Call unary gRPC services from generated grpc-js clients.
---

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

See the [`@efkit/client-grpc` reference](/api/client-grpc/).
