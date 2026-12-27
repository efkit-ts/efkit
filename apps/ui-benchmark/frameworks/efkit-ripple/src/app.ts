import { Module } from "@efkit/core";
import { UseHttp } from "@efkit/http";
import { ErrorPage, UseUi } from "@efkit/ui-platform";
import { files } from "virtual:efkit/assets";
import { NotFoundPage, ServerErrorPage } from "./components/error-pages.tsrx";
import { IncrementAction, LateAction } from "./handlers.js";
import {
  ActionPageHandler,
  AppLayoutHandler,
  ErrorTriggerPageHandler,
  HomePageHandler,
  StreamPageHandler,
  UserDetailPageHandler,
  UsersLayoutHandler,
  UsersPageHandler,
} from "./handlers.js";

@Module()
@UseUi("/", {
  routes: [
    AppLayoutHandler,
    UsersLayoutHandler,
    HomePageHandler,
    UsersPageHandler,
    UserDetailPageHandler,
    StreamPageHandler,
    ActionPageHandler,
    ErrorTriggerPageHandler,
  ],
  actions: [LateAction, IncrementAction],
})
@UseHttp({ handlers: [] }, { static: files })
@ErrorPage(NotFoundPage, 404)
@ErrorPage(ServerErrorPage)
export class AppModule {}
