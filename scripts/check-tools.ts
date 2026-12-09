/**
 * Tool-list budget check.
 *
 * Every connected client loads the whole tool list into the model's context on
 * every request, so its size is a cost each user pays and a tax on tool choice.
 * This lists the tools exactly as `tools/list` serves them (both profiles) and
 * fails when:
 *   - a tool description is longer than MAX_DESCRIPTION chars,
 *   - an input (at any depth) has no description,
 *   - a tool has no annotations.
 * It also prints the total size so a regression is visible in review.
 *
 * Run: npm run check:tools           (add --report to list every tool's size)
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { registerTools, type ToolProfile } from "../src/tools/index.js";

const MAX_DESCRIPTION = 700;
const REPORT = process.argv.includes("--report");

type Schema = {
  description?: string;
  properties?: Record<string, Schema>;
  items?: Schema;
  anyOf?: Schema[];
};

/** Paths of inputs without a description, e.g. `tiers[].rank_start`. */
function undescribed(schema: Schema | undefined, prefix: string, out: string[]): void {
  if (!schema) return;
  for (const [name, prop] of Object.entries(schema.properties ?? {})) {
    const path = prefix ? `${prefix}.${name}` : name;
    if (!prop.description) out.push(path);
    undescribed(prop, path, out);
    if (prop.items) undescribed(prop.items, `${path}[]`, out);
    for (const alt of prop.anyOf ?? []) undescribed(alt, path, out);
  }
}

async function listTools(profile: ToolProfile) {
  const server = new McpServer({ name: "check", version: "0" });
  registerTools(server, profile);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "check", version: "0" });
  await Promise.all([server.connect(a), client.connect(b)]);
  return (await client.listTools()).tools;
}

let failures = 0;
for (const profile of ["full", "creator"] as const) {
  const tools = await listTools(profile);
  const chars = JSON.stringify(tools).length;
  console.log(`\n${profile}: ${tools.length} tools, ${chars} chars (~${Math.round(chars / 4)} tokens)`);
  for (const tool of tools) {
    const length = tool.description?.length ?? 0;
    const missing: string[] = [];
    undescribed(tool.inputSchema as Schema, "", missing);
    const problems: string[] = [];
    if (length > MAX_DESCRIPTION) problems.push(`description ${length} > ${MAX_DESCRIPTION}`);
    if (missing.length) problems.push(`undescribed: ${missing.join(", ")}`);
    if (!tool.annotations) problems.push("no annotations");
    if (problems.length) {
      failures += 1;
      console.log(`  ✗ ${tool.name}: ${problems.join("; ")}`);
    } else if (REPORT) {
      console.log(`  ✓ ${tool.name} (${length})`);
    }
  }
}
if (failures) {
  console.log(`\n${failures} tool listing(s) over budget.`);
  process.exit(1);
}
console.log("\nTool list within budget.");
process.exit(0);
