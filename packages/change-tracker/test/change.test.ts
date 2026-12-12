import type { DeepPartial } from "@efkit/change-tracker";
import { Change, ChangeSet, ChangeTrackerService } from "@efkit/change-tracker";
import { describe, expect, it } from "vitest";
import { track } from "./support/track.js";
import { user } from "./support/user-with-profile.js";
import { User } from "./support/user.js";

class Address {
  constructor(public city: string) {}
}

describe("track", () => {
  it("returns a working copy of the entity: same class, detached values, methods that read the copy", () => {
    const original = user();
    const tracked = track(original);

    expect(tracked).toBeInstanceOf(User);
    expect(tracked).not.toBe(original);
    expect(tracked.profile).not.toBe(original.profile);
    tracked.email = "new@example.com";

    expect(original.email).toBe("alice@example.com");
    expect(tracked.label()).toBe("u1 <new@example.com>");
    expect(original.label()).toBe("u1 <alice@example.com>");
  });

  it("keeps the prototype of a nested instance", () => {
    const tracked = track({ id: 1, address: new Address("London") });
    expect(tracked.address).toBeInstanceOf(Address);
    expect(tracked.$snapshot()?.address).toBeInstanceOf(Address);
  });

  it("starts a creation without an entity until $create gives it one", () => {
    const created = track<User>(null);

    expect(created.$change.state).toBe("pending-create");
    expect(created.$isDirty).toBe(false);
    expect(created.$snapshot()).toBeNull();
    expect(() => (created.email = "x@example.com")).toThrow(/pending-create/);
    expect(() => created.$delete()).toThrow(/pending-create/);
    expect(() => created.$serialize()).toThrow(/before \$create/);

    created.$create(new User("u1", "new@example.com"));
    created.email = "changed@example.com";

    expect(created.$change.state).toBe("normal");
    expect(created.$change.op).toBe("create");
    expect(created.$isDirty).toBe(true);
    expect(created.$serialize()).toMatchObject({
      op: "create",
      before: null,
      after: { email: "changed@example.com" },
    });
  });

  it("rejects a second $create, a $create on a tracked entity and a $create without an object", () => {
    const created = track<User>(null);
    created.$create(user());
    expect(() => created.$create(user())).toThrow(/Cannot create in state "normal"/);

    const tracked = track(user());
    expect(() => tracked.$create(user())).toThrow(/Cannot create/);

    const pending = track<User>(null);
    expect(() => pending.$create([1] as unknown as User)).toThrow(TypeError);
    expect(pending.$change.state).toBe("pending-create");
  });

  it("marks the entity deleted: nothing to read, later mutations fail, a second $delete changes nothing", () => {
    const tracked = track(user());
    tracked.email = "new@example.com";
    tracked.$delete();

    expect(tracked.$change.state).toBe("deleted");
    expect(tracked.$change.op).toBe("delete");
    expect(tracked.$snapshot()).toBeNull();
    expect(tracked.email).toBeUndefined();
    expect(() => (tracked.email = "x@example.com")).toThrow(/deleted/);
    expect(() => tracked.$merge({ email: "x" })).toThrow(/deleted/);
    expect(() => tracked.$remove("/email")).toThrow(/deleted/);
    tracked.$delete();
    expect(tracked.$serialize()).toMatchObject({
      op: "delete",
      before: { email: "alice@example.com" },
      after: null,
      patches: [{ op: "remove", path: "" }],
    });
  });

  it("is dirty once a mutation survives the ignored paths", () => {
    const tracked = track(user(), { ignore: ["/updatedAt", "/profile"] });
    expect(tracked.$isDirty).toBe(false);

    tracked.updatedAt = new Date(10);
    tracked.profile = { city: "Paris" };
    expect(tracked.$isDirty).toBe(false);
    expect(tracked.updatedAt.getTime()).toBe(10);
    expect(tracked.profile?.city).toBe("Paris");
    expect(tracked.$change.toJsonPatches()).toEqual([]);

    tracked.email = "new@example.com";
    expect(tracked.$isDirty).toBe(true);
    expect(tracked.$change.toJsonPatches()).toEqual([
      { op: "replace", path: "/email", value: "new@example.com" },
    ]);
  });

  it("records nested and array mutations made through the proxy", () => {
    const tracked = track(user());
    tracked.profile!.city = "Tokyo";
    delete tracked.profile!.nickname;
    tracked.tags.push("a", "b");
    tracked.tags[1] = "B";
    Reflect.deleteProperty(tracked.tags, 0);
    tracked.tags.splice(0, 0, "first");

    expect(tracked.tags).toEqual(["first", undefined, "B"]);
    expect(user().tags).toEqual([]);
    expect(tracked.$change.toJsonPatches()).toEqual([
      { op: "replace", path: "/profile/city", value: "Tokyo" },
      { op: "remove", path: "/profile/nickname" },
      { op: "add", path: "/tags/0", value: "first" },
      { op: "add", path: "/tags/1", value: null },
      { op: "add", path: "/tags/2", value: "B" },
    ]);
  });

  it("copies an assigned value, so the copy shares nothing with what it was given", () => {
    const tracked = track(user());
    const profile = { city: "Paris" };
    tracked.profile = profile;
    const tags = ["a"];
    tracked.tags = tags;
    profile.city = "Lyon";
    tags.push("b");

    expect(tracked.profile).toEqual({ city: "Paris" });
    expect(tracked.tags).toEqual(["a"]);
  });

  it("treats an undefined property as absent", () => {
    const tracked = track(user());
    tracked.profile = undefined;
    expect("profile" in tracked).toBe(false);
    expect(Object.keys(tracked)).not.toContain("profile");
    expect(tracked.$change.toJsonPatches()).toEqual([{ op: "remove", path: "/profile" }]);
  });

  it("compares dates by time, whether assigned or set in place", () => {
    const tracked = track(user());
    expect(tracked.$isDirty).toBe(false);

    tracked.updatedAt = new Date(0);
    expect(tracked.$isDirty).toBe(false);

    tracked.updatedAt.setSeconds(1);
    expect(tracked.$isDirty).toBe(true);
    tracked.$change.toJsonPatches();
    tracked.updatedAt.setUTCSeconds(0);
    expect(tracked.$isDirty).toBe(false);

    tracked.updatedAt.setTime(3);

    tracked.updatedAt = new Date(1);
    expect(tracked.$change.toJsonPatches()).toEqual([
      { op: "replace", path: "/updatedAt", value: new Date(1) },
    ]);
  });

  it("escapes a property name in its patch path", () => {
    const tracked = track({ "a/b": 1, "c~d": 2 });
    tracked["a/b"] = 3;
    tracked.$replace("/c~0d", 4);

    expect(tracked.$change.toJsonPatches()).toEqual([
      { op: "replace", path: "/a~1b", value: 3 },
      { op: "replace", path: "/c~0d", value: 4 },
    ]);
    expect(new ChangeSet(tracked.$serialize()).has("/a~1b")).toBe(true);
  });

  it("caches the patch until a write it observed", () => {
    const change = new Change(user());
    change.replace("/email", "new@example.com");
    const first = change.toJsonPatches();
    expect(change.toJsonPatches()).toBe(first);
    change.invalidate();
    expect(change.toJsonPatches()).not.toBe(first);
  });
});

