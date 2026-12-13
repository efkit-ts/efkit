# @efkit/renderer

[![npm](https://img.shields.io/npm/v/@efkit/renderer/alpha)](https://www.npmjs.com/package/@efkit/renderer)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/extensions/renderer)

`Renderer<Input, Args>` describes a `render` method that returns HTML as a
Promise. `Args` is an optional tuple of additional arguments,
such as component props.
`UseRenderer` registers a selected adapter under an application-owned token.
The adapter can be a token already provided by the module, or an adapter
definition containing its provider.

```ts
import type { Renderer } from "@efkit/renderer";
import type { Component } from "@kitajs/html";
import { createToken, Module } from "@efkit/core";
import { UseRenderer } from "@efkit/renderer";
import { jsxRenderer } from "@efkit/renderer-jsx";

type GreetingProps = { name: string };

const ViewRenderer =
  createToken<Renderer<Component<GreetingProps>, [GreetingProps]>>("view-renderer");

@Module()
@UseRenderer({ token: ViewRenderer, adapter: jsxRenderer() })
class ViewsModule {}
```

Resolve `ViewRenderer` with `serviceKey` in a service owned by the module.
The JSX adapter takes a component with its props; see
[@efkit/renderer-jsx](../renderer-jsx/README.md).

Register an adapter definition only once in an application. To select an
already registered adapter, pass its token instead of its definition.
