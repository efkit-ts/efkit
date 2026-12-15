import { Module } from "@efkit/core";
import { UseUi } from "@efkit/ui-platform";
import { DashboardPage } from "./modules/dashboard/presentation/pages/dashboard.pages.js";
import { AppLayout } from "./modules/site/presentation/layouts/app.layouts.js";
import { HomeLayout } from "./modules/site/presentation/layouts/home.layouts.js";
import { HomePage } from "./modules/site/presentation/pages/home.pages.js";
import { UsersLayout } from "./modules/users/presentation/layouts/users.layouts.js";
import { UsersPage } from "./modules/users/presentation/pages/users.pages.js";

/** The routes, flat: pages and layouts are matched by path, and slots come with their host. */
@Module()
@UseUi({
  path: "/",
  routes: [AppLayout, HomeLayout, UsersLayout, HomePage, UsersPage, DashboardPage],
})
export class AppModule {}
