/**
 * Content-campaign domain — rally the community to CREATE content for a product.
 *
 * Three tools over the content-campaign endpoints:
 * - suggest_content_campaign → FREE AI-drafted preview (dry_run). Nothing is
 *   created and no credits are charged. Show it to the user for approval.
 * - create_content_campaign  → launches + auto-activates the campaign and
 *   charges 1000 credits.
 * - get_content_campaign_results → FREE read of what the campaign produced
 *   (GET /agents/campaigns/content/{id}). Winner selection stays in the web app.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import * as api from "../lib/api/index.js";
import { scaleHint } from "./scaleHint.js";
import {
  getUserId,
  textResult,
  errorResult,
  toolError,
  NOT_AUTHED,
  type ToolExtra,
  type DecisionOffer,
} from "./_shared.js";

// Shared input schema for the two write tools — you (the agent) write the brief
// from what you know about the product; the platform's AI expands it.
const contentInputSchema = {
  product_id: z.string().describe("Product UUID from search_products"),
  campaign_message: z
    .string()
    .describe(
      "The core brief: what you want the community to create (e.g. 'Share how you use <product> in your daily workflow')."
    ),
  campaign_goals: z
    .array(z.string())
    .optional()
    .describe('Campaign goals, e.g. ["awareness", "signups"]'),
  target_audience: z
    .string()
    .optional()
    .describe("Who the campaign should reach"),
  preferred_platform: z
    .string()
    .optional()
    .describe('Preferred platform, e.g. "x" or "farcaster"'),
  additional_guidelines: z
    .string()
    .optional()
    .describe("Extra do's/don'ts for creators"),
  references: z
    .string()
    .optional()
    .describe("Links or references to include in the campaign"),
  space_id: z
    .string()
    .optional()
    .describe(
      "Optional — run the campaign MEMBERS-ONLY in this space (id from list_spaces): only its members see it and they earn Stars; nothing reaches the public network. Ask the user \"public network or only <space>'s members?\" when list_spaces shows a space — it cannot be changed after launch. A space with 0 members cannot run a campaign. Omit for the public network."
    ),
};

type ContentArgs = {
  product_id: string;
  campaign_message: string;
  campaign_goals?: string[];
  target_audience?: string;
  preferred_platform?: string;
  additional_guidelines?: string;
  references?: string;
  space_id?: string;
};

function toParams(userId: string, args: ContentArgs): api.ContentCampaignParams {
  return {
    callerUserId: userId,
    productId: args.product_id,
    campaignMessage: args.campaign_message,
    campaignGoals: args.campaign_goals,
    targetAudience: args.target_audience,
    preferredPlatform: args.preferred_platform,
    additionalGuidelines: args.additional_guidelines,
    references: args.references,
    spaceId: args.space_id,
  };
}

/**
 * 1000 credits is the biggest single spend in the connector — it gets an
 * explicit yes/no put to the user, not a line in a tool description.
 */
function launchOffer(creditsRequired: number, creditsAvailable: number, canAfford: boolean): DecisionOffer {
  return {
    question: `Launch this content campaign for ${creditsRequired} credits?`,
    options: [
      {
        choice: "Launch it",
        what_happens:
          "The campaign goes live and auto-activates; the ProductClank community starts submitting content for it. Submissions and winner picking happen in the web app.",
        cost: canAfford
          ? `${creditsRequired} credits now (balance ${creditsAvailable} → ${creditsAvailable - creditsRequired}).`
          : `${creditsRequired} credits — the user only has ${creditsAvailable} and needs ${creditsRequired - creditsAvailable} more first.`,
      },
      {
        choice: "Change the brief first",
        what_happens:
          "Nothing is created. Adjust campaign_message / goals / audience and call suggest_content_campaign again for a new draft.",
        cost: "Free — previews are never billed.",
      },
    ],
    current: "Nothing created yet — this was a free preview.",
    how_to_apply:
      "Only call create_content_campaign after the user says yes to the credit cost.",
  };
}

