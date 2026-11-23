import type { EventPattern, PatternGroup, PatternHit, Segment } from "./event-pattern.js";

interface StaticEdge<T> {
  readonly text: string;
  readonly node: TrieNode<T>;
}

interface TrieNode<T> {
  /** Static edges bucketed by segment hash: lookup stays allocation-free. */
  readonly statics: Map<number, StaticEdge<T>[]>;
  param?: { readonly name: string; readonly node: TrieNode<T> };
  wildcard?: TrieNode<T>;
  terminal?: { readonly value: T };
}

/** djb2 over the segment's characters; hashes, never allocates. */
function hashSegment(source: string, start: number, end: number): number {
  let hash = 5381;
  for (let index = start; index < end; index += 1) {
    hash = (hash * 33 + source.charCodeAt(index)) | 0;
  }
  return hash;
}

const staticCount = (pattern: EventPattern) =>
  pattern.segments.reduce((count, s) => count + (s.kind === "static" ? 1 : 0), 0);

const specificity = (a: EventPattern, b: EventPattern) =>
  staticCount(b) - staticCount(a) || b.segments.length - a.segments.length;

/**
 * Two patterns are genuinely ambiguous when both can match the same key
 * (equal arity, statics never disagree) **and** their segment kinds are
 * identical at every position — the trie's static-before-param-before-
 * wildcard walk breaks every mixed-kind tie deterministically, so only
 * same-shape declarations leave nothing to break the tie.
 */
const ambiguous = (a: EventPattern, b: EventPattern) =>
  a.segments.length === b.segments.length &&
  a.segments.every((left, index) => {
    const right = b.segments[index]!;
    return !(left.kind === "static" && right.kind === "static" && left.text !== right.text);
  }) &&
  a.segments.every((left, index) => left.kind === b.segments[index]!.kind);

function insert<T>(root: TrieNode<T>, segments: readonly Segment[], value: T): void {
  let node = root;
  for (const segment of segments) {
    if (segment.kind === "static") {
      const hash = hashSegment(segment.text, 0, segment.text.length);
      let bucket = node.statics.get(hash);
      if (!bucket) {
        bucket = [];
        node.statics.set(hash, bucket);
      }
      let edge = bucket.find((candidate) => candidate.text === segment.text);
      if (!edge) {
        edge = { text: segment.text, node: { statics: new Map() } };
        bucket.push(edge);
      }
      node = edge.node;
    } else if (segment.kind === "param") {
      if (!node.param) {
        node.param = { name: segment.name, node: { statics: new Map() } };
      } else if (node.param.name !== segment.name) {
        throw new Error(
          `Ambiguous event parameters at one position: ${node.param.name} and ${segment.name}`,
        );
      }
      node = node.param.node;
    } else {
      node.wildcard ??= { statics: new Map() };
      node = node.wildcard;
    }
  }
  if (node.terminal) {
    throw new Error("Duplicate event pattern shape");
  }
  node.terminal = { value };
}

/** Compare a key segment against a static edge without allocating a slice. */
function matchesSegment(key: string, start: number, end: number, text: string): boolean {
  return end - start === text.length && key.startsWith(text, start);
}

function walk<T>(
  node: TrieNode<T>,
  key: string,
  start: number,
  names: string[],
  bounds: [number, number][],
): { readonly value: T } | undefined {
  if (start >= key.length) {
    return node.terminal;
  }
  const dot = key.indexOf(".", start);
  const end = dot === -1 ? key.length : dot;
  if (end === start) {
    return undefined; // empty segments never match
  }
  const last = end === key.length;
  // Specificity order is the walk order: static edges before the parameter
  // child before the wildcard child, so the first terminal reached wins.
  // Static edges live in hash buckets: one hash computation, no allocation.
  const bucket = node.statics.get(hashSegment(key, start, end));
  if (bucket !== undefined) {
    for (const edge of bucket) {
      if (matchesSegment(key, start, end, edge.text)) {
        const hit = last ? edge.node.terminal : walk(edge.node, key, end + 1, names, bounds);
        if (hit) {
          return hit;
        }
      }
    }
  }
  const param = node.param;
  if (param) {
    names.push(param.name);
    bounds.push([start, end]);
    const hit = last ? param.node.terminal : walk(param.node, key, end + 1, names, bounds);
    if (hit) {
      return hit;
    }
    names.pop();
    bounds.pop();
  }
  if (node.wildcard) {
    const hit = last ? node.wildcard.terminal : walk(node.wildcard, key, end + 1, names, bounds);
    if (hit) {
      return hit;
    }
  }
  return undefined;
}

/**
 * Segment-trie pattern matching: exact literals resolve through the plain
 * `Map` tier in the selector; compiled tries own every pattern group. Each
 * node holds static edges, one `{name}` parameter child and one `*` wildcard
 * child; the walk tries them in specificity order with backtracking, so the
 * first terminal reached is the most specific match. Captures accumulate in
 * scratch arrays and the frozen `params` object is the only allocation,
 * allocated only on a hit.
 */
export function patternGroup<T>(
  candidates: readonly { readonly pattern: EventPattern; readonly value: T }[],
): PatternGroup<T> {
  const order = new Map(candidates.map((candidate, position) => [candidate, position]));
  const ordered = [...candidates].sort(
    (a, b) => specificity(a.pattern, b.pattern) || order.get(a)! - order.get(b)!,
  );
  for (let i = 0; i < ordered.length; i += 1) {
    for (let j = i + 1; j < ordered.length; j += 1) {
      if (ambiguous(ordered[i]!.pattern, ordered[j]!.pattern)) {
        throw new Error(
          `Ambiguous event patterns: ${ordered[i]!.pattern.source} and ${ordered[j]!.pattern.source}`,
        );
      }
    }
  }
  // Namespaces are whole-string literals: one trie per namespace, and the
  // key's namespace must match exactly before its body is walked.
  const tries = new Map<string, TrieNode<T>>();
  const trieOf = (namespace: string): TrieNode<T> => {
    let root = tries.get(namespace);
    if (!root) {
      root = { statics: new Map() };
      tries.set(namespace, root);
    }
    return root;
  };
  for (const entry of ordered) {
    const separator = entry.pattern.source.indexOf(":");
    const namespace = separator === -1 ? "" : entry.pattern.source.slice(0, separator);
    insert(trieOf(namespace), entry.pattern.segments, entry.value);
  }
  return {
    select(key: string): PatternHit<T> | undefined {
      const separator = key.indexOf(":");
      const namespace = separator === -1 ? "" : key.slice(0, separator);
      const root = tries.get(namespace);
      if (root === undefined) {
        return undefined;
      }
      // Walk the full key from the body offset: captures keep absolute
      // positions, so the frozen params slice the original key directly and
      // namespaced patterns report correct values. No body slice is taken.
      const names: string[] = [];
      const bounds: [number, number][] = [];
      const hit = walk(root, key, separator + 1, names, bounds);
      if (hit === undefined) {
        return undefined;
      }
      const params: Record<string, string> = {};
      for (let index = 0; index < names.length; index += 1) {
        const [start, end] = bounds[index]!;
        params[names[index]!] = key.slice(start, end);
      }
      return { value: hit.value, params: Object.freeze(params) };
    },
  };
}
