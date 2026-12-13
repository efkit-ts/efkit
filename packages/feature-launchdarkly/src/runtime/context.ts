import type { FeatureSubject } from "@efkit/feature";
import type { LDSingleKindContext } from "@launchdarkly/node-server-sdk";

/** The key of an evaluation context: the actor, else the chain of its event, else no one in particular. */
function subjectKey({ actor, correlationid }: FeatureSubject): string {
  return actor?.id || (typeof correlationid === "string" ? correlationid : "") || "anonymous";
}

/** The evaluation context of a subject: its attributes, keyed by its actor or by its event's chain. */
export function launchDarklyContext(subject: FeatureSubject): LDSingleKindContext {
  const { actor, ...attributes } = subject;
  return {
    ...attributes,
    kind: "user",
    key: subjectKey(subject),
    ...(actor?.displayname === undefined ? {} : { name: actor.displayname }),
  };
}
