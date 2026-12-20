import type { Server } from "socket.io";
import { createToken } from "@efkit/core";
import { describe, expect, it } from "vitest";
import type { SocketIoAdapter } from "../src/index.js";
import { socketio } from "../src/index.js";

describe("socketio adapter definition", () => {
  it("names the adapter with a generated token unless one is given", () => {
    const connection = createToken<Server>("socket-server");
    const named = createToken<SocketIoAdapter>("named-socketio");
    const first = socketio({ connection, events: ["a"] });
    expect(first.token).not.toBe(socketio({ connection, events: ["a"] }).token);
    expect(socketio({ connection, events: ["a"] }, named).token).toBe(named);
    expect(first.channels).toEqual(["a"]);
  });
});
