export type FrameworkId =
  | "efkit-ripple"
  | "efkit-react"
  | "efkit-lit"
  | "next"
  | "react-router"
  | "waku"
  | "tanstack-start"
  | "vike";

interface StartCommand {
  readonly command: string;
  readonly args: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
}

export interface FrameworkSpec {
  readonly id: FrameworkId;
  readonly label: string;
  readonly version: string;
  readonly dir: string;
  readonly readyPath: string;
  readonly build: StartCommand;
  readonly start: (port: number) => StartCommand;
  readonly notes?: string | undefined;
}

export interface RouteWorkload {
  readonly id: string;
  readonly label: string;
  readonly path: string;
  readonly accept?: string;
  readonly expectedStatus?: number;
}

export interface LoadSample {
  readonly operations: number;
  readonly durationMs: number;
  readonly opsPerSecond: number;
  readonly p50Ms: number;
  readonly p95Ms: number;
  readonly p99Ms: number;
  readonly meanMs: number;
  readonly cpuMicrosPerOp: number;
  readonly rssMb: number;
  readonly bytes: number;
}

export interface StreamSample {
  readonly firstByteMs: number;
  readonly shellMs: number;
  readonly completeMs: number;
  readonly chunks: number;
  readonly bodyBytes: number;
  readonly shellBeforeLate: boolean;
  readonly bodyHasLate: boolean;
}

export interface BrowserSample {
  readonly ttfbMs: number;
  readonly fcpMs: number;
  readonly lcpMs: number;
  readonly interactiveMs: number;
  readonly actionMs: number;
  readonly htmlBytes: number;
  readonly scriptBytes: number;
  readonly styleBytes: number;
  readonly transferBytes: number;
  readonly requests: number;
  readonly navigationMs: number;
}

export interface FeatureResult {
  readonly name: string;
  readonly pass: boolean;
  readonly detail: string;
}

export interface FrameworkResult {
  readonly id: FrameworkId;
  readonly label: string;
  readonly version: string;
  readonly features: readonly FeatureResult[];
  readonly routes: Readonly<Record<string, readonly LoadSample[]>>;
  readonly streaming: readonly StreamSample[];
  readonly browser: readonly BrowserSample[];
  readonly responseBytes: Readonly<Record<string, { readonly raw: number; readonly gzip: number }>>;
  readonly startupMs: number;
  readonly buildMs?: number | undefined;
  readonly error?: string | undefined;
}

export interface SuiteOptions {
  readonly frameworks: readonly FrameworkId[];
  readonly verify: boolean;
  readonly bench: boolean;
  readonly build: boolean;
  readonly rounds: number;
  readonly concurrency: number;
  readonly warmupMs: number;
  readonly durationMs: number;
  readonly browserRuns: number;
  readonly streamRuns: number;
}
