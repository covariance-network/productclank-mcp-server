/**
 * Participation domain — the connected user EARNS by doing campaign work.
 *
 * find_opportunities (free) → hold_opportunity (10-min hold, one at a time) →
 * the user posts a drafted reply from their own X account → submit_participation (attributes + verifies + awards) →
 * get_earnings (free). join_space (free) puts the user in a community's space
 * by invite code. The submitted reply must be posted by the user's linked
 * X handle — the backend author-matches it before awarding anything.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ToolProfile } from "./index.js";
import { z } from "zod";
import * as api from "../lib/api/index.js";
import { getUserId, textResult, errorResult, toolError, NOT_AUTHED, type ToolExtra } from "./_shared.js";

// One description names the like/repost actions, which the creator profile does
// not serve (they are proved and rewarded in the web app, never here), so the
// registrar is profile-aware. See ./index.ts.
export function registerParticipationTools(
  server: McpServer,
  profile: ToolProfile = "full"
): void {
  const screenshotActions =
    profile === "creator"
      ? ""
      : " Likes and reposts are proved with a screenshot and stay in the web app (app.productclank.com/feed).";

  server.registerTool(
    "find_opportunities",
    {
      title: "Find earning opportunities",
      description:
        "Browse unclaimed drafts from active campaigns the connected user can earn from — the public network AND the private spaces (distribution squads) the user is a member of, in one list, newest first. To see ONE space, pass space_id: never conclude a space has no drafts from the unfiltered list, because its drafts can be past the first page. An item from a space carries `campaign.space` (id, name): say which space it is from, and that it pays Stars inside that space. Each item is a real social post plus a pre-drafted text, with the `platform` it lives on (X, Reddit, YouTube, LinkedIn) and an `actionType` — `reply` (post it as a reply under the target post) or `quote` (X only: post it as a QUOTE of the target post, the text above the quoted post, from the user's own account). Free, read-only. Flow: the user picks an opportunity → call hold_opportunity on it (a 10-minute hold so no one else posts the same draft; one hold at a time) → the user edits and approves the text and posts it from their own account → call submit_participation with the URL of what they posted. Drafts other members are holding are not listed; the user's own live hold carries `heldUntil`. The user needs that platform's handle linked on their ProductClank profile for the reward to be attributable. Each draft carries `reward` — what it pays THIS user: use its `label` (e.g. \"2 Stars\", \"20 points + 4,000 $PRO\") when you describe the reward, never a number of your own; `withheld` set means it pays this user nothing (they own the campaign, or it is unfunded) — say so; `reward: null` means unknown, so do not mention a reward at all. To send a person to an opportunity, use the item's `appUrl` (a ProductClank page that opens the claim dialog; they must be signed in, and a member for a space item) — never `tweetUrl`, because work done outside ProductClank is not counted. `campaign.endsAt` is when the campaign stops (null = no end date)." +
        screenshotActions,
      inputSchema: {
        limit: z.number().int().min(1).max(100).optional().describe("Default 25"),
        offset: z.number().int().min(0).optional().describe("Pagination offset (default 0)"),
        campaign_id: z.string().optional().describe("Restrict to one campaign"),
        space_id: z
          .string()
          .optional()
          .describe(
            "Only this private space's drafts (space_id from join_space, or campaign.space.id on an item). Use it whenever the user asks about ONE space or squad: the unfiltered list is newest first across everything, so a space's older drafts can be past the first page."
          ),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ limit, offset, campaign_id, space_id }, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        // No action filter: the backend serves only what an agent can finish by
        // URL (AGENT_COMPLETABLE_ACTION_TYPES = reply + quote). Likes and
        // reposts are proved by an uploaded screenshot, which this connector
        // has no way to produce, and never reach this feed. Attribution runs
        // off the user's linked handle for the item's platform.
        const result = await api.getParticipationFeed({
          callerUserId: userId,
          limit,
          offset,
          campaignId: campaign_id,
          spaceId: space_id,
        });
        return textResult({
          posts: result.posts,
          // `total` is an upper bound (it counts posts before action-type
          // filtering), so an empty page can carry a non-zero total. Trigger
          // on what was actually returned, or the note never fires in the one
          // case it exists for.
          matching: result.matching ?? result.posts.length,
          total: result.total,
          // The list is one page. Say so, or a space whose drafts sit on a
          // later page reads as "nothing there".
          ...(result.total > (offset ?? 0) + (limit ?? 25)
            ? {
                more_available: true,
                next_offset: (offset ?? 0) + (limit ?? 25),
                paging_note:
                  "This is one page, newest first. More items exist: call again with offset = next_offset, or pass space_id to see one space only.",
              }
            : {}),
          ...(result.posts.length === 0
            ? {
                user_note:
                  "No reply or quote-post opportunities are open right now. This is not an error — the open tasks at the moment may all be likes, bookmarks or reposts, which are proved with a screenshot and can only be done in the web app (app.productclank.com/feed). Worth checking back after new campaigns run discovery.",
              }
            : {}),
        });
      } catch (error) {
        return toolError(error, "Feed fetch failed");
      }
    }
  );

  server.registerTool(
    "hold_opportunity",
    {
      title: "Hold a draft while the user posts it",
      description:
        "Hold one draft from find_opportunities for the connected user for 10 minutes, so no other member posts the same reply. Call it when the user has PICKED a draft and is about to post — not to reserve work for later. Returns the draft text and `held_until`. One hold at a time: if the user already holds another draft, this fails with too_many_holds — submit that one (submit_participation) or release it (release_opportunity) first. Calling it again on the same draft restarts the 10 minutes. already_reserved means another member holds it or it was just claimed: offer another draft. Free. Never post for the user: they edit, approve and post it from their own account.",
      inputSchema: {
        reply_id: z.string().describe("The draft's id from find_opportunities"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ reply_id }, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        const result = await api.holdOpportunity({ callerUserId: userId, replyId: reply_id });
        return textResult({
          reply_id: result.replyId,
          draft_text: result.replyText,
          action_type: result.actionType,
          held_until: result.heldUntil,
          hold_seconds: result.holdSeconds,
          next_step:
            "Show the draft to the user. They edit it if they want, approve it, and post it from their own account before held_until. Then call submit_participation with the URL. If they skip it, call release_opportunity.",
        });
      } catch (error) {
        return toolError(error, "Hold failed");
      }
    }
  );

  server.registerTool(
    "release_opportunity",
    {
      title: "Release a held draft",
      description:
        "Release the connected user's hold on a draft they decided not to post, so other members can take it and the user can hold another. Only ever frees the user's own hold; `released: false` means there was no live hold of theirs on it (it lapsed or was claimed). Free.",
      inputSchema: {
        reply_id: z.string().describe("The held draft's id"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ reply_id }, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        const result = await api.releaseOpportunity({ callerUserId: userId, replyId: reply_id });
        return textResult({ reply_id: result.replyId, released: result.released });
      } catch (error) {
        return toolError(error, "Release failed");
      }
    }
  );

  server.registerTool(
    "submit_participation",
    {
      title: "Submit a posted reply or quote post to earn",
      description:
        "Submit the URL of what the connected user posted for an opportunity (reply_id from find_opportunities; hold it first with hold_opportunity). Submitting ends the hold. Works for X, Reddit, YouTube and LinkedIn replies, and X quote posts (actionType `quote`: pass the URL of the user's own quote post, NOT the original — the backend checks it was posted by their linked X handle and that it actually quotes the target post; a plain tweet or a quote of something else is rejected). Every claim is attributed to the user's handle for that platform. A handle already on their ProductClank profile always wins. If none is linked yet: on X it is linked from the author of the submitted post (or pass x_handle); on LinkedIn, Reddit and YouTube ask the user for theirs and pass linkedin_handle / reddit_handle / youtube_handle — a LinkedIn comment link does not say who wrote it. X posts are also author-verified against the live post at submit time; the others are verified afterwards by the same checks that cover web submissions. If a needed handle is missing the call fails saying which one to add; x_handle_taken means another account already holds that X handle. Awards points, and credits when the campaign grants them. Rejected submissions add strikes (3 strikes = blocked), so only submit replies the user actually posted.",
      inputSchema: {
        reply_id: z.string().describe("The reply draft's id from find_opportunities"),
        reply_url: z.string().url().describe("URL of the reply (or, for a quote opportunity, the quote post) the user posted"),
        x_handle: z.string().min(1).optional().describe("The user's X handle. Only needed if it is not on their profile and differs from the post author; omit it normally"),
        linkedin_handle: z.string().min(1).optional().describe("The user's LinkedIn profile URL (linkedin.com/in/…) or slug. Pass it on a LinkedIn claim when the profile has none"),
        reddit_handle: z.string().min(1).optional().describe("The user's Reddit username. Pass it on a Reddit claim when the profile has none"),
        youtube_handle: z.string().min(1).optional().describe("The user's YouTube channel handle. Pass it on a YouTube claim when the profile has none"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    },
    async ({ reply_id, reply_url, x_handle, linkedin_handle, reddit_handle, youtube_handle }, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        const result = await api.submitParticipation({
          callerUserId: userId,
          replyId: reply_id,
          replyUrl: reply_url,
          xHandle: x_handle,
          linkedinHandle: linkedin_handle,
          redditHandle: reddit_handle,
          youtubeHandle: youtube_handle,
        });
        return textResult({
          message: result.message,
          points_awarded: result.pointsAwarded ?? 0,
          credits_awarded: result.creditsAwarded ?? 0,
          next_step: "Call get_earnings to see the user's running totals.",
        });
      } catch (error) {
        return toolError(error, "Submission failed");
      }
    }
  );

  server.registerTool(
    "join_space",
    {
      title: "Join a distribution squad with an invite code",
      description:
        "Join a ProductClank space (a community's distribution squad) for the connected user with the invite code its leader shared. Use it when the user says they were invited to a squad, a space or a community and gives a code. After the join, the space's work is listed for the user: reply and quote drafts in find_opportunities (campaign.space set) and content or take-action campaigns in find_open_campaigns (is_community: true). The user chooses which ones to help with. Calling it again for a space the user is already in is safe (already_member: true). Free. invalid_code means no space has that code: ask the user to check it with the person who invited them.",
      inputSchema: {
        invite_code: z.string().min(1).describe("The invite code the space leader shared (letters and digits; case does not matter)"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ invite_code }, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        const result = await api.joinSpace({ callerUserId: userId, inviteCode: invite_code });
        return textResult({
          space_id: result.space_id,
          space_name: result.space_name,
          role: result.role,
          already_member: result.already_member,
          space_url: result.space_url,
          next_step:
            "Show the user what this space is working on now: call find_opportunities with this space_id (it returns only this space's drafts) and find_open_campaigns (campaigns from it carry is_community: true and this space_id). Do not say a space has no drafts from the unfiltered list alone.",
        });
      } catch (error) {
        return toolError(error, "Join failed");
      }
    }
  );

  server.registerTool(
    "find_open_campaigns",
    {
      title: "Find campaigns to participate in",
      description:
        "Discover content and take-action campaigns the connected user can join and earn from: every active public campaign plus campaigns from communities the user belongs to. Each item has a kind — 'content' (create a post/thread/video about the product) or 'take_action' (do a concrete action like voting or starring, with URL/description proof). Items with participation 'human_only' are WATCH QUIZZES: the user watches a video to the end and answers one question on the quiz page (points, sometimes $PRO, for a right answer). Offer them to the user with watch_quiz.quiz_url and watch_quiz.how_to_participate — the user does them, you never submit them. Free, read-only. Follow with get_campaign_brief before doing any work.",
      inputSchema: {
        limit: z.number().int().min(1).max(100).optional().describe("Default 25"),
        kind: z.enum(["content", "take_action"]).optional().describe("Filter by campaign kind"),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ limit, kind }, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        const result = await api.listOpenCampaigns({ callerUserId: userId, limit, kind });
        return textResult({ campaigns: result.campaigns, total: result.total });
      } catch (error) {
        return toolError(error, "Campaign discovery failed");
      }
    }
  );

  server.registerTool(
    "get_campaign_brief",
    {
      title: "Read a campaign's participation brief",
      description:
        "The full brief for one campaign: what to create or do (action message, brief sections, content types), how submissions are judged (eligibility + selection criteria), rewards, deadline, and how many submissions the user has left. Free, read-only. If the brief links external instructions (e.g. a skill file), fetch and follow them. Then: create the content or take the action WITH the user, and call submit_campaign_work with the proof. Exception — participation 'human_only' (a watch quiz): give the user watch_quiz.quiz_url and the steps; they watch and answer on that page, and there is nothing to submit. watch_quiz.my_status says if they already started or answered.",
      inputSchema: {
        campaign_id: z.string().describe("Campaign id from find_open_campaigns"),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ campaign_id }, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        return textResult(await api.getCampaignBrief({ callerUserId: userId, campaignId: campaign_id }));
      } catch (error) {
        return toolError(error, "Brief fetch failed");
      }
    }
  );

  server.registerTool(
    "submit_campaign_work",
    {
      title: "Submit campaign participation proof",
      description:
        "Submit the user's work for a campaign. Three ways to prove it, and any one is enough: proof_url (content they published or an action they took), media_url (a hosted image or video made for the task — the ad-hoc creative case: a demo clip, a mockup, a designed asset), and description (max 500 chars). Media must already be hosted somewhere public and reachable — this API takes links, never uploads; a direct image link is shown to the reviewer inline, anything else (a video, a Loom) is shown as a link they open. If a URL is an X post it must be published by the user's linked X handle (author-verified); other URLs are accepted as-is. Lands as PENDING — the campaign owner reviews and rewards ship on approval (community campaigns pay Stars, public ones leaderboard points). Duplicate URLs are rejected. Check status afterward with get_my_submissions. ACTION CAMPAIGNS (get_campaign_brief shows kind 'action_tasks' and a tasks list): pass task_id — an exclusive task must be claimed first (claim_task) — and the proof the task asks for: proof_url (a link to the post / listing / comment) and/or screenshot_url (from upload_proof_screenshot).",
      inputSchema: {
        campaign_id: z.string().describe("Campaign id from find_open_campaigns"),
        proof_url: z
          .string()
          .url()
          .optional()
          .describe("URL of the published content or action proof (X post, video, voting page, …)"),
        media_url: z
          .string()
          .url()
          .optional()
          .describe(
            "Public URL of an image or video produced for the task. Must already be hosted (upload it wherever the user keeps files first) — direct image links render inline for the reviewer; videos and Loom-style links show as a link."
          ),
        description: z
          .string()
          .max(500)
          .optional()
          .describe("What was done, or context for the reviewer"),
        task_id: z.string().optional().describe("Action campaigns only (required there): the task this proof is for"),
        screenshot_url: z
          .string()
          .url()
          .optional()
          .describe("Action campaigns: a screenshot from upload_proof_screenshot"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    },
    async ({ campaign_id, proof_url, media_url, description, task_id, screenshot_url }, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        const result = await api.submitCampaignWork({
          callerUserId: userId,
          campaignId: campaign_id,
          castUrl: proof_url,
          mediaUrl: media_url,
          description,
          taskId: task_id,
          screenshotUrl: screenshot_url,
        });
        return textResult(result.data);
      } catch (error) {
        return toolError(error, "Submission failed");
      }
    }
  );

  server.registerTool(
    "get_my_submissions",
    {
      title: "Check campaign submission status",
      description:
        "The connected user's submissions to one campaign: pending / approved / rejected, with the reviewer's notes. Free, read-only. Use to report outcomes back to the user after submit_campaign_work.",
      inputSchema: { campaign_id: z.string().describe("Campaign id from find_open_campaigns") },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ campaign_id }, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        return textResult(
          await api.getMyCampaignSubmissions({ callerUserId: userId, campaignId: campaign_id })
        );
      } catch (error) {
        return toolError(error, "Status fetch failed");
      }
    }
  );

  server.registerTool(
    "get_earnings",
    {
      title: "Check participation earnings",
      description:
        "The connected user's participation totals: points, credit balance, and reply stats (submitted / approved / rejected / strikes) for work submitted through this connector. Free, read-only.",
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (_args, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        const result = await api.getEarnings({ callerUserId: userId });
        return textResult({
          points: result.points,
          credits: result.credits,
          replies: result.replies,
        });
      } catch (error) {
        return toolError(error, "Earnings fetch failed");
      }
    }
  );
}
