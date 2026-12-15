// The agent's tools as an MCP server: any MCP client (Claude Code, Claude Desktop) can ask the reviews directly.
// The same pure, bounded, read-only functions the agent calls; the client's own model does the answering.

import { McpServer } from "@modelcontextprotocol/server";
import type { Insights } from "../insights/aggregate.ts";
import { mcpInstructions } from "./prompt.ts";
import { TOOL_TITLES } from "./titles.ts";
import { runTool, toolContext, ToolInputError, TOOL_DESCRIPTIONS, TOOL_INPUTS, TOOL_NAMES } from "./tools.ts";

export function createReviewsServer(insights: Insights, version: string): McpServer {
  const server = new McpServer({ name: "guest-feedback-insights", version }, { instructions: mcpInstructions(insights) });
  const ctx = toolContext(insights);
  for (const name of TOOL_NAMES) {
    server.registerTool(
      name,
      {
        title: TOOL_TITLES[name],
        description: TOOL_DESCRIPTIONS[name],
        inputSchema: TOOL_INPUTS[name],
        annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
      },
      async (input: unknown) => {
        try {
          return { content: [{ type: "text" as const, text: JSON.stringify(runTool(ctx, name, input)) }] };
        } catch (e) {
          // An input the data does not have (an unknown hotel, a week range backwards): say so, so the model can fix it.
          if (e instanceof ToolInputError) return { isError: true, content: [{ type: "text" as const, text: e.message }] };
          throw e;
        }
      },
    );
  }
  return server;
}
