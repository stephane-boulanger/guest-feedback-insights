// MCP server over stdio: the agent's seven read-only tools on the classified reviews.
//
//   claude mcp add --transport stdio guest-reviews -- node /absolute/path/to/repo/scripts/mcp-server.ts
//
// Reads console/public/data/insights.json (run npm run console:data once), or the file given with --insights.
// stdout carries the protocol: every message for a person goes to stderr.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { createReviewsServer } from "../src/agent/mcp.ts";
import type { Insights } from "../src/insights/aggregate.ts";

const root = resolve(import.meta.dirname, "..");
const { values } = parseArgs({ options: { insights: { type: "string", default: resolve(root, "console/public/data/insights.json") } } });

let insights: Insights;
try {
  insights = JSON.parse(readFileSync(values.insights, "utf8")) as Insights;
} catch {
  console.error(`Cannot read ${values.insights}: run npm run console:data in the repository first.`);
  process.exit(1);
}
const { version } = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8")) as { version: string };
serveStdio(() => createReviewsServer(insights, version));
console.error(`guest-feedback-insights MCP server: ${insights.reviews.length} reviews, ${insights.hotels.length} hotels, over stdio.`);
