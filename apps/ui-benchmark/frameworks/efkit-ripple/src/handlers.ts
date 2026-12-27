import type { EventContext } from "@efkit/events";
import type { ActionContext, LayoutHandler, PageHandler, PageInput } from "@efkit/ui-platform";
import { Action, Layout, Page } from "@efkit/ui-platform";
import { Effect } from "effect";
import type { BenchmarkUser } from "../../shared/data.js";
import { counter, filteredUsers, findUser, site, streamDelayMs } from "../../shared/data.js";
import { Increment, Late } from "./actions.js";
import { ActionPage } from "./components/action-page.tsrx";
import { AppLayout } from "./components/app-layout.tsrx";
import { ErrorTrigger } from "./components/error-pages.tsrx";
import { HomePage } from "./components/home-page.tsrx";
import { StreamPage } from "./components/stream-page.tsrx";
import { UserDetailPage } from "./components/user-detail-page.tsrx";
import { UsersLayout } from "./components/users-layout.tsrx";
import { UsersPage } from "./components/users-page.tsrx";

@Layout(AppLayout, "/")
export class AppLayoutHandler implements LayoutHandler<string> {
  handle() {
    return site.name;
  }
}

@Layout(UsersLayout, "/users")
export class UsersLayoutHandler implements LayoutHandler<string> {
  handle() {
    return "Users";
  }
}

@Page(HomePage, "/")
export class HomePageHandler implements PageHandler<number> {
  handle() {
    return site.visitors;
  }
}

@Page(UsersPage, "/users")
export class UsersPageHandler implements PageHandler<readonly BenchmarkUser[]> {
  handle({ input }: EventContext<PageInput>) {
    const filter = new URL(input.request.url).searchParams.get("filter");
    return filteredUsers(filter);
  }
}

@Page(UserDetailPage, "/users/:id")
export class UserDetailPageHandler implements PageHandler<BenchmarkUser | null> {
  handle({ input }: EventContext<PageInput>) {
    return findUser(input.params.id) ?? null;
  }
}

@Page(StreamPage, "/stream")
export class StreamPageHandler {}

@Page(ActionPage, "/action")
export class ActionPageHandler implements PageHandler<number> {
  handle() {
    return counter.value;
  }
}

@Page(ErrorTrigger, "/error")
export class ErrorTriggerPageHandler implements PageHandler<never> {
  handle(): never {
    throw new Error("benchmark failure");
  }
}

@Action(Late)
export class LateAction {
  *handle(_context: ActionContext<typeof Late>) {
    yield* Effect.sleep(streamDelayMs);
    return "ready";
  }
}

@Action(Increment)
export class IncrementAction {
  handle(_context: ActionContext<typeof Increment>) {
    counter.value += 1;
    return counter.value;
  }
}
