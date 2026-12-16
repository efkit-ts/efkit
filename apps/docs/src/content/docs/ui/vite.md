---
title: Vite and assets
description: Run, build, and style an Efkit UI application with the @efkit/vite plugin.
---

`@efkit/vite` is the Vite plugin of an Efkit UI application. You start the
application with `vite`, build it with `vite build`, and write no server
script of your own.

```ts
import { ripple } from "@efkit/ui-platform-ripple/vite";
import { efkit } from "@efkit/vite";
import { defineConfig } from "vite";

export default defineConfig({ plugins: [efkit({ renderer: ripple() })] });
```

The renderer is the package that compiles your components. `ripple()` from
`@efkit/ui-platform-ripple/vite` gives the plugin Ripple's compiler, the code
that mounts the application in the browser and the calls that stand in for
server actions; `@efkit/vite` itself names no renderer.

The generated browser entry imports `@effect/platform-browser`, so the application
depends on it; the scaffold adds it. `efkit()` returns the plugins that:

- compile the renderer's components (`.tsrx` for Ripple), for the server and
  for the browser;
- lower Efkit's decorators and service-key reads, as `pnpm build` does for
  Efkit's own packages;
- run `src/main.ts` in development and forward requests to it;
- generate the browser entry, the document's asset tags and the registry of
  server actions;
- build the browser bundle and then the server.

## Options

Every path is relative to the Vite root.

| Option        | Default         | Meaning                                                                                                                                                                                    |
| ------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `renderer`    | required        | The renderer's plugin set, such as `ripple()`.                                                                                                                                             |
| `main`        | `src/main.ts`   | The server entry that creates and runs the application.                                                                                                                                    |
| `app`         | `src/app.ts`    | The module that exports the root module, which the browser entry mounts.                                                                                                                   |
| `appExport`   | `AppModule`     | The root module's export name.                                                                                                                                                             |
| `client`      | generated       | Your own browser entry, when the generated one is not enough.                                                                                                                              |
| `serverOnly`  | none            | More packages whose decorators the browser build removes, beside the `@efkit/*` server packages.                                                                                           |
| `browserSafe` | none            | Packages whose decorators the browser build keeps, though it would remove them.                                                                                                            |
| `devtools`    | off             | Streams the browser runtime's spans and metrics to the Effect devtools while `vite` serves; see [the recipe](/ui/recipes/#watch-the-runtime-in-the-effect-devtools).                       |
| `routeTypes`  | `routes.gen.ts` | Where the declaration file that registers the pages' routes with the router is written, beside the root module; `false` writes none. See [the router](/ui/server-and-browser/#navigation). |
| `styles`      | none            | Global stylesheets, such as Tailwind's entry; see [styles](#styles-and-tailwind).                                                                                                          |

## Development

`vite` starts Vite's dev server, as it does for any application, and the
plugin starts your Efkit application in a child process on a free port.
Requests that Vite does not serve itself, which are the pages and your HTTP
routes, go to that process:

- **Browser code** is served by Vite, with hot module replacement. Editing a
  `.tsrx` component or a stylesheet updates the page in place.
- **Server code** runs in the child process. When a source file changes the
  plugin restarts that process, and the browser reloads once the page it
  would see is the new one.
- **WebSockets** your application serves, such as a `@UseWS` endpoint, are
  forwarded to the child process; only Vite's own hot-update channel stays
  with Vite.
- **`PORT`** is set by the plugin for the child process, so a `main.ts` that
  reads `process.env.PORT` needs no change. The address you open is Vite's.

Hot replacement exists only in development: a production build has no
hot-update code.

`efkit()` reads `vite.config.ts` in the child process too, so the
application needs a config file. Vite runs on Node, in development and for the
build. The built server runs on Node or Bun: `bun dist/server/main.js`.

## The document and its assets

Efkit writes the outer document: `<html>`, `<body>` and the element your
page renders into. A layout writes the `<head>`, because only you know its
title, meta tags and fonts. Ripple renders a `<head>` element in a component
into the document's head.

The plugin generates `virtual:efkit/assets`:

| Export  | In development                                 | In production                             |
| ------- | ---------------------------------------------- | ----------------------------------------- |
| `head`  | Tags for Vite's client, your styles, the entry | Tags for the built script and stylesheets |
| `files` | `undefined`                                    | The folder of built files, for `UseHttp`  |

Place `head` in the root layout:

```ts
import { Fragment } from "ripple";
import { head } from "virtual:efkit/assets";

export function AppShell({ children }) @{
  <>
    <head>
      <meta charset="utf-8" />
      <title>My site</title>
      <Fragment innerHTML={head} />
    </head>
    <main>{children}</main>
  </>
}
```

`Fragment innerHTML` writes the tags as they are. Ripple's template control
flow, such as `@for`, does not work inside `<head>`, which is why the tags
arrive as one string.

Serve the built files from the application with `static`:

```ts
@Module()
@UseHttp({ handlers: [] }, { static: files })
@UseUi({ routes: [AppLayout, HomePage] })
export class AppModule {}
```

