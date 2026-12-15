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

Ripple 0.6.1 does not render `<html>` or `<body>` from a component, and its
template control flow, such as `@for`, does not work inside `<head>`. Efkit
writes the outer document; put the asset tags in `<head>` with
`<Fragment innerHTML={head} />`, as in
[Vite and assets](/ui/vite/#the-document-and-its-assets).

## `The page has no #root element to mount into`

The browser entry hydrates the element the server rendered. The page was not
rendered by Efkit UI, or `RippleBrowser.layer({ target })` names another element.

## A click on an action returns `RPC function not found`

The server could not find the function for that page. Check that:

- the file's first statement is `"use server"` and its name ends in `.action.ts`
  or `.actions.ts`;
- the page the browser is on is one `@UseUi` lists, because an action runs in
  the page's module scope;
- the server was restarted after you added the file (`vite` does it for you).

## `starts with "use server" and must be named *.action.ts or *.actions.ts`

The plugin finds action modules by name. Rename the file, or remove the
directive if it is not an action.

## `a "use server" module exports named functions only`

An action module cannot have a default export, `export *`, or a re-export,
because the browser needs one call per name. Export each function by name.

## `Cannot find module 'virtual:efkit/assets'` from TypeScript

Declare the module in an `env.d.ts`, as the
[get started](/ui/getting-started/#create-an-application-by-hand) guide shows.
Under Vitest, alias it to a stand-in as the [recipe](/ui/recipes/#test-a-page-without-a-socket) says.

## `Module "node:..." has been externalized for browser compatibility`

A module reachable from the root module imports server-only code. The browser
bundle contains what the root module imports, so move that code behind a
[server action](/ui/server-and-browser/#server-actions): the build replaces an
action module with calls, and its imports stay on the server. If the code is
only used by a decorator from another server-only package, list the package in
the plugin's `serverOnly` option.

## A rebuilt application shows old assets, or `404` for a script

The browser kept an old document. Efkit does not set `Cache-Control` on pages;
reload without the cache, or set it with middleware for your deployment.

## Styles are missing after a build

Linked styles come from the `styles` option and from components'
`<style>` blocks. A global stylesheet that is not listed in `styles` is not in
the page; list the Tailwind entry there and add Tailwind's Vite plugin.
