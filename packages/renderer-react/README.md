# @efkit/renderer-react

`ReactRenderer` renders React elements or components with props. `render`
returns React server HTML for HTTP, and `renderEmail` uses React Email's
renderer to produce email HTML. Both return `Promise<string>` and propagate
rendering errors. Rendering does not send email.

```ts
import { Module, UseLayer, serviceKey } from "@efkit/core";
import { ReactRenderer } from "@efkit/renderer-react";
import { createElement } from "react";

function Greeting({ name }: { name: string }) {
  return createElement("p", null, `Hello ${name}`);
}

class Views {
  *greeting(name: string) {
    const renderer = yield* serviceKey(ReactRenderer);
    return renderer.render(Greeting, { name });
  }
}

@Module()
@UseLayer(ReactRenderer)
@UseLayer(Views)
class ViewsModule {}
```

Plain rendering is the default. React escapes text and attributes, but raw HTML
passed through `dangerouslySetInnerHTML` must be trusted. HTTP rendering uses
React's `renderToStaticMarkup`, which renders a Suspense fallback immediately
instead of waiting for suspended components.

`UseReactRenderer` registers the same service with options. For sanitization,
provide a DOMPurify-supported window and an optional DOMPurify policy:

```ts
import type { WindowLike } from "dompurify";
import { Module, serviceKey, UseLayer } from "@efkit/core";
import { UseReactRenderer } from "@efkit/renderer-react";
import { JSDOM } from "jsdom";

class ViewSettings {
  readonly allowedTags = ["p", "b"];
}

const window = new JSDOM("").window as unknown as WindowLike;

@Module()
@UseLayer(ViewSettings)
@UseReactRenderer(function* () {
  const settings = yield* serviceKey(ViewSettings);
  return {
    render: { identifierPrefix: "views-" },
    sanitize: { window, policy: { ALLOWED_TAGS: settings.allowedTags } },
  };
})
class SanitizedViewsModule {}
```

Install `dompurify` and a supported DOM implementation such as `jsdom` in the
host for this configuration, and follow that DOM implementation's Node version
requirements. Keep the DOM implementation and DOMPurify up to date; unsafe
policies or modification of HTML after sanitization can undermine protection.
The supplied window is owned by the host. DOMPurify runs after rendering in
both methods. Email sanitization defaults to retaining document elements;
`WHOLE_DOCUMENT` in the policy can override this. Its policy controls the
output, and the result is always a string. DOMPurify does not retain the
React Email doctype when sanitizing.

`reactRenderer(options)` returns an adapter definition for `UseRenderer` from
`@efkit/renderer`. Its options, like those of `UseReactRenderer`, may be a
value or a generator resolved when the provider is acquired in the declaring
module's scope.
