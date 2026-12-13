/** The backend job name of a manual task; the length keeps `a-b` and `a` with id `b` apart. */
function manualJobName(name: string): string {
  return `efkit-task-${name.length}-${name}`;
}

/** The backend key of a declared schedule, identical on every instance of a deployment. */
function scheduleJobId(namespace: string, id: string): string {
  return `efkit-schedule-${namespace.length}-${namespace}-${id.length}-${id}`;
}

/** The backend key of a schedule created with `scheduleTask`, in the same namespace as declared schedules. */
function scheduledJobId(namespace: string, id: string): string {
  return `efkit-scheduled-${namespace.length}-${namespace}-${id.length}-${id}`;
}

/** The keys adapters give their backend: stable across instances, and unique per task or schedule. */
export const taskBackendKeys = Object.freeze({
  manual: manualJobName,
  schedule: scheduleJobId,
  scheduled: scheduledJobId,
});
