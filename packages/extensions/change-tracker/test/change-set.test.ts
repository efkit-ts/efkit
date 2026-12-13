import type { SerializedChange } from "@efkit/change-tracker";
import { ChangeSet, valueAt } from "@efkit/change-tracker";
import { describe, expect, it } from "vitest";

interface User {
  id: string;
  email: string;
  name: string;
  isActive: boolean;
  address?: { city: string; zip: string };
  tags?: string[];
}

const original = (): User => ({
  id: "u1",
  email: "old@example.com",
  name: "Alice",
  isActive: false,
});

const serialized = (overrides: Partial<SerializedChange<User>> = {}): SerializedChange<User> => ({
  op: "update",
  before: original(),
  after: original(),
  ...overrides,
});

describe("ChangeSet", () => {
  it("exposes the operation and the two snapshots", () => {
    const change = new ChangeSet(serialized());
    expect(change.op).toBe("update");
    expect(change.before).toEqual(original());
    expect(change.after).toEqual(original());
  });

  it.each([
    ["an unknown operation", { op: "upsert" }],
    ["a creation with a before", { op: "create" }],
    ["a deletion with an after", { op: "delete" }],
    ["an update without an after", { after: null }],
    ["patches that are not an array", { patches: "none" }],
    ["a patch without an operation", { patches: [{ path: "/email" }] }],
    ["a patch without a value", { patches: [{ op: "replace", path: "/email" }] }],
    ["a patch without a path", { patches: [{ op: "remove" }] }],
  ])("rejects %s", (_name, overrides) => {
    expect(
      () => new ChangeSet({ ...serialized(), ...overrides } as SerializedChange<User>),
    ).toThrow(TypeError);
  });

  it("diffs an update that carried no patch, and keeps the patch it carried", () => {
    const after = { ...original(), email: "new@example.com" };
    expect(new ChangeSet({ op: "update", before: original(), after }).patches).toEqual([
      { op: "replace", path: "/email", value: "new@example.com" },
    ]);
    const patches = [{ op: "remove", path: "/email" }] as const;
    expect(new ChangeSet({ op: "update", before: original(), after, patches }).patches).toEqual(
      patches,
    );
  });

  it("patches a creation as one add and a deletion as one remove of the entity", () => {
    expect(new ChangeSet({ op: "create", before: null, after: original() }).patches).toEqual([
      { op: "add", path: "", value: original() },
    ]);
    expect(new ChangeSet({ op: "delete", before: original(), after: null }).patches).toEqual([
      { op: "remove", path: "" },
    ]);
  });
});

describe("has", () => {
  const moved = () =>
    new ChangeSet(
      serialized({
        before: { ...original(), address: { city: "London", zip: "EC1A" } },
        after: { ...original(), address: { city: "Tokyo", zip: "EC1A" } },
      }),
    );

  it("matches a changed path and a path above a change", () => {
    expect(moved().has("/address/city")).toBe(true);
    expect(moved().has("/address")).toBe(true);
    expect(moved().has("/email")).toBe(false);
  });

  it("matches a path below a replaced container", () => {
    const replaced = new ChangeSet(
      serialized({
        before: { ...original(), address: { city: "London", zip: "EC1A" } },
        after: { ...original(), address: null as unknown as { city: string; zip: string } },
      }),
    );
    expect(replaced.patches).toEqual([{ op: "replace", path: "/address", value: null }]);
    expect(replaced.has("/address/city")).toBe(true);
  });

  it("reads the new entity of a creation and the old one of a deletion", () => {
    const created = new ChangeSet({ op: "create", before: null, after: original() });
    expect(created.has("/email")).toBe(true);
    expect(created.has("/address")).toBe(false);

    const deleted = new ChangeSet({ op: "delete", before: original(), after: null });
    expect(deleted.has("/name")).toBe(true);
    expect(deleted.has("/address")).toBe(false);
  });

  it("rejects a pointer that is not a JSON Pointer", () => {
    expect(() => new ChangeSet(serialized()).has("email" as "/email")).toThrow(TypeError);
  });
});

