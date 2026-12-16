---
title: Pages and layouts
description: Declare routes and compose pages with path-based layouts.
---

A page answers a URL. A layout wraps pages whose declared routes are under
its path. Register both in `@UseUi`; neither needs to import the other.

## Create a page

Pair a component with an absolute path using `@Page`:

```ts
import { Page } from "@efkit/ui-platform";
import { Home } from "./home.tsrx";

@Page(Home, "/")
export class HomePage {}
```

`@Page` makes the class an Efkit module. Its optional `load()` can give the
component data; see [Data and services](/ui/data-and-services/). Add the page
module to the application:

```ts
import { Module } from "@efkit/core";
import { UseUi } from "@efkit/ui-platform";
import { HomePage } from "./home-page.js";

@Module()
@UseUi({ routes: [HomePage] })
export class AppModule {}
```

`@UseUi` creates HTTP GET handlers for its pages. Routes that do not match
continue through normal HTTP routing and can produce a 404.

## Route parameters

Page paths use absolute HTTP route patterns:

| Declaration   | Example                | Use                          |
| ------------- | ---------------------- | ---------------------------- |
| `/users`      | `/users`               | A fixed page.                |
| `/users/:id`  | `/users/2`             | A required named parameter.  |
| `/users/:id?` | `/users` or `/users/2` | An optional named parameter. |

Use the matched `params` in the page's `load()` or component. Route values are
strings; when an optional parameter is absent, its key is absent. Do not
assume an incoming parameter is a valid database identifier without
validating it for your application.

For a list with an optional detail:

```ts
@Page(UsersList, { path: "/users/:id?", slots: [UserDetailSlot] })
class UsersPage {}
```

`/users` and `/users/2` use the same page. The slot belongs to that page and
does not add another route. [Slots](/ui/slots/) builds the complete example.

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

The page's `params` and `search`, in its component and in `load()`, are what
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
second route. Importing `Route` and `Schema` adds them to the browser bundle
(about 54 kB, 18 kB gzip).

## Wrap pages in a layout

A layout component receives `children`, the page or the next layout inside
it. For example, a Ripple shell:

```ts
export function AppShell({ children }) @{
  <div>
    <header><a href="/">My application</a></header>
    <main>{children}</main>
  </div>
}
```

Declare the layout and list it alongside the pages:

```ts
@Layout(AppShell, "/")
class AppLayout {}

@Layout(UsersShell, "/users")
class UsersLayout {}

@Module()
@UseUi({ routes: [AppLayout, UsersLayout, HomePage, UsersPage] })
class AppModule {}
```

The class and components in this fragment are the ones declared in your
application. Import `Layout` from `@efkit/ui-platform` and `Module` from
`@efkit/core`, as in the [example application](https://github.com/efkit-ts/efkit/tree/main/examples/example-ui).

For `/users/2`, the result is:

```text
AppShell (/)
└── UsersShell (/users)
    └── UsersList (/users/:id?)
```

Layouts are selected using the **declared page route**, not a dynamically
constructed component tree. Prefix matching uses path-segment boundaries:
`/users` wraps `/users/2`, not `/users-old`. Paths for layouts are static;
they cannot contain route parameters.

## What a layout loads, and when

A layout stays mounted while the pages under it change, with its state. Its
`load()` runs for each request by default, so a navigation shows what the server
holds now. The layout begins again, with everything inside it, when its own data
changed or when it is given other slots; a slot whose data changed shows the new
data in place, and the layout around it stays.

A layout whose data is costly and rarely changes can load once:

```ts
@Layout(AppShell, { path: "/", reload: "once" })
class AppLayout {}
```

The layout and its slots then load when the browser first gets the layout and
for `router.refresh()`. A navigation that keeps the layout mounted does not
load it, so its data is what it was and `parents` is `undefined` for it in the
`load()` of the pages inside it. A layout is not a guard: a page checks what it
needs itself, because a page can be requested without the layout loading.

## Exact layouts

Use `exact: true` when a shell belongs only to a page at that path:

```ts
@Layout(AppShell, "/")
class AppLayout {}

@Layout(HomeHero, { path: "/", exact: true })
class HomeLayout {}
```

Register `AppLayout` before `HomeLayout` in `routes`. The home page renders
inside both; a `/users` page renders inside `AppLayout` but not `HomeLayout`.
For an exact layout at `/users`, a page declared as `/users/:id?` still
matches, because removing the trailing optional parameter leaves `/users`.

Layouts at shorter paths wrap longer paths. When two layouts have the same
path, their order in `routes` determines their nesting.

## Mount under a path

`@UseUi({ path, routes })` can constrain a group of pages to a mount path:

```ts
@Page(Settings, "/admin/settings")
class SettingsPage {}

@Module()
@UseUi({ path: "/admin", routes: [SettingsPage] })
class AppModule {}
```

The page declares the full `/admin/settings` route; `path` is not prepended
to it. A page outside the mount path is rejected. When `path` is omitted it
defaults to `/`.

Pass the page and layout modules as an array, or let the plugin find them.

## Find the routes by their folders

`routes` takes a glob string or a regular expression instead of a list, so
adding a page is adding a file:

```ts
// A glob, read as Vite reads `import.meta.glob`: relative to this file, or from
// the project root with a leading `/`.
@UseUi({ routes: "@modules/*/{pages,layouts}/*.ts" })

// A RegExp, tested against each file's path from the project root.
@UseUi({ routes: /\/modules\/[^/]+\/(pages|layouts)\/[^/]+\.ts$/ })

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

Every module a matching file exports that is marked `@Page` or `@Layout` is
taken, and the rest of its exports are ignored. The plugin resolves the files
when it builds and when `vite` serves, in the server and in the browser; in
`vite`, adding or removing a file is enough. The same option takes modules or
the namespaces of files, as in `routes: [pages]` with
`import * as pages from "./pages"`. A glob or a RegExp needs the Vite plugin: the
rest of the application, such as a unit test, sees the list it produced, or the
plugin in its test configuration.

## Error pages

Declare an error page on the class that carries `@UseUi`. A page answers a
status, a class of statuses, an error class, or any failure:

```ts
@UseUi({ routes: [HomePage] })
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

## Add APIs

Pages use the HTTP capability rather than a separate listener. Register
ordinary HTTP handlers through `@UseHttp` in your application as well; the
host supplies one HTTP server. See [HTTP](/capabilities/http/) for routes,
validation, middleware, and error handling.
