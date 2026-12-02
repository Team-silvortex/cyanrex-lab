#!/usr/bin/env node
import { runPerformanceCheck } from "./performance/event-bus-runner.mjs";

try {
  const report = await runPerformanceCheck(process.argv.slice(2));
  process.exitCode = report.passed ? 0 : 1;
} catch (error) {
  console.error(`[event-bus performance] ${error.message}`);
  process.exitCode = 1;
}
