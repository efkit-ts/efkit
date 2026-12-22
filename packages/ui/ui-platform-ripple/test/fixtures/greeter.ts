import { Context } from "effect";

/** A service the browser supplies through its Layer. */
export class Greeter extends Context.Service<Greeter, { hello(name: string): string }>()(
  "test/Greeter",
) {}
