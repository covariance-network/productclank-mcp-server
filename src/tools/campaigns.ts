/**
 * Campaigns domain — the full "grow this product" loop.
 *
 * analyze_url (3 cr, only if you cannot browse) → create_campaign (10 cr) →
 * run_research (free) → generate_posts (12 cr/post)
 * → get_posts (free) → review_posts (2 cr/post) → regenerate_replies (5 cr/reply)
 * → add_delegate (free, hands the campaign to a human in the webapp).
 *
 * And the operate half, all free: get_campaign_activity (what's new since the
 * last check) → get_campaign_results (spend vs outcomes) → update_campaign
 * (keywords, sources, relevance bar, pause, visibility).
 *
 * Visibility is the one decision the owner must actually make, so it travels
 * with the results as a `decision_offer` (see ./_shared.ts) rather than only in
 * a tool description the user never sees.
 */

/**
 * The distribution choice, offered rather than warned about: private is the
 * default because it is reversible and cheap, but community distribution is the
 * product's actual value — an agent that never surfaces it leaves the campaign
 * as a drafts folder.
 *
 * The community option carries live proof (posted-reply counts and real URLs,
 * computed at call time) because "network members will post these" is exactly
 * the claim a new user has no reason to believe — and the network is the one
 * thing a plain LLM session can't replicate.
 */
function distributionOffer(
  isPublic: boolean,
  adminUrl: string,
  evidence: DistributionEvidence | null
): DecisionOffer {
  return {
    question:
      "Who posts these replies — you, or the ProductClank community?",
    options: [
      {
        choice: "You post them (private)",
        what_happens:
          "Drafts stay in the workbench; the user reviews and posts the ones they like from their own accounts. Nothing goes out on its own.",
        cost: "No extra credits beyond discovery (12 credits per post found).",
        best_for: "LinkedIn and Reddit: replies from the user's own account get the best results there — recommend this option on those platforms.",
      },
      {
        choice: "The community posts them for you (public)",
        what_happens:
          "The drafts enter the ProductClank earn feed, where network members claim them and post from their own accounts — real reach without the user doing the posting. The user reviews the proof of each posted reply in the workbench.",
        cost: "Credits per network-posted reply, on top of discovery.",
        ...(evidence
          ? {
              // Public links only. Platform volumes (replies posted, active
              // members) are internal and never leave the server.
              evidence: {
                recent_live_examples: evidence.live_examples,
                note: "Real replies community members posted recently — share an example link or two so the user sees what the community's posts look like.",
              },
            }
          : {}),
      },
    ],
    current: isPublic
      ? "The community posts them for you (public)"
      : "You post them (private)",
    how_to_apply: `Ask the user which they want, then call update_campaign with the matching \`visibility\` — it takes effect immediately, including for drafts already found. They can also toggle it in the workbench: ${adminUrl}`,
  };
}

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ToolProfile } from "./index.js";
import { z } from "zod";
import * as api from "../lib/api/index.js";
import { ApiError } from "../lib/api/client.js";
import { scaleHint } from "./scaleHint.js";
import { dailyUpdate, dashboardUrl, HOW_TO_SHOW_POSTS } from "./dailyUpdate.js";
import { waitForRunChange, type ProgressExtra } from "./runWait.js";
import {
  getNetworkEvidence,
  type DistributionEvidence,
} from "../lib/networkEvidence.js";
import {
  getUserId,
  textResult,
  errorResult,
  toolError,
  NOT_AUTHED,
  type ToolExtra,
  type DecisionOffer,
} from "./_shared.js";

/**
 * Research writes findings; only the enabled sources read them. Expanded
 * keywords and exclude terms apply on their own, but phrases, key accounts,
 * lists and competitors sit unused until their source is switched on — which
 * an agent has no reason to mention unless the result says so. Hence: report
 * what is dormant, and offer to turn it on.
 */
interface SourceStatus {
  active_sources?: string[];
  dormant_until_enabled?: { source: string; finding: string }[];
  analysis?: Record<string, unknown>;
}

/**
 * Feature hint carried in tool RESULTS, not only in tool definitions. Clients
 * load tool definitions once per conversation, so a long-lived session can miss
 * a new parameter; results always come from the live server. So each new
 * capability is also announced here, with a web fallback that works on any
 * schema. Shown only while the digest is off.
 */
function digestTip(adminUrl: string): { digest_tip: string } {
  return {
    digest_tip: `The user can get these posts by email: a daily digest (06:00 UTC, only on days with new posts) sends the owner and every delegate the new posts with their draft replies, so they can reply without opening the app. Offer it. Turn it on with update_campaign digest_enabled:true, or with the "Daily digest email" toggle in the campaign's Settings: ${adminUrl}/settings`,
  };
}

/** Said when a new campaign starts with the digest on: nobody should learn of it from their inbox. */
const DIGEST_ON_NOTE =
  "The daily email is on: around 06:00 UTC, on days with new posts, the user (and anyone added with add_delegate) gets each new post with its link and draft reply. Tell them so, and that they can stop it with the link in the email or by asking you (update_campaign digest_enabled:false).";

/** digestTip unless the campaign already has the digest on (or can't be read). */
async function digestTipIfOff(
  userId: string,
  campaignId: string,
  adminUrl: string
): Promise<{ digest_tip?: string }> {
  try {
    const { campaign } = await api.getCampaign({ callerUserId: userId, campaignId });
    return campaign.digest_enabled === true ? {} : digestTip(adminUrl);
  } catch {
    return {};
  }
}

/** The daily task to offer when a schedule goes on, plus the email if it is off. */
async function scheduleFollowUp(userId: string, campaignId: string): Promise<Record<string, unknown>> {
  const campaign = await api
    .getCampaign({ callerUserId: userId, campaignId })
    .then((r) => r.campaign)
    .catch(() => null);
  return {
    ...dailyUpdate({ ...campaign, id: campaignId }, { justScheduled: true }),
    ...(campaign && campaign.digest_enabled !== true ? digestTip(dashboardUrl(campaignId)) : {}),
  };
}

function dormantFindings(result: SourceStatus): { source: string; count: number }[] {
  const analysis = result.analysis ?? {};
  return (result.dormant_until_enabled ?? [])
    .map((entry) => {
      const found = analysis[entry.finding];
      return { source: entry.source, count: Array.isArray(found) ? found.length : 0 };
    })
    .filter((entry) => entry.count > 0);
}

function researchResult(result: SourceStatus & Record<string, unknown>) {
  const dormant = dormantFindings(result);
  if (dormant.length === 0) {
    return textResult({
      ...result,
      user_note:
        "The expanded keywords and exclusion terms from this analysis are applied automatically on the next generate_posts run — nothing else to switch on.",
    });
  }
  // "1 competitors" reads like a bug in the middle of an offer.
  const summary = dormant
    .map((d) => `${d.count} ${d.count === 1 ? d.source.replace(/s$/, "") : d.source}`)
    .join(", ");
  return textResult({
    ...result,
    user_note: `The expanded keywords and exclusion terms apply automatically. But this analysis also found ${summary} that the campaign is NOT using — those sources are switched off, so discovery ignores them. Tell the user what was found and offer to turn them on; it is free and takes one call.`,
    decision_offer: {
      question: `Research found ${summary} the campaign isn't searching. Turn those on?`,
      options: [
        {
          choice: `Turn on ${dormant.map((d) => d.source).join(" + ")}`,
          what_happens:
            "Discovery starts searching those sources as well as keywords — usually more posts, and different ones (people the product's audience follows, phrases they actually use).",
          cost: "Free to enable. The next generate_posts run still costs 12 credits per post it finds, and finding more posts means it finds more.",
        },
        {
          choice: "Keep it keyword-only",
          what_happens:
            "Discovery stays narrow and predictable. The findings stay saved and can be enabled any time.",
          cost: "Nothing.",
        },
      ],
      current: `Active sources: ${(result.active_sources ?? ["keywords"]).join(", ")}`,
      how_to_apply:
        "Call update_campaign with sources: [\"keywords\", …the ones they approved].",
    },
  });
}

