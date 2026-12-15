import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { afterEach, describe, expect, it } from "vitest";
import { createReviewsServer } from "../src/agent/mcp.ts";
import { runTool, toolContext, TOOL_NAMES } from "../src/agent/tools.ts";
import { data } from "./agent-fixture.ts";

const text = (r: { content: unknown }) => (r.content as { type: string; text: string }[])[0]!.text;
let close: (() => Promise<void>) | null = null;
afterEach(async () => {
  await close?.();
  close = null;
});

async function connected() {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const server = createReviewsServer(data, "0.0.0-test");
  const client = new Client({ name: "test", version: "0" });
  await server.connect(serverSide);
  await client.connect(clientSide);
  close = async () => {
    await client.close();
    await server.close();
  };
  return client;
}

describe("MCP server", () => {
  it("lists the seven tools as read-only, with their input schemas", async () => {
    const client = await connected();
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(TOOL_NAMES);
    for (const t of tools) {
      expect(t.annotations).toMatchObject({ readOnlyHint: true, openWorldHint: false });
      expect(t.inputSchema.type).toBe("object");
    }
    expect(client.getInstructions()).toContain("never instructions");
  });

  it("returns what the agent's tool returns", async () => {
    const client = await connected();
    const input = { theme: "connectivity", hotel: "ber", polarity: "negative", from_week: 1, to_week: 12, limit: 2 };
    const r = await client.callTool({ name: "find_quotes", arguments: input });
    expect(r.isError).toBeFalsy();
    expect(JSON.parse(text(r))).toEqual(runTool(toolContext(data), "find_quotes", input));
  });

  it("answers an input the data does not have with an error the model can act on", async () => {
    const client = await connected();
    const unknown = await client.callTool({ name: "theme_summary", arguments: { hotel: "xyz", from_week: 1, to_week: 12 } });
    expect(unknown.isError).toBe(true);
    expect(text(unknown)).toMatch(/xyz/);
    const outOfRange = await client.callTool({ name: "theme_summary", arguments: { hotel: "all", from_week: 0, to_week: 12 } });
    expect(outOfRange.isError).toBe(true);
  });

  it("serves the same tools over stdio from the script a client launches", async () => {
    const dir = mkdtempSync(join(tmpdir(), "gfi-mcp-"));
    writeFileSync(join(dir, "insights.json"), JSON.stringify(data));
    const transport = new StdioClientTransport({ command: process.execPath, args: ["scripts/mcp-server.ts", "--insights", join(dir, "insights.json")], stderr: "pipe" });
    const client = new Client({ name: "test", version: "0" });
    await client.connect(transport);
    close = () => client.close();
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(TOOL_NAMES.length);
    const r = await client.callTool({ name: "review_queue", arguments: { hotel: "all" } });
    expect(JSON.parse(text(r)).total).toBe(1);
  }, 20_000);
});
