---
title: Pages and layouts
description: Declare routes and compose pages with path-based layouts.
---

A page answers a URL. A layout wraps pages whose declared routes are under
its path. Both are plain handler classes that a module mounts with `@UseUi`;
neither needs to import the other.

## Create a page

Pair a component with a path using `@Page`:

```ts
import { Page } from "@efkit/ui-platform";
import { Home } from "./home.tsrx";

@Page(Home, "/")
export class HomePage {}
```

`@Page` marks the class as a page handler. Its optional `handle()` can give the
component data; see [Data and services](/ui/data-and-services/). Mount the page
in a module with `@UseUi`:

```ts
import { Module } from "@efkit/core";
import { UseUi } from "@efkit/ui-platform";
import { HomePage } from "./home-page.js";

@Module()
@UseUi("/", { routes: [HomePage] })
export class SiteModule {}
```

`@UseUi` creates HTTP GET handlers for the module's pages. The root module
imports the module with `@UseModule(SiteModule)`. Routes that do not match
continue through normal HTTP routing and can produce a 404.

## Route parameters

Page paths are HTTP route patterns, relative to the module's
[prefix](#mount-under-a-prefix); the examples here use the prefix `/`:

| Declaration   | Example                | Use                          |
| ------------- | ---------------------- | ---------------------------- |
| `/users`      | `/users`               | A fixed page.                |
| `/users/:id`  | `/users/2`             | A required named parameter.  |
| `/users/:id?` | `/users` or `/users/2` | An optional named parameter. |

Use the matched `params` in the page's `handle()` or component. Route values are
strings; when an optional parameter is absent, its key is absent. Do not
assume an incoming parameter is a valid database identifier without
validating it for your application.

For a list with a detail, the list lists a slot name and the detail page fills it.
Both are mounted by a module whose prefix is `/users`:

```ts
@Page(UserDetail, { path: "/:id", asSlot: "details" })
class UserDetailPage {
  declare static slot: () => string;
}

@Page(UsersList, { path: "/", slots: [UserDetailPage.slot()] })
class UsersPage {}
```

A URL matches one page. `/users/2` matches `UserDetailPage`, which renders as
the `details` slot of `UsersPage`, so the list stays.
[Slots](/ui/slots/) builds the complete example.

<div data-llms-full-only>

## Typed params and query with a Route

A path gives strings. To receive numbers, enums or defaults, declare the page
with an `effect/ui` `Route`, which pairs a path template with the Schemas of
its params and query:

```ts
import { Effect, Schema } from "effect";
import { Route } from "effect/ui";

export const DashboardRoute = Route.union({
  Dashboard: Route.make("/dashboard", {
    search: {
      range: Schema.Literals(["day", "week", "month"]).pipe(
        Schema.withDecodingDefaultKey(Effect.succeed("day" as const)),
      ),
    },
  }),
});

@Page(Dashboard, DashboardRoute.routes.Dashboard)
class DashboardPage {}
```

The page's `params` and `search`, in its component and in `handle()`, are what
the Schemas decode: here `search.range` is one of the three values, and `day`
when the query has none or has another value. A param its Schema cannot
decode, or a required query field that fails, is a page that does not exist:
the request answers 404 and the matching [error page](#error-pages) renders.
Type the component's props with `PageRouteProps<typeof DashboardRoute.routes.Dashboard>`.

Build links from the same union, so they are typed too:
`DashboardRoute.Dashboard.href({ search: { range: "week" } })`. The server
decodes, and the browser receives the decoded values in the page payload, so
params and query must be JSON values. A `Route` optional param is not
available (`:id?` is a path pattern); declare the optional variant as a
second route. A page declared with a `Route` carries the route's own path, so
its module's prefix is `/`. Importing `Route` and `Schema` adds them to the
browser bundle (about 54 kB, 18 kB gzip).

</div>

## Wrap pages in a layout

A layout component receives `children`, the page or the next layout inside
it. For example, a Ripple shell:

```ts
import type { LayoutProps } from "@efkit/ui-platform";

export function AppShell({ children }: LayoutProps) @{
  <div>
    <header><a href="/">My application</a></header>
    <main>{children}</main>
  </div>
}
```

Declare the layout and list it in a module's `@UseUi`. A layout's path is relative
to that module's prefix, so `/` under the prefix `/users` is `/users`:

```ts
// site.module.ts, prefix "/"
@Layout(AppShell, "/")
class AppLayout {}

@Module()
@UseUi("/", { routes: [AppLayout, HomePage] })
class SiteModule {}

// users.module.ts, prefix "/users"
@Layout(UsersShell, "/")
class UsersLayout {}

@Module()
@UseUi("/users", { routes: [UsersLayout, UsersPage] })
class UsersModule {}
```

The classes and components in this fragment are the ones declared in your
application. Import `Layout` from `@efkit/ui-platform` and `Module` from
`@efkit/core`, as in the [example application](https://github.com/efkit-ts/efkit/tree/main/examples/example-ui).

For `/users`, the result is:

```text
AppShell (/)
└── UsersShell (/users)
    └── UsersList (/users)
```

Layouts are selected using the **declared page route**, not a dynamically
constructed component tree, and across modules: `AppLayout` wraps the pages of
`UsersModule` too. Prefix matching uses path-segment boundaries:
`/users` wraps `/users/2`, not `/users-old`. Paths for layouts are static;
they cannot contain route parameters.

## What a layout loads, and when

A layout stays mounted while the pages under it change, with its state. Its
`handle()` runs for each request, so a navigation shows what the server holds now.
When its data changed, the layout follows the new data in place: the part of the
component that reads `data` updates, and its state stays.

`handle()` is what the route needs, delivered in one round trip. Data that is
costly and rarely changes belongs behind a [server action](/ui/server-and-browser/#server-actions)
that the layout's component calls: a layout that stays mounted keeps its
component, so the call is made when the layout is first rendered, and not for the
navigations after it. A layout is not a guard: a page checks what it needs itself.

<div data-llms-full-only>

## Exact layouts

Use `exact: true` when a shell belongs only to a page at that path:

```ts
@Layout(AppShell, "/")
class AppLayout {}

@Layout(HomeHero, { path: "/", exact: true })
class HomeLayout {}
```

List `AppLayout` before `HomeLayout` in `routes`. The home page renders
inside both; a `/users` page renders inside `AppLayout` but not `HomeLayout`.
For an exact layout at `/users`, a page declared as `/users/:id?` still
matches, because removing the trailing optional parameter leaves `/users`.

Layouts at shorter paths wrap longer paths. When two layouts have the same
path, their order in `routes` determines their nesting; two layouts with the
same path and the same `exact` are rejected at startup.

</div>

## Mount under a prefix

`@UseUi(prefix, { routes, actions? })` goes on every module that owns pages.
`prefix` is a string starting with `/`. It is the module's HTTP
`server.url`, and the paths of its pages and layouts are relative to it:

```ts
@Page(Settings, "/settings")
class SettingsPage {}

@Module()
@UseUi("/admin", { routes: [SettingsPage] })
class AdminModule {}
```

`SettingsPage` is served at `/admin/settings`; a page declared `/` under
`/admin` is `/admin`. The root module imports each module with `@UseModule`.
When `routes` is a glob or a RegExp, `prefix` is a string literal, so the
plugin can write the route types with the prefix joined to each path.

Pass the page, layout and slot handlers as an array, or let the plugin find them.

## Find the routes by their folders

`routes` takes a glob string or a regular expression instead of a list, so
adding a page is adding a file:

```ts
// A glob, read as Vite reads `import.meta.glob`: relative to the file that holds the
// call, or from the project root with a leading `/`.
@UseUi("/", { routes: "./{pages,layouts,slots}/*.ts" })

// A RegExp, tested against each file's path from the project root.
@UseUi("/users", { routes: /\/modules\/users\/(pages|layouts)\/[^/]+\.ts$/ })

// A `new RegExp("...")` with literal arguments works the same.
```

A glob may start with an alias such as `@modules`. A RegExp only ever finds
scripts of the application, and leaves out what git ignores: the `.gitignore` at
the root, which starts from `node_modules`, `dist`, `build`, `out`, `coverage` and
`.git` whether or not the project lists them, and any `.gitignore` in a folder,
which judges its own folder. It also leaves out dot folders and files, test
folders, declarations, test, spec and config files (`*.d.ts`, `*.test.ts`,
`vite.config.ts`), files that are not code (`.env`, keys, JSON), and the root
module and the server entry.

Every class a matching file exports that is marked `@Page`, `@Layout` or `@Slot`
is taken, and the rest of its exports are ignored. The plugin resolves the files
when it builds and when `vite` serves, in the server and in the browser; in
`vite`, adding or removing a file is enough. The same option takes handler
classes or the namespaces of files, as in `routes: [pages]` with
`import * as pages from "./pages"`. A glob or a RegExp needs the Vite plugin: the
rest of the application, such as a unit test, sees the list it produced, or the
plugin in its test configuration.

## Error pages

Declare an error page on the application's root module. The declaration registers
the error handler that answers for every module's failures; the root needs no
`@UseUi`. A page answers a status, a class of statuses, an error class, or
any failure:

```ts
@Module()
@UseModule(SiteModule)
@ErrorPage(NotFound, 404)
@ErrorPage(ServerError, "5xx")
@ErrorPage(Unexpected)
export class AppModule {}
```

The most specific declaration wins: a status, then an error class, then a
`"4xx"`/`"5xx"` range, then a catch-all; source order breaks ties. The
component receives a page's usual props and the `status` it is written with.
It renders inside the layouts whose path prefixes the request, and hydrates
like any page. A declaration that matches by error class takes its status from
the failure, or from `{ status }` in the third argument.

Only a request that accepts `text/html` gets an error page; other requests,
and server-action calls, keep the plain error response.

<div data-llms-full-only>

## Add APIs

Pages use the HTTP capability rather than a separate listener. Register
ordinary HTTP handlers through `@UseHttp` in your application as well; the
host supplies one HTTP server. See [HTTP](/capabilities/http/) for routes,
validation, middleware, and error handling.

</div>
