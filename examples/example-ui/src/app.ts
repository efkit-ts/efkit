import { Module } from "@efkit/core";
import { UseHttp } from "@efkit/http";
import { UseUi } from "@efkit/ui-platform";
import { files } from "virtual:efkit/assets";
import { CounterPage } from "./modules/counter/presentation/pages/counter.pages.js";
import { DashboardPage } from "./modules/dashboard/presentation/pages/dashboard.pages.js";
import { AppLayout } from "./modules/site/presentation/layouts/app.layouts.js";
import { HomeLayout } from "./modules/site/presentation/layouts/home.layouts.js";
import { HomePage } from "./modules/site/presentation/pages/home.pages.js";
import { UsersLayout } from "./modules/users/presentation/layouts/users.layouts.js";
import { UsersPage } from "./modules/users/presentation/pages/users.pages.js";

/** The routes, flat: pages and layouts are matched by path, and slots come with their host. */
@Module()
// The built browser files, served by the application itself; absent while Vite serves them.
@UseHttp({ handlers: [] }, { static: files })
@UseUi({
  path: "/",
  routes: [AppLayout, HomeLayout, UsersLayout, HomePage, UsersPage, DashboardPage, CounterPage],
})
export class AppModule {}