export function registerContentTools(server: McpServer): void {
  // ─── suggest_content_campaign (free preview) ──────────────────────────────
  server.registerTool(
    "suggest_content_campaign",
    {
      title: "Preview a content campaign",
      description:
        "Preview a content campaign for a product BEFORE launching it. FREE — nothing is created and no credits are charged. Returns an AI-drafted campaign (title, description, call-to-action) plus whether the user can afford to launch it (1000 credits). Show the user the draft AND the credit cost, get an explicit yes, then call create_content_campaign — never launch off the back of the preview alone. Requires a product_id from search_products; write the campaign_message brief from what you know about the product. Call list_spaces first: for a members-only campaign pass space_id here and again on create_content_campaign (the preview does not check the space).",
      inputSchema: contentInputSchema,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        const result = await api.composeContentCampaign(toParams(userId, args));
        return textResult({
          proposal: result.proposal,
          product: result.product,
          credits_required: result.credits_required,
          credits_available: result.credits_available,
          can_afford: result.can_afford,
          user_note: result.can_afford
            ? `Preview only — nothing created, no credits charged. Launching costs ${result.credits_required} credits (the user has ${result.credits_available}). Show them the draft campaign and ask before spending it.`
            : `Preview only — nothing created, no credits charged. Launching costs ${result.credits_required} credits but the user only has ${result.credits_available}, so they'd need to top up first at https://app.productclank.com/credits.`,
          decision_offer: launchOffer(
            result.credits_required,
            result.credits_available,
            result.can_afford
          ),
        });
      } catch (error) {
        return toolError(error, "Content-campaign preview failed");
      }
    }
  );

  // ─── create_content_campaign (write / spends 1000 credits) ────────────────
  server.registerTool(
    "create_content_campaign",
    {
      title: "Launch a content campaign",
      description:
        "Launch a content campaign: rally the ProductClank community to create content (posts, threads, videos) for a product. Spends 1000 credits. The platform's AI expands your brief into a full campaign and auto-activates it; community submissions and winner selection happen in the ProductClank web app. Requires a product_id from search_products. Call list_spaces first: for a members-only campaign pass the chosen space_id; omit it for the public network. Preview with suggest_content_campaign and confirm the 1000-credit cost with the user before calling.",
      inputSchema: contentInputSchema,
      annotations: {
        readOnlyHint: false,
        // Additive: creates a NEW content campaign; never deletes/overwrites
        // existing data. (Spends 1000 credits, but destructiveHint models data
        // destruction, not cost — the description handles the spend warning.)
        destructiveHint: false,
        openWorldHint: false,
      },
    },
    async (args, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        const result = await api.createContentCampaign(toParams(userId, args));
        return textResult({
          campaign_id: result.campaign.id,
          campaign_number: result.campaign.campaign_number,
          title: result.campaign.title,
          status: result.campaign.status,
          // Public, shareable editorial page — give this to the user so they
          // can share the campaign; admin_url is where they manage it.
          public_url: result.campaign.public_url,
          admin_url: result.campaign.admin_url,
          // Stated, never inferred: a launch meant for a space must not go
          // public in silence (and vice versa).
          reach: result.campaign.space_id ? "space members only" : "public network",
          credits_used: result.credits.credits_used,
          credits_remaining: result.credits.credits_remaining,
          note: result.campaign.space_id
            ? "Campaign is generating its brief (usually ready in 2–5 minutes) and will auto-activate inside the space, where only its members see it — it is NOT on the public board. Review submissions and pick winners at admin_url."
            : "Campaign is generating its brief (usually ready in 2–5 minutes) and will auto-activate. Share public_url with the community; review submissions and pick winners at admin_url.",
          next_step:
            "Creators are paid from a cash bounty the user deposits — that is what brings submissions in. Ask the user for a pool size, then set_content_bounty (preview first) and give them its fund_url.",
        });
      } catch (error) {
        // Surface actionable API errors (e.g. insufficient credits) verbatim.
        return toolError(error, "Content-campaign launch failed");
      }
    }
  );
  // ─── set_content_bounty (free; the USER deposits at fund_url) ─────────────
  server.registerTool(
    "set_content_bounty",
    {
      title: "Set the cash bounty for a content campaign",
      description:
        "A content campaign pays its creators from a cash prize pool the user deposits (the bounty); the best submissions, ranked by the owner, win it. Free — this sets the pool, it moves no money. TWO STEPS ON PURPOSE: (1) call WITHOUT confirmed: nothing is saved; you get the exact numbers — pool, the platform fee on top, total_due, and what each rank wins. Show them to the user. (2) Only after the user says yes, call again with confirmed:true: the pool is saved and you get fund_url — give that link to the user: it opens the campaign page at the deposit step, where they pay by card or USDC (signed in as the owner). The bounty is live once they deposit; check with get_content_campaign_results. Default token USDC; default split 1st 30% · ranks 2–5 20% · ranks 6–20 50% — for a small pool, suggest fewer winners so each prize is worth winning. A funded pool cannot be changed.",
      inputSchema: {
        campaign_id: z.string().describe("Campaign UUID from create_content_campaign"),
        pool_amount: z
          .number()
          .positive()
          .describe("Prize pool paid to winners, in whole tokens (USDC ≈ dollars). The platform fee is added on top."),
        token: z.string().optional().describe("Token ticker, default USDC"),
        tiers: z
          .array(
            z.object({
              rank_start: z.number().int().min(1).describe("First rank this tier pays (1 = winner)"),
              rank_end: z.number().int().min(1).describe("Last rank this tier pays, inclusive (same as rank_start for a single rank)"),
              percent: z.number().positive().describe("Share of the pool for this band, split evenly across its ranks"),
            })
          )
          .optional()
          .describe("Prize bands from rank 1, no gaps, summing to 100. Omit for the default split."),
        confirmed: z
          .boolean()
          .optional()
          .describe("Leave unset to preview. Set true ONLY after the user agreed to the numbers from the preview."),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        const dryRun = args.confirmed !== true;
        const r = await api.setContentBounty({
          callerUserId: userId,
          campaignId: args.campaign_id,
          poolAmount: args.pool_amount,
          token: args.token,
          tiers: args.tiers,
          dryRun,
        });
        return textResult({
          saved: !dryRun,
          bounty: r.bounty,
          ...(dryRun ? {} : { fund_url: r.fund_url }),
          next_step: dryRun
            ? "Preview only — nothing saved. Show the user the pool, the fee, total_due and what each rank wins. On a yes, call again with confirmed:true."
            : `Saved. Give the user fund_url: they deposit ${r.bounty?.total_due ?? ""} ${r.bounty?.token ?? ""} there${r.bounty?.card_payment ? " by card or USDC" : " on-chain"}, signed in as the campaign owner. You cannot pay for them.`,
        });
      } catch (error) {
        return toolError(error, "Could not set the bounty");
      }
    }
  );

  // ─── get_content_campaign_results (free / read-only) ──────────────────────
  server.registerTool(
    "get_content_campaign_results",
    {
      title: "Content campaign results",
      description:
        "See what a content campaign actually produced: how many people submitted, the LIVE links to the content they published, which submissions were approved or rejected, and any winners picked. Free and read-only — safe to poll. This is how you close the loop on create_content_campaign; without it you only know a campaign was paid for, not whether it worked. Right after launch expect state 'processing' (the AI brief is still generating) and zero submissions — that is normal, not a failure. Accepts the campaign UUID or its public campaign number.",
      inputSchema: {
        campaign_id: z
          .string()
          .describe("Campaign UUID or public campaign number from create_content_campaign"),
        status: z
          .enum(["pending", "approved", "rejected"])
          .optional()
          .describe("Only return submissions in this review state"),
        limit: z
          .number()
          .int()
          .min(1)
          .max(100)
          .optional()
          .describe("Submissions per page (default 50)"),
        offset: z.number().int().min(0).optional().describe("Pagination offset"),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ campaign_id, status, limit, offset }, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        const result = await api.getContentCampaignResults({
          callerUserId: userId,
          campaignId: campaign_id,
          status,
          limit,
          offset,
        });

        const { counts, campaign } = result;
        // The bounty (cash pool) is what creators compete for — a campaign
        // with no funded pool explains its own silence. Best effort.
        const bounty = await api.getContentBounty(userId, campaign.id).catch(() => null);
        // Steer the agent away from reporting raw totals as success: a pile of
        // pending submissions is unreviewed work, not delivered content.
        const note =
          campaign.state === "processing"
            ? "The campaign is still generating its brief and is not live yet — no submissions are expected. Check again in a few minutes."
            : counts.total === 0
              ? campaign.is_accepting_submissions
                ? "Live, but nobody has submitted yet. Share the public_url — a campaign nobody sees gets no submissions."
                : "This campaign ended without a single submission. Say so plainly and treat the credits as spent."
              : `${counts.approved} approved, ${counts.pending} awaiting review, ${counts.rejected} rejected out of ${counts.total}. Only approved submissions count as delivered content — report pending as unreviewed, never as results.`;

        return textResult({
          ...result,
          ...(bounty
            ? {
                bounty: bounty.bounty,
                ...(bounty.bounty?.funded ? {} : { fund_url: bounty.fund_url }),
                bounty_note: !bounty.bounty
                  ? "No bounty yet — creators have no cash prize to compete for. Offer set_content_bounty."
                  : bounty.bounty.funded
                    ? "Bounty funded."
                    : "Bounty set but NOT funded — the user deposits it at fund_url.",
              }
            : {}),
          user_note: note,
          ...(await scaleHint(userId, "content_campaign")),
          reading_guide:
            "Use `state`, not `raw_status` — a campaign past its end date reads 'ended' even while raw_status still says 'active'. `post_url` is the live content a participant published; open it to judge quality. Winner selection happens in the web app.",
        });
      } catch (error) {
        return errorResult(
          error instanceof Error
            ? error.message
            : "Content-campaign results fetch failed"
        );
      }
    }
  );
}