describe("$merge", () => {
  it("merges records deeply and leaves unmentioned fields alone", () => {
    const tracked = track(user());
    tracked.$merge({ email: "new@example.com", profile: { city: "San Francisco" } });

    expect(tracked.email).toBe("new@example.com");
    expect(tracked.profile).toEqual({ city: "San Francisco", nickname: "al" });
    expect(tracked.$change.toJsonPatches()).toEqual([
      { op: "replace", path: "/email", value: "new@example.com" },
      { op: "replace", path: "/profile/city", value: "San Francisco" },
    ]);
  });

  it("replaces an array as a copy and skips an undefined value", () => {
    const tracked = track(user());
    const tags = ["x", "y"];
    tracked.$merge({ tags, email: undefined } as unknown as DeepPartial<User>);

    tags.push("z");
    expect(tracked.email).toBe("alice@example.com");
    expect(tracked.tags).toEqual(["x", "y"]);
  });

  it("merges into a nested instance and keeps its prototype", () => {
    const tracked = track({ id: 1, address: new Address("London") });
    tracked.$merge({ address: { city: "Paris" } });
    expect(tracked.address).toBeInstanceOf(Address);
    expect(tracked.address.city).toBe("Paris");
  });
});

describe("JSON Pointer methods", () => {
  it("replaces, adds and removes values in place, keeping other containers valid", () => {
    const tracked = track(user());
    const profile = tracked.profile!;
    tracked.$replace("/email", "new@example.com");
    tracked.$add("/role", "admin");
    tracked.$add("/tags/-", "a");
    tracked.$add("/tags/0", "first");
    tracked.$remove("/profile/nickname");
    tracked.$remove("/tags/1");
    profile.city = "Tokyo";

    expect(tracked.email).toBe("new@example.com");
    expect(tracked.role).toBe("admin");
    expect(tracked.tags).toEqual(["first"]);
    expect(tracked.profile).toEqual({ city: "Tokyo" });
    expect(tracked.$change.toJsonPatches()).toEqual([
      { op: "replace", path: "/email", value: "new@example.com" },
      { op: "replace", path: "/profile/city", value: "Tokyo" },
      { op: "remove", path: "/profile/nickname" },
      { op: "add", path: "/role", value: "admin" },
      { op: "add", path: "/tags/0", value: "first" },
    ]);
  });

  it("copies an added or replaced value", () => {
    const tracked = track(user());
    const value = { city: "Paris" };
    tracked.$add("/address", value);
    value.city = "Lyon";
    expect(tracked.address).toEqual({ city: "Paris" });
  });

  it.each([
    ["a pointer that does not start with a slash", "replace", "email", 1],
    ["a pointer with an unknown escape", "replace", "/a~2b", 1],
    ["the root", "replace", "", 1],
    ["a missing property", "replace", "/missing", 1],
    ["a missing parent", "add", "/missing/child", 1],
    ["a removed property", "remove", "/missing", undefined],
    ["an index past the end of an array", "replace", "/tags/3", 1],
    ["a non-numeric array index", "replace", "/tags/x", 1],
    ["a `-` index", "replace", "/tags/-", 1],
  ])("rejects %s", (_name, op, path, value) => {
    const tracked = track(user());
    const call = () => {
      const method = (tracked as Record<string, unknown>)[`$${op}`] as (
        path: string,
        value: unknown,
      ) => void;
      method(path, value);
    };
    expect(call).toThrow(
      /Invalid JSON Pointer|Cannot replace the root|No value at|No element at|Invalid array index/,
    );
    expect(tracked.$isDirty).toBe(false);
  });
});

