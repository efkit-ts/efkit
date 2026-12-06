import { Command } from "@efkit/cli";
import { serviceKey } from "@efkit/core";
import { GreetingService } from "../../application/services/greeting.service.js";

@Command({ command: "hello" })
export class HelloCommand {
  *handle() {
    const greetings = yield* serviceKey(GreetingService);
    console.log(greetings.greet("Ada"));
  }
}