describe("changedTo, changedFrom and transition", () => {
  const activated = () =>
    new ChangeSet(
      serialized({
        before: original(),
        after: { ...original(), isActive: true },
      }),
    );
  const moved = () =>
    new ChangeSet(
      serialized({
        before: { ...original(), address: { city: "London", zip: "EC1A" } },
        after: { ...original(), address: { city: "Tokyo", zip: "100" } },
      }),
    );

  it("compare the value after the change", () => {
    expect(activated().changedTo("/isActive", true)).toBe(true);
    expect(activated().changedTo("/isActive", false)).toBe(false);
    expect(activated().changedTo("/email", "old@example.com")).toBe(false);
    expect(moved().changedTo("/address", { city: "Tokyo", zip: "100" })).toBe(true);
    expect(moved().changedTo("/address", { city: "Tokyo", zip: "000" })).toBe(false);
  });

  it("compare the value before the change, once the path changed", () => {
    expect(activated().changedFrom("/isActive", false)).toBe(true);
    expect(activated().changedFrom("/isActive", true)).toBe(false);
    expect(activated().changedFrom("/email", "old@example.com")).toBe(false);
    expect(moved().changedFrom("/address/city", "London")).toBe(true);
    expect(moved().changedFrom("/address/city", "Tokyo")).toBe(false);
  });

  it("compare a creation with nothing before and a deletion with nothing after", () => {
    const created = new ChangeSet({
      op: "create",
      before: null,
      after: { ...original(), isActive: true },
    });
    expect(created.changedFrom("/email", null)).toBe(true);
    expect(created.changedFrom("/email", "old@example.com")).toBe(false);
    expect(created.changedTo("/isActive", true)).toBe(true);
    expect(created.transition("/isActive", null, true)).toBe(true);
    expect(created.transition("/isActive", false, true)).toBe(false);

    const deleted = new ChangeSet({ op: "delete", before: original(), after: null });
    expect(deleted.changedTo("/email", null)).toBe(true);
    expect(deleted.changedTo("/email", "old@example.com")).toBe(false);
    expect(deleted.changedFrom("/email", "old@example.com")).toBe(true);
    expect(deleted.transition("/email", "old@example.com", null)).toBe(true);
    expect(deleted.transition("/email", "other@example.com", null)).toBe(false);
  });

  it("read a field an update removed as null after it, and one it added as null before it", () => {
    const change = new ChangeSet({
      op: "update",
      before: original(),
      after: {
        id: "u1",
        email: "old@example.com",
        isActive: false,
        address: { city: "Tokyo", zip: "1" },
      } as unknown as User,
      patches: [
        { op: "remove", path: "/name" },
        { op: "add", path: "/address", value: { city: "Tokyo", zip: "1" } },
      ],
    });
    expect(change.has("/name")).toBe(true);
    expect(change.changedTo("/name", null)).toBe(true);
    expect(change.changedTo("/name", "Alice")).toBe(false);
    expect(change.changedFrom("/name", "Alice")).toBe(true);
    expect(change.changedFrom("/address", null)).toBe(true);
    expect(change.changedFrom("/address/city", null)).toBe(true);
    expect(change.transition("/address/city", null, "Tokyo")).toBe(true);
  });
});

describe("toJson", () => {
  const changed = () =>
    new ChangeSet(
      serialized({
        before: {
          ...original(),
          address: { city: "London", zip: "EC1A" },
          tags: ["a", "b", "c"],
        },
        after: {
          ...original(),
          email: "new@example.com",
          address: { city: "Tokyo" } as { city: string; zip: string },
          tags: ["a", "x"],
        },
      }),
    );

  it("returns the changed fields with the values they hold after the change", () => {
    expect(changed().toJson()).toEqual({
      email: "new@example.com",
      address: { city: "Tokyo", zip: null },
      tags: ["a", "x"],
    });
  });

  it("returns only changed fields when nothing changed", () => {
    expect(new ChangeSet(serialized()).toJson()).toEqual({});
  });

  it("writes a removed field as absent, undefined or null", () => {
    expect(changed().toJson({ removedAs: "omit" })).toEqual({
      email: "new@example.com",
      address: { city: "Tokyo" },
      tags: ["a", "x"],
    });
    const kept = changed().toJson({ removedAs: "keep" }) as { address: Record<string, unknown> };
    expect(Object.hasOwn(kept.address, "zip")).toBe(true);
    expect(kept.address.zip).toBeUndefined();
  });

  it("returns a copy of the new entity for a creation and null for a deletion", () => {
    const created = new ChangeSet({ op: "create", before: null, after: original() });
    const json = created.toJson() as User;
    json.email = "written@example.com";
    expect(created.after?.email).toBe("old@example.com");
    expect(new ChangeSet({ op: "delete", before: original(), after: null }).toJson()).toBeNull();
  });
});

describe("valueAt", () => {
  it("reads an entity at a typed JSON Pointer, and nothing past a missing path or a null entity", () => {
    const user: User = { ...original(), address: { city: "London", zip: "EC1A" } };
    const city: string | undefined = valueAt(user, "/address/city");
    const zip: string | undefined = valueAt(user, "/address/zip");
    expect(city).toBe("London");
    expect(zip).toBe("EC1A");
    expect(valueAt(original(), "/address")).toBeUndefined();
    expect(valueAt<User, "/email">(null, "/email")).toBeUndefined();
    // @ts-expect-error an unknown path
    valueAt(user, "/emial");
  });
});
