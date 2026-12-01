# @effex/rpc-soap

See [the runnable protocol example](../../apps/example-protocols/README.md).

`soapServer({ connection, path, wsdl, port? }, token?)` (`connection` and `port` may instead be
`{ inject, useFactory }`; `path` and `wsdl` stay static) returns an adapter definition (a `SoapAdapter`
plus its WSDL). Use it as `UseRpc({ adapter: soapServer(...), handlers })`, or the shorthand
`UseSoap({ connection, path, wsdl, port?, handlers })`. It serves the declared WSDL with the
node-soap protocol implementation, including document/literal envelopes,
SOAPAction routing and SOAP faults. `connection` is a Node HTTP Server instance
or an owner-visible DI token.

Declare handlers with `SoapOperation({ service, port, operation, input, output })`.
Names match the WSDL. Effect schemas validate payloads and encode responses;
handlers receive decoded `context.payload`. Failures reach EventBus with original
identity; wire faults omit private errors.

With `port`, the adapter owns listening and closure. Without it, external
listening remains caller-owned. Removed preexisting HTTP listeners are restored
at release; the adapter's wrapper is removed. Active operations are interrupted.
Do not mutate request listeners while a SOAP registration owns the mount.

`RpcModule.getSchemas` returns the declared WSDL without starting a listener.
The same supplied WSDL is used for serving and export, including any inline
XSD declarations. This milestone does not implement independent XSD validation
or code-first WSDL/XSD generation. Effect input/output schemas are runtime
validation; merely supplying WSDL is not a validation guarantee.
Run the live WSDL/envelope/fault and cleanup proof:

```sh
pnpm exec vitest run packages/rpc-soap/test
```
