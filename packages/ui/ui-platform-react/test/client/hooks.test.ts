import type { ErrorPageProps, LayoutProps, PageProps } from "@efkit/ui-platform-react";
import type { ReactNode } from "react";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, expectTypeOf, it } from "vitest";
import { useDispatcher } from "../../src/client/use-dispatcher.js";
import { useServerAction } from "../../src/client/use-server-action.js";
import { Bump } from "../fixtures/bump.action";

describe("the call hooks outside the tree", () => {
  it("refuse a component the runtime did not render, which has no environment to run in", () => {
    const Call = () => {
      useDispatcher(Bump, () => 1);
      return null;
    };
    const Write = () => {
      useServerAction(() => 1);
      return null;
    };
    expect(() => renderToString(createElement(Call))).toThrow(
      "useDispatcher reads the environment of its page's module",
    );
    expect(() => renderToString(createElement(Write))).toThrow(
      "useServerAction reads the environment of its page's module",
    );
  });
});

describe("the props types of the React runtime", () => {
  it("give children and slots as React nodes", () => {
    expectTypeOf<LayoutProps["children"]>().toEqualTypeOf<ReactNode>();
    expectTypeOf<LayoutProps<unknown, "Note">["slots"]>().toEqualTypeOf<{
      readonly Note: ReactNode;
    }>();
    expectTypeOf<PageProps<number, "detail">["data"]>().toEqualTypeOf<number>();
    expectTypeOf<PageProps<number, "detail">["slots"]>().toEqualTypeOf<{
      readonly detail: ReactNode;
    }>();
    expectTypeOf<PageProps["slots"]>().toEqualTypeOf<{}>();
    expectTypeOf<ErrorPageProps["status"]>().toEqualTypeOf<number>();
  });
});
