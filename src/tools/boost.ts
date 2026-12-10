/**
 * Boost domain — rally the community to engage with a specific social post.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import * as api from "../lib/api/index.js";
import { getUserId, textResult, errorResult, toolError, NOT_AUTHED, type ToolExtra } from "./_shared.js";
import { quizDurationSchema, quizMaxAnswersSchema, quizQuestionsSchema } from "./watchQuiz.js";

/**
 * Announce the `bookmarks` action (v0.9.13) in the RESULT of an X likes/repost
 * boost: sessions whose tool definitions predate the release never see the new
 * enum value in the schema, but results always come from the live server.
 */
function bookmarksTip(platform: string, actionType: string): { bookmarks_tip?: string } {
  if (platform !== "twitter" || (actionType !== "likes" && actionType !== "repost")) return {};
  return {
    bookmarks_tip:
      "New on X: boost_post with action_type 'bookmarks' — 10 community bookmarks for 300 credits. Bookmarks lift a post's visibility on X. Also available in the web app's boost form.",
  };
}

/** Largest `count` each action accepts (the API enforces the same limits). */
const COUNT_MAX = {
  replies: 10,
  quote: 10,
  likes: 300,
  repost: 100,
  bookmarks: 100,
} as const;

export function registerBoostTools(server: McpServer): void {
  server.registerTool(
    "boost_post",
    {
      title: "Boost a social post",
      description:
        "Rally the ProductClank community to engage with ONE social post. Spends credits. action_type picks the engagement: replies or quote posts (AI-drafted; a quote is a repost with the member's own text, the highest reach), likes, repost or bookmarks. `count` sets the size and the price (check_balance). Works on X, Instagram, TikTok, LinkedIn, Reddit, Farcaster and YouTube; the platform is read from the URL. No product is needed. Options: space_id (members only), spread_over_hours, watch_quiz (video posts). Confirm the action and its credit cost with the user before calling. When the user asks how it went, call get_campaign_results with the returned campaign_id BEFORE suggesting another boost.",
      inputSchema: {
        post_url: z
          .string()
          .url()
          .describe("Full URL of the post to boost (any supported platform)"),
        product_id: z
          .string()
          .optional()
          .describe(
            "Optional product UUID (from search_products or create_product): tailors the replies with the product's name. Omit for a tweet-first boost."
          ),
        action_type: z
          .enum(["replies", "likes", "repost", "quote", "bookmarks"])
          .optional()
          .describe(
            "How the community engages. Default: replies. Reposts are Twitter/Farcaster only; quote posts (repost with the member's own drafted text) and bookmarks (members save the post, which lifts its visibility) are X only; YouTube takes replies and likes."
          ),
        reply_guidelines: z
          .string()
          .optional()
          .describe(
            "Optional guidance for the tone and content of community replies or quote posts"
          ),
        count: z
          .number()
          .int()
          .min(1)
          .max(300)
          .optional()
          .describe(
            "How many, billed per item (price per action, and the lower space price: check_balance). The limit depends on action_type: replies / quote 1–10 (default 10); likes 1–300 (default 30); repost / bookmarks 1–100 (default 10). A count above the action's limit is refused."
          ),
        spread_over_hours: z
          .number()
          .int()
          .min(2)
          .max(72)
          .optional()
          .describe(
            "Optional — pace delivery over this many hours instead of releasing every slot at once. One goes out now, the rest drip out 1–2 per hour. Minimum is ceil((items − 1) / 2) + 1 hours (3 items → 2, 10 → 6). Omit for immediate delivery. Same price."
          ),
        post_text: z
          .string()
          .optional()
          .describe(
            "Optional — the post's text or caption, if you already have it. Skips the server-side fetch. A TikTok under ~1 minute old has no caption yet: without this the boost is still created, and drafts and the charge follow once TikTok publishes the caption (result: waiting_for_post_text)."
          ),
        watch_quiz: z
          .object({
            questions: quizQuestionsSchema,
            duration_sec: quizDurationSchema,
            max_answers: quizMaxAnswersSchema,
          })
          .optional()
          .describe(
            "Optional 'Watch & answer' on a TikTok / YouTube / Instagram Reel video: a linked 24h watch quiz. Billed per correct answer up to max_answers (default 20), separate from credits_used (price: check_balance). Get the questions and answers from the user, or from suggest_quiz_questions."
          ),
        space_id: z
          .string()
          .optional()
          .describe(
            "Optional — run the boost MEMBERS-ONLY in this space (id from list_spaces): only its members see and take the slots, they earn Stars, and the space is pinged; nothing reaches the ProductClank network. `count` is capped at the space's member count (one slot per member) and billed for that size — the result says so in capped_to_members. Ask the user \"the ProductClank network or only <space>'s members?\" when list_spaces shows a space. Omit for the ProductClank network."
          ),
      },
      annotations: {
        readOnlyHint: false,
        // Additive: creates a NEW boost campaign; never deletes/overwrites
        // existing data. (Spends credits, but destructiveHint models data
        // destruction, not cost — the description handles the spend warning.)
        destructiveHint: false,
        openWorldHint: true,
      },
    },
    async ({ post_url, product_id, action_type, reply_guidelines, count, post_text, spread_over_hours, watch_quiz, space_id }, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      // The schema's 300 is the likes ceiling; the other actions stop lower.
      // Refuse here with the real limit instead of sending a call that cannot run.
      const action = action_type ?? "replies";
      const maxCount = COUNT_MAX[action];
      if (count !== undefined && count > maxCount) {
        return errorResult(
          `count ${count} is above the limit for ${action}: 1–${maxCount}. Nothing was created or charged — call again with a count in range.`
        );
      }
      try {
        const result = await api.boostPost({
          callerUserId: userId,
          postUrl: post_url,
          productId: product_id,
          actionType: action,
          replyGuidelines: reply_guidelines,
          count,
          postText: post_text,
          spreadOverHours: spread_over_hours,
          watchQuiz: watch_quiz,
          spaceId: space_id,
        });
        return textResult({
          campaign_url: result.campaign.url,
          campaign_number: result.campaign.campaign_number,
          platform: result.campaign.platform,
          action_type: result.campaign.action_type,
          items_generated: result.items_generated,
          items_expected: result.items_expected,
          credits_used: result.credits.credits_used,
          credits_remaining: result.credits.credits_remaining,
          is_reboost: result.campaign.is_reboost,
          reach: result.campaign.space_id ? "space members only" : "ProductClank network",
          // Name the space it lives in: a public boost is in the ProductClank
          // network space, so "no space_id" must not read as "no space".
          space: describeBoostSpace(result.campaign),
          ...(result.capped_to_members && { capped_to_members: result.capped_to_members }),
          ...(result.delivery?.mode === "paced" && { delivery: result.delivery }),
          ...(result.watch_quiz && { watch_quiz: result.watch_quiz }),
          ...bookmarksTip(result.campaign.platform, result.campaign.action_type),
          ...(result.waiting_for_post_text && {
            waiting_for_post_text: true,
            credits_pending: result.credits.credits_pending,
            note: result.message,
          }),
        });
      } catch (error) {
        // Surface actionable API errors (e.g. insufficient credits) verbatim.
        return toolError(error, "Boost failed");
      }
    }
  );
}

/** One line for the agent: which space the boost lives in, and who can take it. */
function describeBoostSpace(campaign: {
  space_id?: string | null;
  space?: { id: string; name: string | null; members_only: boolean } | null;
}): string {
  const space = campaign.space;
  if (space && space.members_only) {
    return `${space.name ?? space.id}: members only`;
  }
  if (!space && campaign.space_id) {
    return `${campaign.space_id}: members only`;
  }
  return `${space?.name ?? "ProductClank network"}: the ProductClank network, open to every ProductClank member`;
}
