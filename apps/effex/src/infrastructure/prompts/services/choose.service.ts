import { Effect } from "effect";
import { Prompt } from "effect/cli";
import { Prompter } from "../../../contracts/abstracts/prompter.abstract.js";

export class TerminalPrompter extends Prompter {
  constructor() {
    super();
  }

  choose(value: string | undefined, flag: string, choices: readonly string[]) {
    if (value !== undefined) {
      if (!choices.includes(value)) {
        return Effect.fail(
          new Error(`Invalid --${flag} "${value}"; choose: ${choices.join(", ")}`),
        );
      }
      return Effect.succeed(value);
    }
    if (!process.stdin.isTTY) {
      return Effect.fail(new Error(`missing --${flag} (non-interactive)`));
    }
    return Prompt.Select({
      message: `Choose ${flag}`,
      choices: choices.map((item) => ({ title: item, value: item })),
    });
  }
}
