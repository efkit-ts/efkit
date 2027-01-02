import { createToken } from "@efkit/core/extension";
import type { MetricRun } from "../planning/metric-run.js";

export const MetricRunKey = createToken<MetricRun>("metric/run");