describe("$snapshot and $serialize", () => {
  it("return copies that later mutations leave alone, and never reset the baseline", () => {
    const tracked = track(user());
    tracked.email = "new@example.com";
    const snapshot = tracked.$snapshot()!;
    const serialized = tracked.$serialize();

    tracked.email = "later@example.com";
    tracked.profile!.city = "Tokyo";

    expect(snapshot.email).toBe("new@example.com");
    expect(snapshot.profile?.city).toBe("London");
    expect(serialized.after?.email).toBe("new@example.com");
    expect(serialized.patches).toEqual([
      { op: "replace", path: "/email", value: "new@example.com" },
    ]);
    expect(tracked.$change.original?.email).toBe("alice@example.com");
    expect(tracked.$change.toJsonPatches()).toEqual([
      { op: "replace", path: "/email", value: "later@example.com" },
      { op: "replace", path: "/profile/city", value: "Tokyo" },
    ]);
  });

  it("keep the baseline frozen and detach a patch value from the working copy", () => {
    const tracked = track(user());
    tracked.$add("/address", { city: "Paris" });
    const set = tracked.$change.changeSet();

    expect(() => ((tracked.$change.original as { email: string }).email = "x")).toThrow(TypeError);
    tracked.address!.city = "Lyon";
    expect(set.patches).toEqual([{ op: "add", path: "/address", value: { city: "Paris" } }]);
  });
});

describe("supported values", () => {
  it.each([
    ["a Map", new Map()],
    ["a Set", new Set()],
    ["a function", () => true],
    ["a bigint", 1n],
    ["a symbol", Symbol("x")],
  ])("rejects %s as a property value", (_name, value) => {
    expect(() => track({ id: 1, bad: value })).toThrow(/JSON values and Dates/);
    const tracked = track(user());
    expect(() => tracked.$merge({ email: value } as unknown as DeepPartial<User>)).toThrow(
      TypeError,
    );
    expect(() => (tracked.profile = value as never)).toThrow(TypeError);
  });

  it("rejects an entity that refers back to itself", () => {
    const entity: { id: number; self?: unknown } = { id: 1 };
    entity.self = entity;
    expect(() => track(entity)).toThrow(/refers back to an ancestor/);
  });

  it.each([
    ["an array", [1]],
    ["a primitive", "x"],
  ])("rejects %s as the entity", (_name, entity) => {
    expect(() => new ChangeTrackerService([]).track(entity as never)).toThrow(TypeError);
  });
});

describe("Change", () => {
  it("tracks an entity without a proxy", () => {
    const change = new Change(user());
    expect(change.merge({ email: "new@example.com" })).toBe(change);
    change.add("/role", "admin");
    change.remove("/id");

    expect(change.isDirty).toBe(true);
    expect(change.op).toBe("update");
    expect(change.state).toBe("normal");
    expect(change.original).not.toBe(change.current);
    expect(change.toJsonPatches()).toEqual([
      { op: "replace", path: "/email", value: "new@example.com" },
      { op: "remove", path: "/id" },
      { op: "add", path: "/role", value: "admin" },
    ]);
    expect(change.snapshot()).toMatchObject({ email: "new@example.com", role: "admin" });
    expect(change.snapshot()).not.toHaveProperty("id");
  });

  it("is not dirty without a mutation, as a pending creation, or once deleted", () => {
    const untouched = new Change(user());
    expect(untouched.isDirty).toBe(false);
    expect(untouched.toJsonPatches()).toEqual([]);

    const pending = new Change<User>();
    expect(pending.toJsonPatches()).toEqual([]);
    expect(() => pending.delete()).toThrow(/pending-create/);

    const deleted = new Change(user());
    deleted.delete();
    expect(deleted.isDirty).toBe(true);
  });
});
