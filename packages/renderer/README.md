# @efkit/renderer

`Renderer<Input, Args>` describes `render` and `renderEmail` methods that
return HTML as a Promise. `Args` is an optional tuple of additional arguments,
such as component props.
`UseRenderer` registers a selected adapter under an application-owned token.
The adapter can be a token already provided by the module, or an adapter
definition containing its provider.

```ts
import type { Renderer } from "@efkit/renderer";
import type { ReactElement } from "react";
import { createToken, Module } from "@efkit/core";
import { UseRenderer } from "@efkit/renderer";
import { reactRenderer } from "@efkit/renderer-react";

const ViewRenderer = createToken<Renderer<ReactElement>>("view-renderer");

@Module()
@UseRenderer({ token: ViewRenderer, adapter: reactRenderer() })
class ViewsModule {}
```

Resolve `ViewRenderer` with `serviceKey` in a service owned by the module.
The React adapter also supports component-and-props and email rendering; see
[@efkit/renderer-react](../renderer-react/README.md).

Register an adapter definition only once in an application. To select an
already registered adapter, pass its token instead of its definition.
