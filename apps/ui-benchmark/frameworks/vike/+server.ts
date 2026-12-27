import type { Server } from "vike/types";
import vike from "@vikejs/hono";
import { Hono } from "hono";
import { counter } from "../shared/data.js";

const app = new Hono();
vike(app);

app.post("/api/increment", (c) => {
  counter.value += 1;
  return c.json({ count: counter.value });
});

export default {
  fetch: app.fetch,
  prod: {
    port: Number(process.env.PORT ?? 3000),
    hostname: "127.0.0.1",
  },
} satisfies Server;
