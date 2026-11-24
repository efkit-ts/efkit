/**
 * Busy CPU (user + system) between two `process.cpuUsage()` snapshots, in
 * microseconds. Server-side only: callers sample inside the worker process
 * (transport plan item 2a).
 */
export function busyCpuMicros(start: NodeJS.CpuUsage): number {
  const usage = process.cpuUsage(start);
  return usage.user + usage.system;
}
