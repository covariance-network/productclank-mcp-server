/**
 * Long-poll for a background discovery run (generate_posts → get_run_status).
 *
 * A model calling a status tool has no way to wait between calls, so an
 * instant answer gets called again at once, dozens of times, filling the
 * context with identical answers. Instead the tool waits server-side until the
 * run's `message` changes or it ends, at most RUN_WAIT_MS, so each call
 * returns one real step the assistant can relay. Well under client timeouts
 * (claude.ai gave up on a 230 s call).
 *
 * Clients that sent a progressToken also get each step as an MCP progress
 * notification while the call waits.
 */

import type { CampaignRunStatus } from "../lib/api/campaigns.js";

export const RUN_WAIT_MS = 25_000;
const RUN_POLL_MS = 3_000;

export interface ProgressExtra {
  _meta?: { progressToken?: string | number };
  sendNotification?: (notification: {
    method: "notifications/progress";
    params: { progressToken: string | number; progress: number; total?: number; message?: string };
  }) => Promise<void>;
  signal?: AbortSignal;
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(t);
      resolve();
    });
  });

export async function waitForRunChange(
  fetchStatus: () => Promise<CampaignRunStatus>,
  extra: ProgressExtra,
  opts: { waitMs?: number; pollMs?: number } = {}
): Promise<CampaignRunStatus> {
  const waitMs = opts.waitMs ?? RUN_WAIT_MS;
  const pollMs = opts.pollMs ?? RUN_POLL_MS;
  const deadline = Date.now() + waitMs;
  const token = extra._meta?.progressToken;
  let step = 0;
  const notify = async (status: CampaignRunStatus) => {
    if (token === undefined || !extra.sendNotification) return;
    step += 1;
    try {
      await extra.sendNotification({
        method: "notifications/progress",
        params: { progressToken: token, progress: step, message: status.message },
      });
    } catch {
      // Progress is a courtesy; never fail the call over it.
    }
  };

  const first = await fetchStatus();
  await notify(first);
  if (first.status !== "running") return first;

  let latest = first;
  while (Date.now() + pollMs <= deadline && !extra.signal?.aborted) {
    await sleep(pollMs, extra.signal);
    latest = await fetchStatus();
    if (latest.status !== "running" || latest.message !== first.message) {
      await notify(latest);
      return latest;
    }
  }
  return latest;
}
