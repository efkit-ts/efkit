import type { Candidate, Prepared, Select } from "./event-bus-types.js";
import { ordered } from "../events/ordered.js";
import { patternGroup } from "../events/pattern-group.js";

function selectOrdered(entries: readonly Candidate[], value: unknown, selected?: Prepared) {
  let priority: number | undefined;
  for (const entry of entries) {
    if (priority !== undefined && (entry.priority ?? 0) < priority) {
      break;
    }
    if (entry.matches(value)) {
      if (selected !== undefined) {
        throw new Error("Multiple handlers match the event");
      }
      selected = entry.prepared;
      priority = entry.priority ?? 0;
    }
  }
  return selected;
}

const ambiguous: unique symbol = Symbol("efkit/events/ambiguous");

/**
 * Exact literal tier: one family per group, monomorphic `Map.get` with zero
 * per-dispatch allocations. Literal string names are the common case; symbol
 * and class identities serve the transport-seam declarations.
 */
function keyCandidates(
  entries: readonly Candidate[],
): Map<unknown, Prepared | typeof ambiguous> | undefined {
  const map = new Map<unknown, Prepared | typeof ambiguous>();
  for (const entry of entries) {
    if (entry.text === undefined) {
      // Patterns and transport identities do not join the literal map.
      return undefined;
    }
    map.set(entry.text, map.has(entry.text) ? ambiguous : entry.prepared);
  }
  return map;
}

function selectLiteral(
  map: Map<unknown, Prepared | typeof ambiguous>,
  value: unknown,
  initial: Prepared | undefined,
): Prepared | undefined {
  if (typeof value !== "string") {
    return initial;
  }
  const found = map.get(value);
  if (found === ambiguous || (found !== undefined && initial !== undefined)) {
    throw new Error("Multiple handlers match the event");
  }
  return found ?? initial;
}

/**
 * Two-tier selection: exact literals through the plain map, then compiled
 * patterns in specificity order. Transport symbol/class identities resolve
 * through the same group's identity path. `priority` orders whole tiers, each
 * with its own keyed/pattern/ordered lookup; the first tier that selects
 * wins, and ambiguity within a tier still throws at dispatch.
 */
function prepareGroup(entries: readonly Candidate[]): Select {
  const sorted = ordered(entries);
  if (sorted.some((entry) => (entry.priority ?? 0) !== 0)) {
    const tiers = new Map<number, Candidate[]>();
    for (const entry of sorted) {
      const key = entry.priority ?? 0;
      const tier = tiers.get(key) ?? [];
      // Priority is consumed here; tiers select internally at equal priority.
      tier.push(entry.priority === undefined ? entry : { ...entry, priority: 0 });
      tiers.set(key, tier);
    }
    const selects = [...tiers.entries()]
      .sort(([a], [b]) => b - a)
      .map(([, tier]) => prepareGroup(tier));
    return (value, initial) => {
      for (const select of selects) {
        const selected = select(value, initial);
        if (selected !== undefined) {
          return selected;
        }
      }
      return undefined;
    };
  }
  const patterns = entries.filter((entry) => entry.pattern !== undefined);
  const literals = entries.filter(
    (entry) => entry.pattern === undefined && entry.text !== undefined,
  );
  const identities = new Map<unknown, Prepared>();
  for (const entry of entries) {
    if (entry.pattern === undefined && entry.text === undefined && entry.event !== undefined) {
      identities.set(entry.event, entry.prepared);
    }
  }
  const keyed = literals.length >= 1 ? keyCandidates(literals) : undefined;
  const compiled = patterns.length
    ? patternGroup(patterns.map((entry) => ({ pattern: entry.pattern!, value: entry.prepared })))
    : undefined;
  const byIdentity = identities.size ? identities : undefined;
  if (!keyed && !compiled && !byIdentity) {
    return (value, initial) => selectOrdered(sorted, value, initial);
  }
  return (value, initial) => {
    if (byIdentity !== undefined) {
      const identity = identitySelect(byIdentity, value);
      if (identity !== undefined) {
        return identity;
      }
    }
    if (keyed !== undefined) {
      const literal = selectLiteral(keyed, value, initial);
      if (literal !== undefined) {
        return literal;
      }
    }
    if (compiled !== undefined && typeof value === "string") {
      const hit = compiled.select(value);
      if (hit) {
        return { ...hit.value, params: hit.params };
      }
    }
    return selectOrdered(sorted, value, initial);
  };
}

function identitySelect(map: Map<unknown, Prepared>, value: unknown): Prepared | undefined {
  if (typeof value === "symbol") {
    return map.get(value);
  }
  return undefined;
}

/** Compiles a handler group into its literal/pattern/identity selection tiers. */
export const eventSelection = { prepareGroup } as const;
