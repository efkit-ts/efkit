import { site, sleep, streamDelayMs } from "../../../shared/data";

export async function data() {
  return { site: site.name, late: sleep(streamDelayMs).then(() => "ready") };
}

export type Data = Awaited<ReturnType<typeof data>>;
