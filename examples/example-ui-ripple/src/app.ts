import { Module, UseModule } from "@efkit/core";
import { UseHttp } from "@efkit/http";
import { ErrorPage } from "@efkit/ui-platform";
import { NotFound } from "@shared/components/not-found.tsrx";
import { ServerError } from "@shared/components/server-error.tsrx";
import { files } from "virtual:efkit/assets";
import { CounterModule } from "./modules/counter/counter.module.js";
import { DashboardModule } from "./modules/dashboard/dashboard.module.js";
import { SiteModule } from "./modules/site/site.module.js";
import { UsersModule } from "./modules/users/users.module.js";

/** Composition only: each module mounts its own pages, layouts and slots; the error pages are the application's. */
@Module()
@UseModule(SiteModule)
@UseModule(UsersModule)
@UseModule(CounterModule)
@UseModule(DashboardModule)
// The built browser files, served by the application itself; absent while Vite serves them.
@UseHttp({ handlers: [] }, { static: files })
@ErrorPage(NotFound, 404)
@ErrorPage(ServerError, "5xx")
export class AppModule {}