/**
 * The backend refuses to enable a schedule without an explicit yes and returns
 * 400 `confirmation_required` with the cost projection attached. Recognising
 * that shape is what lets the tool present it as a decision instead of an error.
 */
interface ConfirmationRequiredBody {
  error: "confirmation_required";
  projection: {
    runs_per_day: number;
    posts_per_run: number;
    projected_daily_credits: number;
    projected_monthly_credits: number;
    days_of_runway: number | null;
    notes?: string[];
  };
  credit_balance?: number | null;
  daily_spend_limit_credits?: number | null;
  proposed?: unknown;
  current?: unknown;
  limits?: unknown;
  blockers?: string[];
}

function isConfirmationRequired(body: unknown): body is ConfirmationRequiredBody {
  return (
    typeof body === "object" &&
    body !== null &&
    (body as { error?: unknown }).error === "confirmation_required" &&
    typeof (body as { projection?: unknown }).projection === "object" &&
    (body as { projection?: unknown }).projection !== null
  );
}

// One description names boost (an engagement-signal tool the creator profile
// does not serve), so the registrar is profile-aware. See ./index.ts.
export function registerCampaignTools(
  server: McpServer,
  profile: ToolProfile = "full"
): void {
  const campaignKinds = profile === "creator" ? "discovery" : "discovery/boost";

  server.registerTool(
    "list_spaces",
    {
      title: "List the spaces a campaign can run in",
      description:
        "The user's spaces (communities) where a campaign can run MEMBERS-ONLY: spaces they own, may create campaigns in, or run as a delegate, with each space's member count. Free. Call it BEFORE creating any campaign (boost_post, create_campaign, create_content_campaign, create_action_campaign, create_watch_quiz, create_ai_visibility_check, launch_tiktok_campaign): if it lists a space, ask the user \"the ProductClank network, or only <space name>'s members?\" — a campaign cannot move between the two after it is created. A space with member_count 0 cannot run a campaign yet. Then pass the chosen id as space_id (on create_campaign: space_id + members_only: true).",
      inputSchema: {},
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    async (_args, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        const result = await api.listCampaignSpaces(userId);
        return textResult({
          spaces: result.spaces,
          next_step:
            result.spaces.length > 0
              ? "Ask the user where this campaign should run: the ProductClank network (omit space_id) or one of these spaces (members only, they earn Stars). Pass the chosen id as space_id."
              : "The user has no space: campaigns run on the ProductClank network (omit space_id).",
        });
      } catch (error) {
        return toolError(error, "Listing spaces failed");
      }
    }
  );

  server.registerTool(
    "analyze_url",
    {
      title: "Derive a campaign brief from a product URL",
      description:
        "Read a product's website and propose the two fields create_campaign requires: keywords and search_context (plus a title). A small fee (price: check_balance), charged only when a brief comes back; creates nothing. USE IT ONLY WHEN YOU CANNOT FETCH THE PAGE YOURSELF: if you can browse, derive them in the conversation instead, which is free and uses what the user told you. Say the price before calling. It returns 8-15 keywords: show them to the user and cut to the 3-8 that match how their buyers actually talk.",
      inputSchema: {
        url: z.string().describe("The product's website"),
        platform: z
          .enum(["twitter", "linkedin", "reddit", "youtube"])
          .optional()
          .describe(
            "Platform the brief is written for — the vocabulary adapts (videos on YouTube, threads on Reddit). Pass the same value you will pass to create_campaign. Defaults to twitter."
          ),
        product_id: z
          .string()
          .optional()
          .describe(
            "Existing product UUID (search_products / create_product) — its name and tagline sharpen the brief."
          ),
        product_name: z.string().optional().describe("Overrides the listing's name"),
        product_tagline: z.string().optional().describe("Overrides the listing's tagline"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    },
    async (args, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        const result = await api.analyzeUrlForCampaign({
          callerUserId: userId,
          url: args.url,
          platform: args.platform,
          productId: args.product_id,
          productName: args.product_name,
          productTagline: args.product_tagline,
        });
        return textResult({
          platform: result.platform,
          product: result.product,
          keywords: result.keywords,
          search_context: result.search_context,
          suggested_title: result.suggested_title,
          credits: result.credits,
          next_step:
            "Nothing was created. Show the user these keywords and the search context, let them cut and edit, then pass the approved versions to create_campaign (10 credits).",
          user_note:
            "This is a proposal read off the website, not a campaign. It returns keywords broadly; 3-8 focused phrases discover better than 15 loose ones, and the user knows which are noise.",
        });
      } catch (error) {
        return toolError(error, "URL analysis failed");
      }
    }
  );

  server.registerTool(
    "create_campaign",
    {
      title: "Create a discovery campaign",
      description:
        "Create a discovery campaign: it finds relevant social posts by keyword and drafts replies. BEFORE calling, derive keywords and search_context yourself by reading the product's site (free, and most of the campaign's quality); if you cannot browse, say so and use what the user tells you, never the name alone. Small fee to create; posts are billed by generate_posts (prices: check_balance). Needs a product_id. Ask, don't assume: who posts the drafts (visibility, default private), on X what replies are for (reply_approach), which platform, and the ProductClank network or a space's members. Relay the result's decision_offer. Research runs at create: read get_research before generate_posts.",
      inputSchema: {
        product_id: z.string().describe("Product UUID (from search_products or create_product)"),
        title: z.string().describe("Campaign title, e.g. 'Grow Acme — AI devtools conversations'"),
        keywords: z
          .array(z.string())
          .min(1)
          .max(20)
          .describe(
            "Search keywords/phrases to discover posts with (3–8 focused phrases work best). Derive these from the product's actual site and audience — the words people use when they HAVE the problem ('CI is so slow', 'alternatives to X'), not the product's own marketing vocabulary or its name. On X the words match as an exact phrase; X operators inside a keyword (min_faves:20, -giveaway, lang:en) apply as operators. For recency use max_post_age_days, not since:."
          ),
        search_context: z
          .string()
          .describe(
            "One or two sentences on what conversations to find and why the product is relevant to them. Write it from having actually read the product's site and this conversation — who the audience is, what pain they voice, what makes the product a natural mention. This steers both discovery and the relevance gate, so a generic sentence produces generic (billed) posts. It cannot enforce hard limits: the relevance check does not see post dates or follower counts, so set max_post_age_days for recency."
          ),
        language: z
          .enum(["he", "es", "pt", "fr"])
          .optional()
          .describe(
            "X only. The language of the posts to find and of the drafts: he (Hebrew), es (Spanish), pt (Portuguese), fr (French). Omit for English. Set it when the audience posts in that language. Keywords are searched as given, so write them in that language, as native speakers really type them (tool names like Claude or SEO can stay in English)."
          ),
        max_post_age_days: z
          .number()
          .int()
          .min(1)
          .max(365)
          .optional()
          .describe(
            "How old a found post may be, in days (1-365; default 30). This is the ONLY way to limit post age: discovery passes it to the search as a real date filter. Writing 'last 48 hours' in search_context does not limit age, and do not type since: into keywords. If the user wants recent posts only, set this (e.g. 2 for the last 48 hours)."
          ),
        mention_accounts: z
          .array(z.string())
          .optional()
          .describe("X handles to name-drop in 'mention'-approach replies (e.g. the product's account). Also a discovery input: posts that mention these accounts are surfaced too — so to choose who 'flag' replies tag, use reply_tag_accounts, not this."),
        reply_style_tags: z
          .array(z.string())
          .optional()
          .describe("Tone tags for drafted replies, e.g. ['helpful', 'builder-to-builder']"),
        reply_length: z.enum(["very-short", "short", "medium", "long", "mixed"]).optional().describe("How long the drafted replies should be"),
        reply_guidelines: z
          .string()
          .optional()
          .describe("Custom guidelines for reply drafting (defaults are built from the campaign context)"),
        reply_approach: z
          .enum(["mention", "flag"])
          .optional()
          .describe(
            "X campaigns only (the API rejects it elsewhere). What the replies are FOR \u2014 ask the user, it changes every reply: 'mention' (default) = AWARENESS: replies put the product and its site in the conversation so thread readers see it \u2014 right when the goal is visibility, traffic or brand presence. 'flag' = SALES: replies tag the brand and/or founder and point them at the post's author as a lead (e.g. '@brand @founder check out what Nick is struggling with, might be something you can help with'), so the founder can step in and convert \u2014 right when the goal is signups, demos or deals. Neither style pretends the replier has used the product. With 'flag', set reply_tag_accounts."
          ),
        reply_tag_accounts: z
          .array(z.string())
          .max(2)
          .optional()
          .describe(
            "X only, used with reply_approach 'flag': up to 2 handles to tag, brand first then the founder (e.g. ['acme', 'jane_founder']) \u2014 so the user can choose brand, personal or both. Omit to fall back to mention_accounts, then the product's X handle. Ignored with 'mention' (the result warns)."
          ),
        platform: z
          .enum(["twitter", "linkedin", "reddit", "youtube"])
          .optional()
          .describe(
            "Which network to work: twitter (default), linkedin, reddit, youtube. This is WHERE discovery looks — distinct from `sources` in update_campaign, which is HOW it looks there. Pick from where the product's audience actually is; it is fixed once the campaign discovers its first post."
          ),
        target_subreddits: z
          .array(z.string())
          .max(25)
          .optional()
          .describe(
            "Reddit only, and enforced server-side: sending this on a non-Reddit campaign is REJECTED with an error, never silently ignored. Subreddits to rotate through, with or without the 'r/' prefix. Omit to search all of Reddit. Note Reddit allows at most one posted reply per subreddit per day, so breadth beats depth here."
          ),
        target_youtube_channels: z
          .array(z.string())
          .max(25)
          .optional()
          .describe(
            "YouTube only, and enforced server-side: sending this on a non-YouTube campaign is REJECTED with an error, never silently ignored. Channel handles, ids or URLs to pull recent videos from, alongside the keyword search. Omit for keyword search alone."
          ),
        visibility: z
          .enum(["public", "private"])
          .optional()
          .describe(
            "Who posts the drafted replies. private (default) = they wait in the user's workbench for the user to post; public = the community earn feed distributes them and network members post them, billing the user per posted reply. Reversible either way — ask the user rather than assuming."
          ),
        post_visibility: z
          .enum(["public", "private"])
          .optional()
          .describe(
            "Visibility of each discovered post, independent of the campaign. 'public' campaign + 'private' posts = HELD mode: drafts are found and written but nobody can claim them until publish_posts releases the ones the user approves. Use it whenever the user wants to review wording before real people post."
          ),
        space_id: z
          .string()
          .optional()
          .describe(
            "A space id (from list_spaces / list_content_spaces, or the space_id setup_content_space returned). With members_only: true the campaign runs members-only there. Without it, it only FILES the campaign under that space in the dashboard; who sees the drafts is still `visibility`. The user must be able to create campaigns in that space, or the call is rejected. Omit and it lands in the user's oldest space."
          ),
        members_only: z
          .boolean()
          .optional()
          .describe(
            "true = run the campaign MEMBERS-ONLY in space_id: drafts reach only that space's members (Stars), never the ProductClank network; visibility / post_visibility are ignored and there is no held mode (drafts reach members as soon as generate_posts makes them). Requires space_id. Default false."
          ),
        digest_enabled: z
          .boolean()
          .optional()
          .describe(
            "Daily email of the new posts, each with its link and draft reply, to the user and any delegates; only on days with new posts, with an unsubscribe link. Default: true on a private campaign, false on a public or members-only one. Pass false if the user does not want email."
          ),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    },
    async (args, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      if (args.members_only && !args.space_id) {
        return errorResult("members_only needs space_id — call list_spaces and ask the user which space.");
      }
      const membersOnly = args.members_only === true;
      // The user posts a private campaign's drafts, so they must hear about new
      // ones: the email starts on. Community-posted drafts don't wait for them.
      const digestEnabled =
        args.digest_enabled ??
        (!membersOnly && (args.visibility ?? "private") === "private" ? true : undefined);
      try {
        const result = await api.createCampaign({
          callerUserId: userId,
          productId: args.product_id,
          title: args.title,
          keywords: args.keywords,
          searchContext: args.search_context,
          mentionAccounts: args.mention_accounts,
          replyStyleTags: args.reply_style_tags,
          replyLength: args.reply_length,
          replyGuidelines: args.reply_guidelines,
          replyApproach: args.reply_approach,
          replyTagAccounts: args.reply_tag_accounts,
          maxPostAgeDays: args.max_post_age_days,
          language: args.language,
          visibility: args.visibility ?? "private",
          postVisibility: args.post_visibility,
          platform: args.platform,
          targetSubreddits: args.target_subreddits,
          targetYoutubeChannels: args.target_youtube_channels,
          digestEnabled,
          ...(membersOnly ? { spaceId: args.space_id } : { ownerSpaceId: args.space_id }),
        });
        if (membersOnly) {
          return textResult({
            campaign: result.campaign,
            credits: result.credits,
            reach: "space members only",
            platform: args.platform ?? "twitter",
            ...(result.platform_note ? { platform_note: result.platform_note } : {}),
            ...(result.targeting_notes ? { targeting_notes: result.targeting_notes } : {}),
            ...(result.warnings?.length ? { warnings: result.warnings } : {}),
            next_step:
              "Topic research is computing in the background (~30s). Call get_research, then generate_posts when the user is ready — drafts go to the space's members as soon as they exist.",
            user_note:
              "This campaign runs ONLY for the space's members: they see the drafted replies, post them from their own accounts and earn Stars. Nothing reaches the ProductClank network." +
              (result.campaign.digest_enabled ? ` ${DIGEST_ON_NOTE}` : ""),
          });
        }
        const isPublic = (args.visibility ?? "private") === "public";
        const evidence = await getNetworkEvidence();
        return textResult({
          campaign: result.campaign,
          credits: result.credits,
          visibility: isPublic ? "public" : "private",
          platform: args.platform ?? "twitter",
          ...(result.platform_note ? { platform_note: result.platform_note } : {}),
          ...(result.targeting_notes ? { targeting_notes: result.targeting_notes } : {}),
          ...(result.warnings?.length ? { warnings: result.warnings } : {}),
          ...(args.reply_approach === "flag"
            ? {
                reply_note:
                  "Replies will FLAG each post to the tagged account(s) as a lead rather than pitch the author — tell the user to watch their X notifications, since the value comes from them (or the founder) jumping into those threads.",
              }
            : {}),
          next_step:
            "Topic research is computing in the background (~30s). Call get_research to read the expanded keywords and competitor angles before spending credits on generate_posts.",
          user_note: (isPublic
            ? "This campaign is PUBLIC: once posts are discovered, the drafted replies go into the ProductClank earn feed and community members can claim and post them. Each network-posted reply costs credits, and the proof of every one shows up in the workbench for review."
            : "This campaign is PRIVATE: drafted replies land in the user's workbench and nothing is posted anywhere until they post it. If they'd rather not do the posting themselves, the community can do it for them — offer the choice below.") +
            (result.campaign.digest_enabled ? ` ${DIGEST_ON_NOTE}` : ""),
          decision_offer: distributionOffer(
            isPublic,
            result.campaign.admin_url,
            evidence
          ),
          // Off because the user said so: don't offer it again. Off for any
          // other reason (an API without the field yet): offer it.
          ...(isPublic || result.campaign.digest_enabled || args.digest_enabled === false
            ? {}
            : digestTip(result.campaign.admin_url)),
        });
      } catch (error) {
        return toolError(error, "Campaign creation failed");
      }
    }
  );

  server.registerTool(
    "list_campaigns",
    {
      title: "List the user's campaigns",
      description:
        `List ALL the connected user's ${campaignKinds} campaigns, newest first — including ones created in the ProductClank web app, not just via this connector. Free. Use to find a campaign id before get_campaign / generate_posts / get_posts.`,
      inputSchema: {
        limit: z.number().int().min(1).max(100).optional().describe("Default 20"),
        offset: z.number().int().min(0).optional().describe("Pagination offset (default 0)"),
        status: z.enum(["active", "paused", "completed"]).optional().describe("Only campaigns in this state"),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ limit, offset, status }, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        const result = await api.listCampaigns({ callerUserId: userId, limit, offset, status });
        return textResult({ campaigns: result.campaigns, total: result.total });
      } catch (error) {
        return toolError(error, "Listing campaigns failed");
      }
    }
  );

  server.registerTool(
    "get_campaign",
    {
      title: "Get campaign details & stats",
      description:
        "Get one campaign's configuration (keywords, search context, reply settings incl. reply_approach — 'mention' awareness vs 'flag' leads to the founder — and reply_tag_accounts) plus live stats: posts discovered, replies by status. Free. Use to check progress after generate_posts or before adjusting the campaign.",
      inputSchema: {
        campaign_id: z.string().describe("Campaign UUID (from list_campaigns or create_campaign)"),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ campaign_id }, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        const { campaign, stats } = await api.getCampaign({ callerUserId: userId, campaignId: campaign_id });
        return textResult({
          campaign,
          stats,
          // Schedules set before the daily task existed: the user can still ask for it.
          ...(campaign.schedule?.enabled && campaign.is_active !== false
            ? dailyUpdate({ ...campaign, id: campaign_id }, { justScheduled: false })
            : {}),
        });
      } catch (error) {
        return toolError(error, "Campaign fetch failed");
      }
    }
  );

  server.registerTool(
    "run_research",
    {
      title: "Research the campaign's topic (free)",
      description:
        "FREE pre-flight before spending credits: analyzes the campaign's keywords/topic and returns expanded keywords, high-intent phrases, influencer accounts, relevant X lists, and competitors. The EXPANDED KEYWORDS and exclusion terms are applied automatically by the next generate_posts run. Everything else is NOT: phrases, influencer accounts, lists and competitors are only searched once their source is enabled — the result reports which are dormant, and update_campaign (free) switches them on. Cached for 7 days — pass force:true to refresh.",
      inputSchema: {
        campaign_id: z.string().describe("Campaign id from create_campaign or list_campaigns"),
        force: z.boolean().optional().describe("Force a fresh analysis even if a cached one exists"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    },
    async ({ campaign_id, force }, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        return researchResult(
          await api.runResearch({ callerUserId: userId, campaignId: campaign_id, force })
        );
      } catch (error) {
        return toolError(error, "Research failed");
      }
    }
  );

  server.registerTool(
    "get_research",
    {
      title: "Read cached campaign research",
      description:
        "Read the cached topic/competitor analysis for a campaign (from run_research). Free. Also reports which of its findings the campaign is actually searching: expanded keywords and exclusion terms always apply, while phrases / influencer accounts / lists / competitors stay dormant until their source is enabled via update_campaign.",
      inputSchema: { campaign_id: z.string().describe("Campaign id from create_campaign or list_campaigns") },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ campaign_id }, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        return researchResult(
          await api.getResearch({ callerUserId: userId, campaignId: campaign_id })
        );
      } catch (error) {
        return toolError(error, "Research fetch failed");
      }
    }
  );

  // What to tell the user once a run's drafts exist (sync result, or a finished
  // background run): where the drafts are, and the distribution choice.
  const finishedRunPayload = async (
    userId: string,
    campaign_id: string,
    result: Record<string, unknown>
  ): Promise<Record<string, unknown>> => {
    // Drafts in hand is the moment the "so what happens to these?" question
    // actually arises — so the distribution choice (with live network
    // proof) belongs on THIS result, not only back at create time.
    const visibility =
      typeof result.visibility === "string" ? result.visibility : null;
    const adminUrl = dashboardUrl(campaign_id);
    const offer =
      visibility === "private"
        ? {
            decision_offer: distributionOffer(
              false,
              adminUrl,
              await getNetworkEvidence()
            ),
          }
        : {};
    return {
      ...result,
      user_note:
        visibility === "public"
          ? "This campaign is public, so these drafts are now in the community earn feed — network members can claim and post them, billing per posted reply. Read them with get_posts and prune with review_posts before the network gets to the weak ones."
          : visibility === "private"
            ? "Nothing has been posted. These drafts sit in the workbench until the user posts them. Read them with get_posts, prune with review_posts, and redraft with regenerate_replies — and since the drafts now exist, this is the moment to relay the decision below: the user can post them themselves, or the community can. The offer carries real example links."
            : "Nothing has been posted. On a private campaign (the default here) these drafts sit in the workbench until the user posts them; on a public one they enter the community earn feed. Read them with get_posts, prune with review_posts, and redraft with regenerate_replies before anything goes out.",
      next_step:
        "get_posts (free) to read what was found, and show the user each post's link, its full draft reply and dashboard_url. Then review_posts with dry_run:true to see which are worth keeping.",
      dashboard_url: adminUrl,
      ...offer,
      ...(visibility === "private" ? await digestTipIfOff(userId, campaign_id, adminUrl) : {}),
    };
  };

  const FOLLOW_RUN =
    "Tell the user in one short line that the run has started and what it does (search, relevance check, drafting; usually 1 to 4 minutes). Then call get_run_status with this campaign_id and run_id. Each call waits for the next step, up to about 25 seconds; after each one, pass its `message` on to the user in one short line, and call it again until status is `succeeded` or `failed`. Do not start another generate_posts run meanwhile.";

  server.registerTool(
    "generate_posts",
    {
      title: "Discover posts & draft replies",
      description:
        "Start the campaign's discovery run: it searches for posts matching the keywords, checks each for relevance and drafts a community reply for each good one. Billed PER POST drafted (price in check_balance), up to the campaign's per-run size (5 unless the owner changed it). Set max_posts to cap this run lower, e.g. max_posts 2 for a cheap first look. Check check_balance first and confirm the worst-case spend with the user. Returns at once with a run_id: follow it with get_run_status, telling the user each step, until it finishes.",
      inputSchema: {
        campaign_id: z.string().describe("Campaign id from create_campaign or list_campaigns"),
        max_posts: z
          .number()
          .int()
          .min(1)
          .max(100)
          .optional()
          .describe(
            "Most posts this run may find and bill. It can only LOWER the campaign's per-run size (a larger value is reduced to it). Omit to use the campaign's size."
          ),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    },
    async ({ campaign_id, max_posts }, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        const result = await api.generatePosts({
          callerUserId: userId,
          campaignId: campaign_id,
          maxPosts: max_posts,
          async: true,
        });
        // Background run started: hand the assistant the run to follow.
        if (typeof result.run_id === "string" && result.status === "running") {
          return textResult({ ...result, next_step: FOLLOW_RUN });
        }
        // An API that ran it synchronously (older deploy): the drafts exist now.
        return textResult(await finishedRunPayload(userId, campaign_id, result));
      } catch (error) {
        // A run is already going (e.g. a retry after a client timeout): follow
        // it instead of reporting a failure or starting another.
        if (
          error instanceof ApiError &&
          error.status === 409 &&
          error.body &&
          typeof error.body === "object" &&
          (error.body as { error?: unknown }).error === "run_in_progress"
        ) {
          return textResult({
            ...(error.body as Record<string, unknown>),
            user_note:
              "A discovery run is already going on this campaign, so no new one was started (and nothing extra was billed). Following that run instead.",
            next_step: FOLLOW_RUN,
          });
        }
        return toolError(error, "Post generation failed");
      }
    }
  );

  server.registerTool(
    "get_run_status",
    {
      title: "Follow a discovery run",
      description:
        "Follow a run started by generate_posts. Waits for the run's next step (up to about 25 seconds), then returns its status, stage, counts and a `message` to pass on to the user in one short line. Call again while status is `running`. When it is `succeeded` the result has the drafts' summary and what to do next; `failed` says why. Free. run_id `latest` = the campaign's most recent run.",
      inputSchema: {
        campaign_id: z.string().describe("Campaign id the run belongs to"),
        run_id: z.string().describe("run_id returned by generate_posts, or `latest`"),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ campaign_id, run_id }, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        const status = await waitForRunChange(
          () => api.getRunStatus({ callerUserId: userId, campaignId: campaign_id, runId: run_id }),
          extra as ProgressExtra
        );
        if (status.status === "running") {
          return textResult({
            ...status,
            next_step:
              "Pass `message` on to the user in one short line, then call get_run_status again with the same campaign_id and run_id.",
          });
        }
        if (status.status === "failed") {
          return textResult({
            ...status,
            user_note:
              status.error === "timed_out"
                ? "The run stopped before it finished. Some drafts may have been saved: check with get_posts before starting another run."
                : `The run failed: ${status.message}`,
            next_step: "get_posts (free) to see what, if anything, was saved; check_balance shows what was billed.",
          });
        }
        const result = status.result ?? {};
        return textResult({
          run_id: status.run_id,
          status: status.status,
          message: status.message,
          elapsed_seconds: status.elapsed_seconds,
          progress: status.progress,
          ...(await finishedRunPayload(userId, campaign_id, result)),
        });
      } catch (error) {
        return toolError(error, "Run status check failed");
      }
    }
  );

  server.registerTool(
    "get_posts",
    {
      title: "Read discovered posts & reply drafts",
      description:
        "Read a campaign's discovered posts with their drafted replies, newest first. Free. Show the user each post's link, its full draft reply and the dashboard link (dashboard_url). Use after generate_posts to inspect what was found, then review_posts / regenerate_replies / skip_posts to refine.",
      inputSchema: {
        campaign_id: z.string().describe("Campaign id from create_campaign or list_campaigns"),
        limit: z.number().int().min(1).max(200).optional().describe("Default 50"),
        offset: z.number().int().min(0).optional().describe("Pagination offset (default 0)"),
        status: z.enum(["filtered", "discovered", "rejected"]).optional().describe("Only posts in this state. filtered = kept (passed the relevance gate); rejected = dropped by it"),
        include_replies: z.boolean().optional().describe("Default true"),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ campaign_id, limit, offset, status, include_replies }, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        const result = await api.getPosts({
          callerUserId: userId,
          campaignId: campaign_id,
          limit,
          offset,
          status,
          includeReplies: include_replies,
        });
        // The links go first: a long list can be cut off before its end.
        return textResult({
          dashboard_url: dashboardUrl(campaign_id),
          ...(result.posts.length > 0 && include_replies !== false
            ? { how_to_show: HOW_TO_SHOW_POSTS }
            : {}),
          ...result,
        });
      } catch (error) {
        return toolError(error, "Posts fetch failed");
      }
    }
  );

  server.registerTool(
    "review_posts",
    {
      title: "AI-review posts for relevance",
      description:
        "Score every discovered post against relevancy rules and delete the irrelevant ones (kept when dry_run:true). Billed per post reviewed (price: check_balance) — dry runs are billed too, since the AI review runs either way. Start with dry_run:true to preview the verdicts, then re-run with dry_run:false to prune. Confirm the spend with the user.",
      inputSchema: {
        campaign_id: z.string().describe("Campaign id from create_campaign or list_campaigns"),
        review_rules: z
          .string()
          .optional()
          .describe("Relevancy rules, e.g. 'Keep only posts where the author has a real problem our product solves'. Falls back to rules saved on the campaign."),
        threshold: z.number().int().min(1).max(10).optional().describe("Delete posts scoring below this (default 5)"),
        dry_run: z.boolean().optional().describe("Preview verdicts without deleting (default false; still billed)"),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    },
    async ({ campaign_id, review_rules, threshold, dry_run }, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        const result = await api.reviewPosts({
          callerUserId: userId,
          campaignId: campaign_id,
          reviewRules: review_rules,
          threshold,
          dryRun: dry_run,
        });
        // A dry run has already been paid for and changed nothing — say so, and
        // say what the second (free-of-new-review) decision is.
        return dry_run
          ? textResult({
              ...result,
              user_note:
                "Preview only — nothing was deleted, but the review was still billed (2 credits per post, since the AI scored them either way). Tell the user how many posts scored badly and what the reasons were.",
              next_step:
                "If the verdicts look right, re-run review_posts with the same rules and dry_run:false to actually remove the irrelevant posts (billed again, 2 credits per post). If they look wrong, adjust review_rules or the threshold instead — or skip pruning entirely.",
            })
          : textResult(result);
      } catch (error) {
        return toolError(error, "Post review failed");
      }
    }
  );

  server.registerTool(
    "regenerate_replies",
    {
      title: "Regenerate reply drafts with feedback",
      description:
        "Redraft the replies of specific posts with an edit request (e.g. 'shorter, no emojis, lead with the user's problem'). Billed per reply regenerated (price: check_balance); already-claimed replies are refused. Get post ids from get_posts. Confirm the spend with the user.",
      inputSchema: {
        campaign_id: z.string().describe("Campaign id from create_campaign or list_campaigns"),
        post_ids: z.array(z.string()).min(1).max(50).describe("Post UUIDs whose replies to redraft"),
        edit_request: z.string().describe("How the replies should change"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async ({ campaign_id, post_ids, edit_request }, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        return textResult(
          await api.regenerateReplies({
            callerUserId: userId,
            campaignId: campaign_id,
            postIds: post_ids,
            editRequest: edit_request,
          })
        );
      } catch (error) {
        return toolError(error, "Reply regeneration failed");
      }
    }
  );

  server.registerTool(
    "skip_posts",
    {
      title: "Skip (delete) discovered posts",
      description:
        "Delete discovered posts the user does not want to engage with — the same as Skip in the workbench. Free. Removes each post and its reply drafts permanently. Use it when the user reviews get_posts and says to drop, skip or remove specific posts; for AI-scored bulk cleanup use review_posts instead. Posts whose reply a community member already claimed or reserved are kept and returned in `blocked`. Get post ids from get_posts.",
      inputSchema: {
        campaign_id: z.string().describe("Campaign id from create_campaign or list_campaigns"),
        post_ids: z.array(z.string()).min(1).max(100).describe("Post UUIDs to delete (from get_posts)"),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ campaign_id, post_ids }, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        const result = await api.skipPosts({
          callerUserId: userId,
          campaignId: campaign_id,
          postIds: post_ids,
        });
        const blockedCount = result.blocked?.length ?? 0;
        const notFoundCount = result.not_found?.length ?? 0;
        return textResult({
          ...result,
          user_note:
            `Deleted ${result.deleted} post(s) and their drafts.` +
            (blockedCount > 0
              ? ` Kept ${blockedCount} post(s) because a community member already claimed or reserved its reply.`
              : "") +
            (notFoundCount > 0 ? ` ${notFoundCount} id(s) were not in this campaign (maybe already deleted).` : ""),
        });
      } catch (error) {
        return toolError(error, "Skipping posts failed");
      }
    }
  );

  server.registerTool(
    "get_campaign_activity",
    {
      title: "What's new on a campaign",
      description:
        "Catch up on a campaign since the last check: posts discovered, replies claimed by community members, LIVE links to what they actually posted, and the engagement those replies drew. Free, and it never scrapes — safe to call at the start of every session. Pass `since` (the `checked_at` from the previous call) to get only what is new; omit it for the last 24 hours. Use this to resume a standing growth operation across chats, then get_campaign_results for the cumulative picture.",
      inputSchema: {
        campaign_id: z.string().describe("Campaign id from create_campaign or list_campaigns"),
        since: z
          .string()
          .optional()
          .describe("ISO 8601 timestamp — the `checked_at` returned by the previous call. Default: 24 hours ago."),
        limit: z.number().int().min(1).max(100).optional().describe("Items per list, default 20"),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ campaign_id, since, limit }, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        const result = await api.getCampaignActivity({
          callerUserId: userId,
          campaignId: campaign_id,
          since,
          limit,
        });
        const { summary } = result;
        return textResult({
          ...result,
          user_note: summary.quiet
            ? "Nothing new since the last check — no posts discovered and no replies claimed. That is normal for a private campaign between discovery runs; it is worth looking at only if it keeps repeating after a generate_posts run."
            : `Since the last check: ${summary.new_posts} new post(s) found and ${summary.replies_claimed} reply(ies) claimed, ${summary.replies_posted} of them already posted. Give the user the live links (posted_url) — those are real replies on their behalf.${
                summary.new_posts > 0
                  ? " For the new posts, get_posts has the drafts: show each post's link, its full draft reply and the dashboard link (campaign.admin_url)."
                  : ""
              }`,
          next_step:
            "Pass `checked_at` back as `since` next time so this stays a running log rather than a repeat.",
        });
      } catch (error) {
        return toolError(error, "Activity fetch failed");
      }
    }
  );

  server.registerTool(
    "get_campaign_results",
    {
      title: "Campaign results & cost per usable reply",
      description:
        profile === "creator"
          ? "The cumulative scorecard for a campaign. Free, and it never scrapes. The funnel (posts discovered → kept → replies drafted → claimed → posted → approved), approval rate, whether posted replies survived on-platform, the engagement they drew, and credits per usable reply. Engagement alone is not proof of sales. next_spend holds what more of this play costs and whether the balance covers it: offer it only if the results support another test and the user wants one, and get a yes before spending."
          : "The cumulative scorecard for a discovery campaign OR a boost_post boost. Free; it never scrapes. Replies and quote posts: the funnel (discovered → kept → drafted → claimed → posted → approved), survival, engagement and credits per usable reply. Likes, reposts and bookmarks: read by_action (slots, done, open) and credits_per_action_done. Report done versus open and the cost; open slots mean unfinished, not failed, and engagement alone is not proof of sales. next_spend holds what more of this play costs and whether the balance covers it: offer it only if the results support another test and the user wants one, give top_up_url when the balance is short, and get a yes before spending.",
      inputSchema: {
        campaign_id: z.string().describe("Campaign id from create_campaign, boost_post or list_campaigns"),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ campaign_id }, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        const result = await api.getCampaignResults({
          callerUserId: userId,
          campaignId: campaign_id,
        });
        const perReply = result.spend.credits_per_usable_reply;
        // Likes / reposts / bookmarks never become a "usable reply", so the
        // reply wording below would report a working boost as a failure.
        const nonReply = Object.entries(result.by_action ?? {}).filter(
          ([, row]) => row.with_link === null
        );
        const nonReplyNote =
          nonReply.length > 0
            ? nonReply
                .map(([action, row]) => `${row.done} of ${row.slots} ${action} slots done (${row.open} still open)`)
                .join("; ")
            : null;
        const isBoost = result.campaign.campaign_type === "boost";
        // The creator endpoint never names boosts (see ./index.ts).
        const play = isBoost ? (profile === "creator" ? null : "launch_boost") : "discovery";
        return textResult({
          ...result,
          user_note:
            nonReplyNote != null && perReply == null
              ? `${result.spend.credits_spent} credits spent so far: ${nonReplyNote}. These actions leave no posted reply, so report them from by_action — not from the reply funnel or credits_per_usable_reply. Open slots are still available to members, not lost.`
              : perReply != null
              ? `${result.spend.credits_spent} credits spent so far, ${result.spend.usable_replies} usable replies out of it — about ${perReply} credits each. Report the funnel honestly: the approval and survival rates below cover only what has actually been judged or checked.`
              : `${result.spend.credits_spent} credits spent so far, with no usable replies yet. Say so plainly rather than reporting the raw counts as success — if posts were found but nothing was posted, the campaign is private and waiting on the user (or on the community, if they want to open it up).`,
          reading_guide:
            "approval_rate is over judged replies only (see approval_sample); survival_rate is null until enough replies were checked; engagement covers only swept replies. A removed reply is usually a moderator decision, not fraud. by_action: done = a member completed the slot; with_link is null for actions that leave no link (likes, reposts, bookmarks).",
          ...(await scaleHint(userId, play)),
        });
      } catch (error) {
        return toolError(error, "Results fetch failed");
      }
    }
  );

  server.registerTool(
    "update_campaign",
    {
      title: "Tune a running campaign",
      description:
        "Adjust a live campaign without recreating it. Free, though the next generate_posts run bills as usual. Keywords merge. Use `sources` to apply what run_research found (its findings stay dormant until their source is on), `relevance_threshold` when discovery is noisy, `max_post_age_days` to limit how old found posts may be, `is_active:false` to pause, `digest_enabled` for a daily email of new drafts (on by default for new private campaigns). Flipping `visibility` to public also releases the drafts already found, so get the user's yes first. `platform` can change only before the first post is discovered. Changes apply to the NEXT generate_posts run; existing posts are not re-scored.",
      inputSchema: {
        campaign_id: z.string().describe("Campaign id from create_campaign or list_campaigns"),
        add_keywords: z
          .array(z.string())
          .optional()
          .describe("Keywords to add — merged with the existing list, duplicates ignored"),
        remove_keywords: z.array(z.string()).optional().describe("Keywords to drop (at least one must remain)"),
        sources: z
          .array(z.enum(["keywords", "phrases", "influencers", "lists", "competitors"]))
          .optional()
          .describe(
            "Which discovery sources run. 'keywords' is always included. Enable 'phrases'/'influencers'/'lists'/'competitors' to actually USE what run_research found — they do nothing until enabled."
          ),
        monitor_accounts: z
          .array(z.string())
          .optional()
          .describe("Specific handles the influencers source should watch; enables that source automatically"),
        relevance_threshold: z
          .number()
          .int()
          .min(1)
          .max(10)
          .optional()
          .describe("Keep only posts scoring at or above this on semantic relevance (new campaigns start at 5)"),
        is_active: z.boolean().optional().describe("false pauses discovery, true resumes it"),
        digest_enabled: z
          .boolean()
          .optional()
          .describe(
            "true = once a day, email the owner and every delegate (add_delegate) the posts found since the last digest, each with its draft reply and a link to reply. Only sent on days with new posts; each recipient can unsubscribe from the email. false turns it off. Free."
          ),
        visibility: z
          .enum(["public", "private"])
          .optional()
          .describe(
            "Who posts the drafted replies. private = the user posts them from the workbench; public = the community earn feed distributes them and members post them, billing the user per posted reply. Flipping to public REQUIRES confirm: true — ask the user first, then pass it."
          ),
        post_visibility: z
          .enum(["public", "private"])
          .optional()
          .describe(
            "Visibility of posts discovered FROM NOW ON, without touching the campaign flag or existing posts. 'private' turns on held mode (release with publish_posts); 'public' makes new drafts claimable on arrival. No confirm needed."
          ),
        confirm: z
          .boolean()
          .optional()
          .describe(
            "Required (true) when setting visibility to public — confirms the user agreed to community distribution and per-posted-reply billing. Without it the API returns confirmation_required."
          ),
        platform: z
          .enum(["twitter", "linkedin", "reddit", "youtube"])
          .optional()
          .describe(
            "Which network discovery works. Only changeable while the campaign has discovered nothing — otherwise it returns platform_locked, because switching would mix two platforms' posts and proof rules in one campaign."
          ),
        target_subreddits: z
          .array(z.string())
          .max(25)
          .optional()
          .describe("Reddit only, enforced server-side — sending it on a non-Reddit campaign is REJECTED, not ignored. REPLACES the list rather than appending; [] clears it and searches all of Reddit. To add one, read the current list with get_campaign first and send the full merged list."),
        target_youtube_channels: z
          .array(z.string())
          .max(25)
          .optional()
          .describe("YouTube only, enforced server-side — sending it on a non-YouTube campaign is REJECTED, not ignored. REPLACES the list rather than appending; [] clears it and runs keyword search alone. To add one, read the current list with get_campaign first and send the full merged list."),
        reply_approach: z
          .enum(["mention", "flag"])
          .optional()
          .describe(
            "X campaigns only (REJECTED elsewhere). 'mention' = awareness: replies put the product and its site in the conversation. 'flag' = sales: replies tag the brand and/or founder at the post's author as a lead. Applies to drafts written from now on."
          ),
        reply_tag_accounts: z
          .array(z.string())
          .max(2)
          .nullable()
          .optional()
          .describe(
            "X only, for 'flag': up to 2 handles to tag, brand first then founder (brand, personal or both). REPLACES the list; null or [] clears it (falls back to mention_accounts, then the product's X handle)."
          ),
        language: z
          .enum(["he", "es", "pt", "fr"])
          .nullable()
          .optional()
          .describe(
            "X only. The language of the posts to find and of the drafts: he (Hebrew), es (Spanish), pt (Portuguese), fr (French). null = English. Applies from the next generate_posts run. Keywords are NOT translated: in the same call, add keywords in the new language and remove the old ones."
          ),
        max_post_age_days: z
          .number()
          .int()
          .min(1)
          .max(365)
          .nullable()
          .optional()
          .describe(
            "How old a found post may be, in days (1-365; default 30). This is the ONLY way to limit post age: discovery passes it to the search as a real date filter. Writing 'last 48 hours' in search_context does not limit age, and do not type since: into keywords. If the user wants recent posts only, set this (e.g. 2 for the last 48 hours). null resets it to the default."
          ),
        search_context: z
          .string()
          .min(1)
          .max(2000)
          .optional()
          .describe(
            "Replaces the campaign's search context: what conversations to find and why the product fits. Applies from the next generate_posts run (relevance check and drafts). It does not redo research or the reply guidelines written at create; call run_research with force:true to refresh research. Show the user the new text first."
          ),
        reply_length: z
          .enum(["very-short", "short", "medium", "long", "mixed"])
          .optional()
          .describe("Length of drafts written from now on."),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (args, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        const result = await api.updateCampaign({
          callerUserId: userId,
          campaignId: args.campaign_id,
          addKeywords: args.add_keywords,
          removeKeywords: args.remove_keywords,
          sources: args.sources,
          monitorAccounts: args.monitor_accounts,
          relevanceThreshold: args.relevance_threshold,
          isActive: args.is_active,
          digestEnabled: args.digest_enabled,
          visibility: args.visibility,
          postVisibility: args.post_visibility,
          confirm: args.confirm,
          platform: args.platform,
          targetSubreddits: args.target_subreddits,
          targetYoutubeChannels: args.target_youtube_channels,
          replyApproach: args.reply_approach,
          replyTagAccounts: args.reply_tag_accounts,
          maxPostAgeDays: args.max_post_age_days,
          language: args.language,
          searchContext: args.search_context,
          replyLength: args.reply_length,
        });

        const notes: string[] = [];
        if (args.visibility === "public") {
          notes.push(
            `The campaign is now public: ${result.posts_visibility_updated ?? 0} existing draft(s) were released to the community earn feed, where members can claim and post them. Each posted reply bills credits, and the proof of every one shows up in the workbench for review.`
          );
        } else if (args.visibility === "private") {
          notes.push(
            `The campaign is now private: ${result.posts_visibility_updated ?? 0} draft(s) were pulled from the community feed. Replies already claimed stay claimed — this only stops new ones.`
          );
        }
        if (args.digest_enabled === true) {
          notes.push(
            "Daily digest is on: the owner and delegates get one email a day (06:00 UTC) with the new posts and their drafts, only on days with new posts. To keep posts coming, discovery must run — set_campaign_schedule turns that on."
          );
        } else if (args.digest_enabled === false) {
          notes.push("Daily digest is off.");
        }
        if (args.is_active === false) {
          notes.push("Discovery is paused — nothing new will be found or billed until it is resumed.");
        }
        if (result.targeting_notes?.length) {
          notes.push(result.targeting_notes.join(" "));
        }
        if (result.platform_note) {
          notes.push(result.platform_note);
        }
        if (args.sources && args.sources.length > 1) {
          notes.push(
            "The new sources take effect on the next generate_posts run, which will cost 12 credits per post it finds."
          );
        }

        return textResult({
          ...result,
          ...(notes.length > 0 ? { user_note: notes.join(" ") } : {}),
          ...(args.visibility === undefined
            ? {
                decision_offer: distributionOffer(
                  (result.campaign.visibility as string) === "public",
                  result.campaign.admin_url,
                  await getNetworkEvidence()
                ),
              }
            : {}),
        });
      } catch (error) {
        return toolError(error, "Campaign update failed");
      }
    }
  );

  server.registerTool(
    "set_campaign_schedule",
    {
      title: "Put discovery on a schedule",
      description:
        "Turn standing discovery on or off for a campaign. Free to call, but ON authorizes spend that happens LATER and unattended: an hourly job runs discovery and bills per post found, with nobody in the loop. TWO STEPS: (1) call with enabled:true and NO confirmed: nothing changes and you get the projected daily and monthly cost, the balance and the days of runway. (2) Show the user those numbers, get a real yes, then call again with confirmed:true. Never send confirmed on an assumption or a general 'keep it going'. OFF (enabled:false) is always safe and needs no confirmation. Limits here: up to 4 runs/day, 20 posts/run, 600 projected credits/day. Read the current schedule with get_campaign.",
      inputSchema: {
        campaign_id: z.string().describe("Campaign id from create_campaign or list_campaigns"),
        enabled: z
          .boolean()
          .describe("true starts standing discovery, false stops it"),
        frequency_per_day: z
          .number()
          .int()
          .min(1)
          .max(4)
          .optional()
          .describe("Discovery runs per day (1-4). Defaults to the campaign's current setting, else 1."),
        posts_per_run: z
          .number()
          .int()
          .min(1)
          .max(20)
          .optional()
          .describe("Target posts per run (1-20). Defaults to the campaign's current setting, else 5. Each post found is billed (price: check_balance)."),
        confirmed: z
          .boolean()
          .optional()
          .describe(
            "Set true ONLY after the user has seen the projected cost from a previous call and explicitly agreed to it. Omit on the first call — that is what produces the projection."
          ),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (args, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        const result = await api.setCampaignSchedule({
          callerUserId: userId,
          campaignId: args.campaign_id,
          enabled: args.enabled,
          frequencyPerDay: args.frequency_per_day,
          postsPerRun: args.posts_per_run,
          confirm: args.confirmed === true,
        });

        if (!args.enabled) {
          return textResult({
            ...result,
            user_note:
              "Standing discovery is off. Nothing more is found or billed on its own — generate_posts still works whenever the user asks for a run.",
          });
        }

        const blockers = result.blockers ?? [];
        return textResult({
          ...result,
          user_note: [
            `Standing discovery is now ON: up to ${result.schedule.posts_per_run} posts per run, ${result.schedule.frequency_per_day}x a day, billing 12 credits per post found — up to ${result.projection?.projected_daily_credits} credits a day. It keeps running after this conversation ends.`,
            "Tell the user how to stop it: ask you to turn it off, or toggle it in the workbench.",
            ...blockers,
          ].join(" "),
          // A schedule finds posts while nobody is looking: the daily email and
          // the daily task are how the user hears about them.
          ...(await scheduleFollowUp(userId, args.campaign_id)),
        });
      } catch (error) {
        // The confirmation gate is a DECISION, not a failure. The backend
        // refuses to enable without an explicit yes and hands back the cost
        // projection; surfacing that as an error would push an assistant to
        // retry past it instead of asking the person paying.
        if (
          error instanceof ApiError &&
          error.status === 400 &&
          isConfirmationRequired(error.body)
        ) {
          const body = error.body as ConfirmationRequiredBody;
          const p = body.projection;
          const runway =
            p.days_of_runway != null
              ? ` At the current balance of ${body.credit_balance ?? "unknown"} credits, that is about ${p.days_of_runway} day(s) of runway.`
              : "";
          return textResult({
            status: "confirmation_required",
            nothing_changed: true,
            projection: p,
            credit_balance: body.credit_balance ?? null,
            daily_spend_limit_credits: body.daily_spend_limit_credits ?? null,
            proposed: body.proposed,
            current: body.current,
            limits: body.limits,
            ...(body.blockers?.length ? { blockers: body.blockers } : {}),
            user_note: `Nothing has been scheduled yet. Running discovery ${p.runs_per_day}x a day at up to ${p.posts_per_run} posts per run would cost up to ${p.projected_daily_credits} credits a day (${p.projected_monthly_credits} a month) — a ceiling, not a forecast, since each run only bills the posts it actually finds.${runway} This keeps spending after the conversation ends, so ask the user directly and only call again with confirmed:true if they say yes.`,
            decision_offer: {
              question: `Run discovery on this campaign automatically, ${p.runs_per_day}x a day?`,
              options: [
                {
                  choice: "Yes, keep it running",
                  what_happens:
                    "Discovery runs on its own from now on, finding new conversations and drafting replies between sessions. It can be stopped any time, from chat or the workbench.",
                  cost: `Up to ${p.projected_daily_credits} credits a day (${p.projected_monthly_credits}/month) — only for posts it actually finds.`,
                },
                {
                  choice: "No, keep it manual",
                  what_happens:
                    "Nothing runs unless asked. Discovery happens only when generate_posts is called, so every credit is spent with the user present.",
                  cost: "Nothing until the next manual run.",
                },
              ],
              current: "Manual — no schedule is running.",
              how_to_apply:
                "If they say yes, call set_campaign_schedule again with the same frequency_per_day and posts_per_run plus confirmed:true.",
            },
          });
        }
        if (error instanceof ApiError && error.status === 429) {
          // A cap doing its job, not a fault — tagged so it never lands in the
          // failure metric, and so "how often do users hit their cap" is visible.
          return errorResult(
            `${error.message} Nothing was scheduled. Either propose a smaller schedule, or ask the user to raise the limit for this app under Profile → Connected Apps.`,
            { outcome: "refused", reason_code: "daily_spend_cap_exceeded" }
          );
        }
        return toolError(error, "Setting the schedule failed");
      }
    }
  );

  server.registerTool(
    "add_delegate",
    {
      title: "Hand a campaign to a human",
      description:
        "Add a ProductClank user as a delegate on a campaign so they can view and manage it from the webapp's My Campaigns page. Free. Useful to hand oversight of an agent-created campaign to its human owner (the connected user's own id works too). While the campaign's daily email is on, they get it too.",
      inputSchema: {
        campaign_id: z.string().describe("Campaign id from create_campaign or list_campaigns"),
        user_id: z.string().describe("ProductClank User id to grant webapp access to"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async ({ campaign_id, user_id }, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        return textResult(
          await api.addDelegate({ callerUserId: userId, campaignId: campaign_id, userId: user_id })
        );
      } catch (error) {
        return toolError(error, "Adding delegate failed");
      }
    }
  );
  server.registerTool(
    "edit_reply",
    {
      title: "Edit a reply draft",
      description:
        "Rewrite the text of ONE reply draft before the community posts it. Free. Use it when the user wants different wording on a specific draft from get_posts — the edit lands on the exact reply a creator will claim, so it is what gets posted. Refuses a reply a creator has already claimed (already_claimed): edit before you publish. 280 characters on X, 2000 elsewhere.",
      inputSchema: {
        campaign_id: z.string().describe("Campaign id from create_campaign or list_campaigns"),
        reply_id: z.string().describe("Reply id from get_posts"),
        reply_text: z.string().min(1).describe("The full replacement text"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async ({ campaign_id, reply_id, reply_text }, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        const result = await api.editReply({ callerUserId: userId, campaignId: campaign_id, replyId: reply_id, replyText: reply_text });
        return textResult({ ...result, user_note: "Updated. If the campaign is in held mode, publish_posts releases this post when the user is happy with the wording." });
      } catch (error) {
        return errorResult(error instanceof Error ? error.message : "Reply edit failed");
      }
    }
  );

  server.registerTool(
    "publish_posts",
    {
      title: "Publish held drafts to the community",
      description:
        "Release chosen posts (and their reply drafts) to the community earn feed. Free. This is the approval step for a campaign created with post_visibility 'private' (held mode): drafts are found and written but nobody can claim them until you publish them. Pass the post_ids the user approved, or all:true. If the campaign is still private this makes it public — which turns on per-posted-reply billing (20 credits each) — so the API demands confirm:true; only pass it after the user has agreed. Unlike update_campaign's visibility flip, this touches only the posts you name and leaves future drafts held.",
      inputSchema: {
        campaign_id: z.string().describe("Campaign id from create_campaign or list_campaigns"),
        post_ids: z.array(z.string()).optional().describe("Post ids from get_posts to release. Omit with all:true to release every held post."),
        all: z.boolean().optional().describe("Release every held post in the campaign"),
        confirm: z.boolean().optional().describe("Required only when the campaign itself is still private — confirms the user agreed to community distribution and per-reply billing"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async ({ campaign_id, post_ids, all, confirm }, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        const result = await api.publishPosts({ callerUserId: userId, campaignId: campaign_id, postIds: post_ids, all, confirm });
        return textResult({
          ...result,
          user_note: `${result.published} post(s) released; ${result.held_remaining} still held. ${result.note}`,
        });
      } catch (error) {
        return errorResult(error instanceof Error ? error.message : "Publish failed");
      }
    }
  );
}
