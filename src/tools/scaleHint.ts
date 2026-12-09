/**
 * "What would more of this cost?" — appended to every results tool.
 *
 * The server instructions tell the assistant to read a play's results before
 * suggesting the next spend, but a results payload on its own ends there: it
 * has the outcome and none of the prices. So the assistant either stopped, or
 * went looking for a price. This puts the play's live sizes, what the balance
 * already covers and (only when it falls short) where to top up on the SAME
 * result, so "it worked — want more?" can be asked with real numbers.
 *
 * Prices come from check_balance's pricing.plays — never from this file — and
 * the lookup is best-effort: a slow or failed balance call must not cost the
 * user their results, so it returns nothing instead of throwing.
 */

import * as api from "../lib/api/index.js";

/** Longest a results call will wait for prices before returning without them. */
const PRICING_WAIT_MS = 3000;

export async function scaleHint(
  userId: string,
  play: string | null
): Promise<{ next_spend?: Record<string, unknown> }> {
  if (!play) return {};
  try {
    const balanceResult = await Promise.race([
      api.getCreditBalance(userId),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), PRICING_WAIT_MS)),
    ]);
    const spec = balanceResult?.pricing?.plays?.find((p) => p.play === play);
    if (!balanceResult || !spec) return {};
    const balance = balanceResult.balance;
    const sizes = spec.sizes.map((s) => ({
      size: s.size,
      what: s.what,
      credits: s.credits,
      usd_min: s.usd_min,
      usd_max: s.usd_max,
      billing: s.billing,
      covered_by_balance: balance >= s.credits,
    }));
    const short = sizes.some((s) => !s.covered_by_balance);
    return {
      next_spend: {
        play: spec.play,
        tool: spec.tool,
        balance,
        sizes,
        ...(short && balanceResult.pricing?.purchase_url
          ? { top_up_url: balanceResult.pricing.purchase_url }
          : {}),
        how_to_use:
          "First tell the user what these results show. Offer more ONLY if they justify it: name the size, its credits and dollar range, and get a yes before any paid call. If a size is not covered_by_balance, say how many credits short the user is and give top_up_url (top-ups are one-off and never expire). If the results are weak, say so and suggest what to change instead of more spend.",
      },
    };
  } catch {
    return {};
  }
}
