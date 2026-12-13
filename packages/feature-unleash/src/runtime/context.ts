import type { FeatureSubject } from "@efkit/feature";
import type { Context } from "unleash-client";

/** The key of an evaluation context: the actor, else the chain of its event, else no one in particular. */
function subjectKey({ actor, correlationid }: FeatureSubject): string {
  return actor?.id || (typeof correlationid === "string" ? correlationid : "") || "anonymous";
}

type Properties = NonNullable<Context["properties"]>;

/** The attributes Unleash can constrain: strings and numbers. */
function properties(attributes: Record<string, unknown>): Properties {
  const values: Properties = {};
  for (const [name, value] of Object.entries(attributes)) {
    if (typeof value === "string" || typeof value === "number") {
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
  const { actor, ...attributes } = subject;
  return {
    userId: subjectKey(subject),
    properties: {
      ...properties(attributes),
      ...(actor?.displayname === undefined ? {} : { displayname: actor.displayname }),
    },
  };
}
