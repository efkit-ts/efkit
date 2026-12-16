import { describe, expect, it } from "vitest";
import { href } from "../src/router/index.js";

describe("href", () => {
  it("fills the parameters of a path and appends the query and the fragment", () => {
    expect(href("/")).toBe("/");
    expect(href("/users/:id", { id: 7 })).toBe("/users/7");
    expect(href("/users/:id/posts/:post", { id: "ada", post: 3 })).toBe("/users/ada/posts/3");
    expect(
      href("/users", undefined, {
        query: { tab: "posts", tag: ["a", "b c"], skip: undefined },
        hash: "top",
      }),
    ).toBe("/users?tab=posts&tag=a&tag=b+c#top");
  });

  it("encodes a parameter, and a wildcard segment by segment", () => {
    expect(href("/users/:id", { id: "a/b?" })).toBe("/users/a%2Fb%3F");
    expect(href("/files/*path", { path: "docs/my file.md" })).toBe("/files/docs/my%20file.md");
  });

  it("leaves an omitted optional parameter out and refuses a missing required one", () => {
    expect(href("/blog/:slug?")).toBe("/blog");
    expect(href("/blog/:slug?", { slug: "hello" })).toBe("/blog/hello");
    expect(() =>
      (href as unknown as (path: string, params: object) => string)("/users/:id", {}),
    ).toThrow('needs the parameter "id"');
  });

  it("types the parameters from the literal path", () => {
    // Never called: the directives are the assertions, and the type-check runs them.
    const misuse = () => {
      // @ts-expect-error a path without parameters takes none
      href("/users", { id: 1 });
      // @ts-expect-error a parameter is a string or a number
      href("/users/:id", { id: true });
      // @ts-expect-error a required parameter cannot be omitted
      href("/users/:id");
    };
    expect(misuse).toBeTypeOf("function");
  });
});
