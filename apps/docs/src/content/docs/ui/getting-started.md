---
title: Get started
description: Run a first Efkit UI page and explore the example application.
---

This guide starts an Efkit UI application with one server-rendered page. It
uses Ripple, the currently supported renderer.

## Create an application

The Efkit CLI scaffolds a UI application. Use Node.js 24.11 or later in the
24.x line, or Node.js 26 or later (Vite runs on Node; with `--runtime bun` the built server runs on Bun), and pnpm
12.23.0:

```sh
pnpm dlx @efkit/create@alpha create --name my-site --ui ripple --runtime node --package-manager pnpm --install
cd my-site
pnpm dev
```

Open [http://localhost:5173/](http://localhost:5173/). `pnpm dev` runs
`vite`: the Vite dev server serves the browser's modules and hot updates, and
the Efkit application in `src/main.ts` serves the pages and your HTTP
routes behind it. Edit a component and the page updates in place; edit a
server file and the application restarts.

For production:

```sh
pnpm build   # vite build: the browser bundle, then the server in dist/server
pnpm start   # node dist/server/main.js (bun with --runtime bun); PORT chooses the port
```

The scaffold is described in [the project layout](#the-project-layout). The
rest of this page builds the same application by hand.

## Try the complete example

The [UI example](https://github.com/efkit-ts/efkit/tree/main/examples/example-ui)
has a home page, layouts, a list and detail slot, a dashboard, Tailwind, and
a counter whose button calls a server action. From the repository root:

```sh
pnpm install
pnpm example:ui
```

Open [http://localhost:5173/](http://localhost:5173/).

| URL                     | What to look for                                       |
| ----------------------- | ------------------------------------------------------ |
| `/`                     | An application shell, a home-only layout, a button.    |
| `/users`                | A user list inside a section layout.                   |
| `/users/2`              | The same list with a detail slot.                      |
| `/users/99`             | A detail slot that reports an unknown user.            |
| `/dashboard?range=week` | A component query and the page's query-string context. |
| `/counter`              | A button whose click is a server action on a service.  |

The footer is a slot of the root layout. Its visit counter comes from a
service shared across requests.

## The project layout

```text
public/                      files served as they are
src/
  main.ts                    the server entry: HTTP server, component runtime
  app.ts                     the root module: UseHttp, UseUi and its routes
  assets/                    files an import names: styles, images, icons
  shared/                    what several modules use: components, hooks, lib, contracts
  modules/<name>/
    <name>.module.ts         providers, when the module has any
    pages/ layouts/ slots/   route modules
    components/              .tsrx components
    services/ actions/       plain code: services, and "use server" modules
vite.config.ts               efkit() and any other Vite plugin
```

A module has one folder per kind and no folders inside them. The kinds written
for the renderer, which for Ripple are `components`, `pages`, `layouts`,
`slots`, `hooks`, `tracks` and `atoms`, may use the module's other kinds. The
rest, such as `services` and `actions`, can use Efkit and Effect but not the
renderer, so any renderer can wire them. `@efkit/config/oxlint/ripple` checks
this.

`@modules`, `@assets` and `@shared` are the application's own import aliases
for `src/modules`, `src/assets` and `src/shared` (the folders beside the root
module), so a file imports `@shared/components/button.tsrx` instead of climbing
out with `..`. The scaffold adds them to `tsconfig.json` as `paths` for the
editor; the plugin adds them to Vite. `shared` holds the kinds a module has,
under the same names (`components`, `hooks`, `lib`, `contracts`, ...); shared
code serves the modules and does not import one. Efkit finds nothing by folder
name except the files you list: the routes are
the page and layout modules `@UseUi` lists, and the plugin finds `main.ts`,
`app.ts` and the action modules by the conventions in
[Vite and assets](/ui/vite/).

## Create an application by hand

This is what the scaffold generates. Add the packages:

```sh
mkdir my-efkit-ui
cd my-efkit-ui
pnpm init
pnpm add @efkit/app@alpha @efkit/core@alpha @efkit/events@alpha @efkit/http@alpha \
  @efkit/ui-platform@alpha @efkit/ui-platform-ripple@alpha \
  @effect/platform-browser@4.2.0 @effect/platform-node@4.2.0 effect@4.2.0 ripple@0.6.1
pnpm add -D @efkit/compiler@alpha @efkit/config@alpha @efkit/vite@alpha \
  vite@8.3.8
```

Keep the `@efkit/*` packages on the same release. In `package.json`, set
`"type": "module"` and add the scripts:

```json
{
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "vite build",
    "start": "node dist/server/main.js"
  }
}
```

Add these fields to the manifest that `pnpm init` created; retain its
dependencies and other fields. Create `tsconfig.json`:

```json
{
  "extends": "@efkit/config/ts-config.app.json",
  "compilerOptions": {
    "paths": {
      "@modules/*": ["./src/modules/*"],
      "@assets/*": ["./src/assets/*"],
      "@shared/*": ["./src/shared/*"]
    }
  },
  "include": ["src/**/*.ts", "vite.config.ts"]
}
```

Create `src/config/env.d.ts` so TypeScript knows `.tsrx` imports, the files
`src/assets` holds and the module the plugin generates:

```ts
declare module "*.tsrx";

declare module "*.css";

// An SVG file is its markup as a component: `<Logo />` renders it.
declare module "*.svg" {
  const Embedded: () => void;
  export default Embedded;
}

// Any other file an import names is the path the page links it by.
declare module "*.png" {
  const path: string;
  export default path;
}

declare module "virtual:efkit/assets" {
  export const head: string;
  export const files: { readonly root: string; readonly prefix: string } | undefined;
}
```

### Configure Vite

Create `vite.config.ts`:

```ts
import { ripple } from "@efkit/ui-platform-ripple/vite";
import { efkit } from "@efkit/vite";
import { defineConfig } from "vite";

export default defineConfig({ plugins: [efkit({ renderer: ripple() })] });
```

`efkit()` compiles `.tsrx` components through the Ripple renderer, lowers Efkit's decorators, runs
`src/main.ts` in development, and builds the browser and the server.

### Write a component

Create `src/home.tsrx`:

```ts
export function Home() @{
  <main>
    <h1>Hello from Efkit UI</h1>
    <p>Your first page is running.</p>
  </main>
}
```

Ripple uses `.tsrx` files and the `@{ ... }` component body. Component markup
has one root; use a fragment (`<>...</>`) when the output needs multiple
siblings.

### Write the document

The page's `<head>` belongs to a layout, so you write the document you want.
Create `src/shell.tsrx`:

```ts
import { Fragment } from "ripple";
import { head } from "virtual:efkit/assets";

export function Shell({ children }) @{
  <>
    <head>
      <meta charset="utf-8" />
      <title>My site</title>
      <Fragment innerHTML={head} />
    </head>
    {children}
  </>
}
```

`virtual:efkit/assets` is generated by the plugin: `head` is the tags that
load the browser's script and stylesheets, whatever their names are in
development or in a build. Efkit writes the surrounding `<html>`, `<body>`
and the element your page renders into.

### Register the page

Create `src/app.ts`:

```ts
import { Module } from "@efkit/core";
import { UseHttp } from "@efkit/http";
import { Layout, Page, UseUi } from "@efkit/ui-platform";
import { files } from "virtual:efkit/assets";
import { Home } from "./home.tsrx";
import { Shell } from "./shell.tsrx";

@Layout(Shell, "/")
class ShellLayout {}

@Page(Home, "/")
class HomePage {}

@Module()
@UseHttp({ handlers: [] }, { static: files })
@UseUi({ routes: [ShellLayout, HomePage] })
export class AppModule {}
```

`@Page` associates the component with an absolute route and `@Layout` wraps
the pages below a path. `@UseUi` registers them with the application.
`files` is the folder of built browser files in production, which Efkit's
HTTP module then serves; in development Vite serves them and `files` is
undefined.

### Start the host

Create `src/main.ts`:

```ts
import { NodeHttpServer, NodeRuntime } from "@effect/platform-node";
import { createApplication } from "@efkit/app";
import { RippleUiPlatform } from "@efkit/ui-platform-ripple";
import { Effect } from "effect";
import { createServer } from "node:http";
import { AppModule } from "./app.js";

const port = Number(process.env.PORT ?? 3000);

NodeRuntime.runMain(
  createApplication(AppModule).pipe(
    Effect.provide([NodeHttpServer.layer(createServer, { port }), RippleUiPlatform.layer()]),
  ),
);
```

The host provides both the HTTP server and the component runtime. Efkit UI
does not choose a server for the application. During `vite`, `PORT` is
chosen by the plugin; in production it is yours.

```sh
pnpm dev
```

Open [http://localhost:5173/](http://localhost:5173/). You should see
“Hello from Efkit UI”. Stop with Ctrl+C. Continue with
[Vite and assets](/ui/vite/) and
[pages and layouts](/ui/pages-and-layouts/).
