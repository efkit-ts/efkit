import { fileURLToPath } from "node:url";
import { writeHistory } from "./write-history.mjs";

const comparison = process.argv.includes("--compare-nestjs");
const directory = comparison
  ? fileURLToPath(new URL("./results/nestjs/", import.meta.url))
  : undefined;
const options = comparison
  ? { title: "Effex vs NestJS benchmarks", heading: "Effex vs NestJS", comparison: "nestjs" }
  : undefined;

console.log(`HTML history written to ${writeHistory(directory, options)}`);
