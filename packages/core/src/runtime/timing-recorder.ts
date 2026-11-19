import { Context } from "effect";
import type { TimingKind, TimingOutcome, TimingRecord } from "../types/timing.js";

interface Node extends Omit<TimingRecord, "children" | "durationMs" | "outcome"> {
  durationMs?: number;
  outcome?: TimingOutcome;
  children: Node[];
}

export class TimingRecorder {
  static readonly current = Context.Reference<TimingRecorder | undefined>("effex/TimingRecorder", {
    defaultValue: () => undefined,
  });

  private constructor(
    private readonly state: { records: Node[] },
    readonly node: Node,
  ) {}

  static begin(kind: TimingKind, name: string, parent?: TimingRecorder): TimingRecorder {
    const state = parent?.state ?? { records: [] };
    const node: Node = {
      id: state.records.length,
      ...(parent ? { parentId: parent.node.id } : {}),
      kind,
      name,
      children: [],
    };
    state.records.push(node);
    parent?.node.children.push(node);
    return new TimingRecorder(state, node);
  }

  get records(): readonly TimingRecord[] {
    return this.state.records;
  }

  complete(durationMs: number, outcome: TimingOutcome): void {
    this.node.durationMs = durationMs;
    this.node.outcome = outcome;
  }
}
