---
title: Troubleshooting
description: Messages and symptoms you may meet in an Efkit UI application, and what causes them.
---

## `efkit() runs the application in a child process: use a vite.config file`

In development the plugin starts the application in a child process that loads
your Vite configuration again. Put the plugin in `vite.config.ts` instead of
passing it to Vite's JavaScript API inline.

## The first load shows `504 (Outdated Optimize Dep)` in the console

Vite pre-bundles dependencies when the browser first asks for them and
reloads when it finds more. The page works after the reload. Later starts use
the cache in `node_modules/.vite`.

## The page is blank, or `ReferenceError: x is not defined` while rendering

A component that renders `<html>` or `<body>` gets them written where it
renders: Ripple does not turn them into a document, and React renders the
document itself. Efkit writes the document, with the browser's script and
stylesheets in its head; a layout writes only its own head markup, as in
[Vite and assets](/ui/vite/#the-document-and-its-assets).

## `The page has no #root element to mount into`

The browser entry hydrates the element the server rendered. The page was not
rendered by Efkit UI, or the host's `target` names another element
(`RippleBrowser.layer({ target })`, `ReactBrowser.layer({ target })`,
`LitBrowser.layer({ target })`).

## `UseUi prefix must start with /`

Every `@UseUi` takes the module's prefix first: `@UseUi("/", { routes })`, or
`@UseUi("/users", { routes })`. A page's path is relative to it.

## `UseUi routes given as a glob or a RegExp need the Vite plugin`

A glob or a `RegExp` in `routes` is replaced by the plugin with the files it
finds. Run the code through `efkit()`, or list the handler classes or the
namespaces of files in `routes`, as a unit test does.

## `... is declared with a Route, which a @UseUi under /users cannot prefix`

A page declared with an `effect/ui` `Route` carries the route's own path, so its
module's prefix is `/`. Mount it from a module with `@UseUi("/", { routes })`.

## `Server function call failed with status 404`

A call of `useDispatcher` rejects with the server's error or the response's
status. `404` is a call that names no page, `403` a request from another origin,
and an error status is an input the action's Schema did not accept, a handler that
failed, or an action no module lists
(`No dispatcher handler registered for users.find`). A handler class needs
`@Action(FindUser)`, where `FindUser` is a class made with `Schema.TaggedClass`,
and its module needs the class in `@UseUi`'s `actions`.

## `useDispatcher needs the Vite plugin`

`useDispatcher(Action)` only works in a component that the Vite plugin compiled:
add `efkit({ renderer: ripple() })`, `react()` or `lit()` to `vite.config.ts`,
and import `useDispatcher` from the renderer's package:
`@efkit/ui-platform-ripple` (or its `/hydration` entry),
`@efkit/ui-platform-react/hydration` or `@efkit/ui-platform-lit/hydration`.

## `refresh() is for a server action, called while it runs`

`refresh()` marks the answer of the action that is running from its Effect
context, so call it inside an `@Action` handler's `handle()`, synchronously or in
a generator/Effect step. It is not available from a component, a page handler, a
detached callback, or after an `await` in a plain async handler. For work that
settles before `refresh()`, use a generator handler: `yield` the Promise or
`yield*` the Effect so `refresh()` runs in the action's Effect.

## `Cannot find module 'virtual:efkit/assets'` from TypeScript

Declare the module in an `env.d.ts`, as the
[get started](/ui/getting-started/#create-an-application-by-hand) guide shows.
Under Vitest, alias it to a stand-in as the [recipe](/ui/recipes/#test-a-page-without-a-socket) says.

## `Module "node:..." has been externalized for browser compatibility`

A module reachable from the root module imports server-only code. The browser
bundle contains what the root module imports, minus the `handle()` of every class
marked `@Page`, `@Layout`, `@Slot` or `@Action` and the imports only those bodies
used. Read server-only code from a `handle()`, and from a component call a
[server action](/ui/server-and-browser/#server-actions). A component or
another module that imports a service directly keeps it in the bundle. If the
code is only used by a decorator from another server-only package, list the
package in the plugin's `serverOnly` option.

## A rebuilt application shows old assets, or `404` for a script

The browser kept an old document. Efkit does not set `Cache-Control` on pages;
reload without the cache, or set it with middleware for your deployment.

## Styles are missing after a build

Linked styles come from the `styles` option and, on Ripple, from components'
`<style>` blocks. A global stylesheet that is not listed in `styles` is not in
the page; list the Tailwind entry there and add Tailwind's Vite plugin.