In production `files` is `{ root, prefix: "/" }`, and Efkit's
[HTTP module](/capabilities/http/) serves the built assets and the contents of
`public/` from that folder, after your routes. Without a `static` setting
the application renders pages but nothing serves the script or the
stylesheet; put a CDN or a reverse proxy in front instead and give the
build's `base` option the CDN's address.

The `files` constant is the only thing the production build needs from the
file system. The server build reads the browser build's manifest when it is
built, so the hashed names are in the server's code.

## Build and run

```sh
vite build
node dist/server/main.js
```

`vite build` builds twice, in order:

1. The browser to `dist/client`: the generated entry, your styles, and a
   manifest.
2. The server to `dist/server/main.js`, from `main`, with the manifest's file
   names inside `virtual:efkit/assets`. `@efkit/*` packages are bundled in;
   `effect`, Ripple and other dependencies stay external and load from
   `node_modules`, so deploy `node_modules` or install production
   dependencies beside it.

`public/` is copied into `dist/client`.

## Styles and Tailwind

List global stylesheets in `styles`. Each is linked in the page's `<head>` and
imported by the browser entry, which is what makes hot replacement work:

```ts
import { ripple } from "@efkit/ui-platform-ripple/vite";
import { efkit } from "@efkit/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [efkit({ renderer: ripple(), styles: ["src/assets/styles.css"] }), tailwindcss()],
});
```

```css
@import "tailwindcss";
```

A preprocessor is a Vite plugin or Vite's own CSS option: Sass, PostCSS and
Tailwind work as they do in any Vite application, because the stylesheet goes
through Vite's pipeline in development and in the build. Ripple's scoped
`<style>` blocks inside components keep working beside them; they are
rendered into the page's head on the server and extracted into the build's
stylesheet for the browser.

## What the browser receives

The browser entry mounts the pages of the root module, so the browser bundle
contains the modules the root module imports: pages, layouts, slots, their
components and the providers those modules declare.

The browser build removes the server's wiring from them:

- a package with a browser entry is imported through it: `@efkit/ui-platform`
  and the renderer's package are their `./client` entries, whose `@UseUi` records
  the routes and serves nothing;
- a decorator imported from a server package, such as `@UseHttp(...)` from
  `@efkit/http`, is removed from your files, with the imports only it used, so the
  handlers behind it and what they import stay out of the bundle.

Packages say how they behave in the browser in the `efkit` field of their
`package.json`, which the plugin reads; no list of packages lives in the plugin:

```json
{
  "name": "@acme/ui-widgets",
  "efkit": { "browser": true, "pure": ["left-pad"] }
}
```

- `"browser": true` marks a package that runs in the browser as it is;
  `"browser": "./client"` names an entry the browser build imports instead of the
  main one, which is how `@efkit/ui-platform` is its `./client` entry.
- An `@efkit/*` package that does not say `browser` is a server package, so its
  decorators are removed from your files. `serverOnly` and `browserSafe` in the
  plugin's options decide the same for packages that are not Efkit's.
- `"pure"` names dependencies with no effect when nothing uses them, which the
  browser build then drops.

What is left is your pages and their imports, the Effect runtime, the renderer
and `@efkit/core`'s module graph. In the example this is 185 kB (59 kB gzip),
of which Effect is 58 kB: its core runtime only. Keep code that must stay on
the server, such as database clients, in a module that only `load()`, an
[action](/ui/server-and-browser/#server-actions) or a decorator from a
server-only package imports: the build replaces an action module with calls to
the server, and its imports never reach the browser.

## Assets and aliases

`@modules`, `@assets` and `@shared` resolve to the folders beside the root
module (`src/modules`, `src/assets`, `src/shared`), in every environment.
`src/assets` holds what an import names, and Vite loads it:

```ts
import intro from "@assets/img/intro.png"; // the path of the file, copied to the build
import "@assets/base.css"; // the stylesheet is written to the page's head
import Logo from "@assets/logo.svg"; // Ripple: the markup as a component, <Logo />
import text from "@assets/notes.txt?raw"; // the text
```

Efkit adds nothing to Vite's loading, so every other kind of file is a Vite
plugin in `vite.config.ts`, as in any Vite application: `?url`, `?raw`,
`?inline`, `?worker`, CSS, JSON and WebAssembly are Vite's own, and plugins such
as `vite-plugin-svgo` (optimizes SVG), `unplugin-icons` and `vite-plugin-wasm`
add more. No file is inlined as a data URL: each image or font is a file in
`dist/client`, and the import is its path. The one loader Efkit's renderer adds
is Ripple's: a plain `.svg` import is a component whose markup is the file's
`?raw` text, so an SVG plugin applies to it; write `?url` for its path.
Declare the types of the imports you use in `src/config/env.d.ts`.

## Types

TypeScript needs one declaration file for `.tsrx` imports and for the module the
plugin generates; the [get started](/ui/getting-started/) guide shows
`src/config/env.d.ts`, and the scaffold writes it.
