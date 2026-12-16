import { describe, expect, it } from "vitest";
import { href } from "../src/router/index.js";

describe("href", () => {
  it("fills the parameters of a path and appends the query and the fragment", () => {
    expect(href("/")).toBe("/");
    expect(href("/users/:id", { id: 7 })).toBe("/users/7");
    expect(href("/users/:id/posts/:post", { id: "ada", post: 3 })).toBe("/users/ada/posts/3");
    expect(
      href("/users", { tab: "posts", tag: ["a", "b c"], skip: undefined }, { hash: "top" }),
    ).toBe("/users?tab=posts&tag=a&tag=b+c#top");
  });

  it("takes the path's parameters and the query in one object, as urlcat does", () => {
    // A name the path takes fills the path and is not in the query; the rest is the query.
    expect(href("/users/:id", { id: 7, tab: "posts" })).toBe("/users/7?tab=posts");
    expect(href("/users/:id/posts/:post", { id: "ada", post: 3, page: 2 })).toBe(
      "/users/ada/posts/3?page=2",
    );
    expect(href("/files/*path", { path: "a/b", download: true })).toBe("/files/a/b?download=true");
    expect(href("/blog/:slug?", { slug: "hello", page: 2 })).toBe("/blog/hello?page=2");
    expect(href("/users/:id", { id: 7 }, { hash: "top" })).toBe("/users/7#top");
  });

  it("preserves an external address read at runtime", () => {
    const address: string = "https://example.com/return?from=app#done";
    expect(href(address)).toBe(address);
    expect(href(address, { next: "users" })).toBe(
      "https://example.com/return?from=app&next=users#done",
    );
    expect(href("relative", { next: "users" })).toBe("relative?next=users");
    expect(href("https://example.com/users/:id", { id: 7 })).toBe("https://example.com/users/7");
    expect(href("/other?from=app#done", { next: "users" })).toBe("/other?from=app&next=users#done");
  });

  it("encodes a parameter, and a wildcard segment by segment", () => {
    expect(href("/users/:id", { id: "a/b?" })).toBe("/users/a%2Fb%3F");
    expect(href("/files/*path", { path: "docs/my file.md" })).toBe("/files/docs/my%20file.md");
  });

  it("leaves an omitted optional parameter out and refuses a missing required one", () => {
    expect(href("/blog/:slug?")).toBe("/blog");
    expect(href("/blog/:slug?", { slug: "hello" })).toBe("/blog/hello");
    expect(href("/blog/:slug?", { page: 2 })).toBe("/blog?page=2");
    expect(href("/blog/:slug?/posts", { page: 2 })).toBe("/blog/posts?page=2");
    expect(() =>
      (href as unknown as (path: string, params: object) => string)("/users/:id", {}),
    ).toThrow('needs the parameter "id"');
  });

  it("types the parameters from the literal path", () => {
    // Never called: the directives are the assertions, and the type-check runs them.
    const misuse = () => {
      // @ts-expect-error a parameter is a string or a number
      href("/users/:id", { id: true });
      // @ts-expect-error a required parameter cannot be omitted
      href("/users/:id");
    };
    expect(misuse).toBeTypeOf("function");
  });
});
