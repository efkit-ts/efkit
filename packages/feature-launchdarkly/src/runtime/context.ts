import type { FeatureSubject } from "@efkit/feature";
import type { LDSingleKindContext } from "@launchdarkly/node-server-sdk";

type Actor = Extract<FeatureSubject[string], object>;

/** Who the subject acts for, when a stage stored it on the context. */
function actorOf({ actor }: FeatureSubject): Actor | undefined {
  return typeof actor === "object" && actor !== null ? actor : undefined;
}

/** The key of an evaluation context: the actor, else the chain of its event, else no one in particular. */
function subjectKey(subject: FeatureSubject): string {
  const { correlationid } = subject;
  return (
    actorOf(subject)?.id || (typeof correlationid === "string" ? correlationid : "") || "anonymous"
  );
}

type Attribute = string | number | boolean | null;

/** The event attributes of a subject: its scalars, without its actor. */
function attributes(subject: FeatureSubject): Record<string, Attribute> {
  const values: Record<string, Attribute> = {};
  for (const [name, value] of Object.entries(subject)) {
    if (
      name !== "actor" &&
      (typeof value === "string" ||
        typeof value === "number" ||
        typeof value === "boolean" ||
        value === null)
    ) {
      values[name] = value;
    }
  }
  return values;
}

/** The evaluation context of a subject: its attributes, keyed by its actor or by its event's chain. */
export function launchDarklyContext(subject: FeatureSubject): LDSingleKindContext {
  const actor = actorOf(subject);
  return {
    ...attributes(subject),
    kind: "user",
    key: subjectKey(subject),
    ...(actor?.displayname === undefined ? {} : { name: actor.displayname }),
  };
}
