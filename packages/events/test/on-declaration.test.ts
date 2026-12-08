import { describe, expect, it } from "vitest";
import { EventModule, On, eventName } from "../src/index.js";

describe("@On declarations", () => {
  it.each([
    ["ping", "text"],
    ["chat:room.join", "text"],
    ["GET:/users/{id}", "text"],
    ["room.{id}", "pattern"],
    ["chat:room.{id}.join", "pattern"],
    ["chat:room.*", "pattern"],
  ] as const)("preserves the identity and matcher of %s", (declaration, kind) => {
    class Handler {
      handle() {}
    }

    On(declaration)(Handler);
    const event = EventModule.getEvent(Handler);
    expect(typeof event).toBe("symbol");
    expect(eventName(event!)).toBe(declaration);
    const matcher = EventModule.getMatcher(Handler);
    expect(matcher?.kind).toBe(kind);
    if (matcher?.kind === "pattern") {
      expect(matcher.pattern.source).toBe(declaration);
    } else {
      expect(matcher?.text).toBe(declaration);
    }
  });

  it.each([":event", "{ns}:event", "chat.*:room", "bad/name:event"])(
    "rejects the invalid namespace in %s",
    (declaration) => {
      expect(() => On(declaration)).toThrow(
        new TypeError(`Invalid event namespace in ${declaration}`),
      );
    },
  );

  it("preserves pattern validation and duplicate declaration errors", () => {
    expect(() => On("chat:room.{id}.{id}")).toThrow(
      new TypeError("Duplicate event parameter: id in chat:room.{id}.{id}"),
    );
    class Handler {
      handle() {}
    }
    On("room.{id}")(Handler);
    expect(() => On("other")(Handler)).toThrow("Handler already has an @On declaration");
  });
});
