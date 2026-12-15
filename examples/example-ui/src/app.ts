import { Module } from "@efkit/core";
import { UseHttp } from "@efkit/http";
import { ErrorPage, UseUi } from "@efkit/ui-platform";
import { files } from "virtual:efkit/assets";
import { CounterPage } from "./modules/counter/pages/counter.pages.js";
import { DashboardPage } from "./modules/dashboard/pages/dashboard.pages.js";
import { NotFound } from "./modules/site/components/not-found.tsrx";
import { ServerError } from "./modules/site/components/server-error.tsrx";
import { AppLayout } from "./modules/site/layouts/app.layouts.js";
import { HomeLayout } from "./modules/site/layouts/home.layouts.js";
import { HomePage } from "./modules/site/pages/home.pages.js";
import { UsersLayout } from "./modules/users/layouts/users.layouts.js";
import { UsersPage } from "./modules/users/pages/users.pages.js";

/** The routes, flat: pages and layouts are matched by path, and slots come with their host. */
@Module()
// The built browser files, served by the application itself; absent while Vite serves them.
@UseHttp({ handlers: [] }, { static: files })
@UseUi({
  path: "/",
  routes: [AppLayout, HomeLayout, UsersLayout, HomePage, UsersPage, DashboardPage, CounterPage],
})
@ErrorPage(NotFound, 404)
@ErrorPage(ServerError, "5xx")
export class AppModule {}
