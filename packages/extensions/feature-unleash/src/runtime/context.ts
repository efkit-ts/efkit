import type { FeatureSubject } from "@efkit/feature";
import type { Context } from "unleash-client";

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

type Properties = NonNullable<Context["properties"]>;

/** The attributes Unleash can constrain: strings and numbers. */
function properties(subject: FeatureSubject): Properties {
  const values: Properties = {};
  for (const [name, value] of Object.entries(subject)) {
    if (name !== "actor" && (typeof value === "string" || typeof value === "number")) {
      values[name] = value;
    }
  }
  return values;
}

/**
 * The evaluation context of a subject: `userId` is its actor or its event's chain, and the
 * attributes Unleash can constrain are its properties.
 */
export function unleashContext(subject: FeatureSubject): Context {
  const actor = actorOf(subject);
  return {
    userId: subjectKey(subject),
    properties: {
      ...properties(subject),
      ...(actor?.displayname === undefined ? {} : { displayname: actor.displayname }),
    },
  };
}
