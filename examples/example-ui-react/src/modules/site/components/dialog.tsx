import { useDialog } from "@efkit/ui-react/dialog";
import { useState } from "react";
import { askInTurn } from "../hooks/ask-in-turn.hooks.js";

/**
 * The three dialogs of `useDialog()`, each an Effect that ends with the answer. An event handler
 * awaits its `promise()`; the last button asks two in turn from one Effect. The root layout's
 * `DialogHost` shows them.
 */
export function DialogDemo() {
  const { alert, confirm, prompt } = useDialog();
  const [answer, setAnswer] = useState("");
  const say = setAnswer;
  return (
    <section>
      <h1>Dialogs</h1>
      <p>
        `useDialog()` returns `alert`, `confirm` and `prompt`; the root layout&apos;s `DialogHost`
        shows them.
      </p>
      <div className="asks">
        <button
          className="ask-alert"
          onClick={() =>
            void alert("Saved for later")
              .promise()
              .then(() => say("The alert was dismissed."))
          }
        >
          Alert
        </button>
        <button
          className="ask-confirm"
          onClick={() =>
            void confirm("Delete this draft?")
              .promise()
              .then((ok) => say(ok ? "Confirmed." : "Cancelled."))
          }
        >
          Confirm
        </button>
        <button
          className="ask-prompt"
          onClick={() =>
            void prompt("Name the draft?", { defaultText: "Untitled" })
              .promise()
              .then((name) => say(name === null ? "Cancelled." : `Named "${name}".`))
          }
        >
          Prompt
        </button>
        <button
          className="ask-sequence"
          onClick={() =>
            void askInTurn({ alert, confirm }).then((ok) => say(ok ? "Continued." : "Stopped."))
          }
        >
          In an Effect
        </button>
      </div>
      <p className="dialog-answer">{answer}</p>
    </section>
  );
}
