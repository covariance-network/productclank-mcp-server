/**
 * Check for the get_run_status long-poll (src/tools/runWait.ts).
 * Run: npx tsx scripts/check-run-wait.ts
 */
import assert from "node:assert/strict";
import { waitForRunChange } from "../src/tools/runWait.js";
import type { CampaignRunStatus } from "../src/lib/api/campaigns.js";

const run = (status: CampaignRunStatus["status"], message: string): CampaignRunStatus => ({
  run_id: "r1",
  status,
  stage: status === "running" ? "scoring" : "done",
  message,
});

function sequence(items: CampaignRunStatus[]) {
  let i = 0;
  return { fetch: async () => items[Math.min(i++, items.length - 1)], calls: () => i };
}

async function main() {
  // Finished on the first read: returns at once.
  let s = sequence([run("succeeded", "Done.")]);
  assert.equal((await waitForRunChange(s.fetch, {}, { waitMs: 1000, pollMs: 10 })).status, "succeeded");
  assert.equal(s.calls(), 1);

  // Returns on the first change of message.
  s = sequence([run("running", "a"), run("running", "a"), run("running", "b"), run("running", "c")]);
  assert.equal((await waitForRunChange(s.fetch, {}, { waitMs: 1000, pollMs: 10 })).message, "b");
  assert.equal(s.calls(), 3);

  // No change: returns the latest after the wait, without hammering.
  s = sequence([run("running", "a")]);
  const started = Date.now();
  assert.equal((await waitForRunChange(s.fetch, {}, { waitMs: 100, pollMs: 30 })).message, "a");
  assert.ok(Date.now() - started < 300);
  assert.ok(s.calls() <= 5);

  // Progress notifications only when the client sent a progressToken.
  const sent: string[] = [];
  s = sequence([run("running", "a"), run("succeeded", "Done.")]);
  await waitForRunChange(
    s.fetch,
    { _meta: { progressToken: 7 }, sendNotification: async (n) => void sent.push(n.params.message ?? "") },
    { waitMs: 1000, pollMs: 10 }
  );
  assert.deepEqual(sent, ["a", "Done."]);

  // A failing notifier never breaks the call.
  s = sequence([run("succeeded", "Done.")]);
  await waitForRunChange(s.fetch, { _meta: { progressToken: 1 }, sendNotification: async () => { throw new Error("x"); } });

  console.log("✅ run wait: all checks passed");
}
main().catch((e) => { console.error(e); process.exit(1); });
