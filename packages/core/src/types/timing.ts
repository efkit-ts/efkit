export type TimingOutcome = "completed" | "failed" | "interrupted";
export type TimingKind = "event" | "stage" | "hook" | "phase" | "step";

/** Inclusive duration. The operation's record array is indexed by id; children reference those same records. */
export interface TimingRecord {
  readonly id: number;
  readonly parentId?: number;
  readonly kind: TimingKind;
  readonly name: string;
  readonly durationMs?: number;
  readonly outcome?: TimingOutcome;
  readonly children: readonly TimingRecord[];
}
