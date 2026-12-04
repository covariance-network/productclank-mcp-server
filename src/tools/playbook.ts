/**
 * Playbook — MCP prompt + resource for agent-native onboarding.
 *
 * `grow_product` is a ready-made operating procedure an MCP client can pull
 * into context; `productclank://capabilities` serves the tool roster with
 * costs so agents can plan spend before calling anything.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { ToolProfile } from "./index.js";
import { CAPABILITIES_RESOURCE_URI } from "../auth/public-methods.js";
import { FIRST_STEPS } from "../instructions.js";

// The prompt and the capabilities resource both advertise boost_post. The
// creator profile does not register that tool (Meta review — see
// ./index.ts), so its copy must never mention boost, likes or reposts:
// a directory reviewer reads prompts/list and resources/read the same way
// they read tools/list. Everything below is therefore built per profile.
const PLAYBOOK = `You are operating ProductClank — a community-powered growth platform — for the connected user. Goal: grow the product below with real community engagement, spending the user's credits deliberately.

Product to grow: {{product}}

## Operating procedure

1. **Resolve the product.** Call search_products with the product name. If it isn't listed, call create_product with its website URL (free — the server auto-fills the listing).
2. **Check the budget.** Call check_balance — it returns the balance AND live prices (pricing.action_costs: credits plus a usd_min–usd_max range per action). Rough costs: discovery campaign 10 to create + 12/post discovered; post review 2/post; reply redraft 5/reply; {{boost_cost}}content campaign 1000. Pricing is pay-per-action: any tool works if the balance covers it, so never present a plan as the way in. If the balance is short, the cheapest path is a top-up for what the plan needs (they never expire); a plan only pays off above its worth_it_above_credits_per_month. Given a dollar budget, spend a first test, keep a reserve for what works. Never start a paid step the balance can't cover, and confirm each spend with the user first.
3. **Diagnose, then pick the play.** Unless the user already named a goal, ask in one short message what you cannot infer: what is happening now (pre-launch, launching this week, growing), whether there is a post or video to amplify, who should be the voice (founder, brand or community), and the first month's budget in dollars. Then match the answers to pricing.plays from check_balance — each play has a goal, a "fits" line and test / standard / scale sizes. Propose the TEST size of the one or two plays that fit, keep the rest of the budget as a reserve, and skip a play whose test is above the budget. The plays (combine when budget allows):
   - **Conversations play** — first READ THE PRODUCT'S SITE: fetch its website (and anything else the user pointed at) and derive the keywords and search_context from who the audience actually is and the phrases they use when they have the problem — not from the product's name. That derivation is your work, done here, free; if you cannot browse from this client, say so and either build it from what the user tells you or call analyze_url (3 credits, charged only when a brief comes back). Then create_campaign with 3–8 focused keywords and the platform the audience is actually on — twitter (default), linkedin, reddit or youtube; for reddit/youtube also pass target_subreddits / target_youtube_channels (PRIVATE by default — ask before making it public: public drafts are posted by the network and bill the user per reply; the create result carries real posted-reply links as examples. On LinkedIn and Reddit, keep it private and have the user (or their team) post the drafts — that gets the best results there). Research auto-runs at create (~30s) — read it with get_research (FREE); its expanded keywords feed the next discovery run automatically. Then generate_posts, get_posts, review_posts (dry_run first), regenerate_replies where drafts miss the tone, edit_reply (free) for one draft's wording. On a private campaign, publish_posts releases the drafts the user approved to the community — it turns on per-posted-reply billing, so only with their yes. Manage anytime in the workbench via the campaign's admin_url.
{{moment_play}}
   - **Content play** — the user wants the community creating content: suggest_content_campaign (FREE dry-run) → create_content_campaign once they approve the 1000-credit spend → set_content_bounty: creators are paid from a cash bounty the user deposits, and that is what brings submissions in, so plan the launch fee AND the pool from the start (preview the numbers, confirm, then hand the user fund_url to deposit) → get_content_campaign_results (FREE) to see what was actually published. Straight after launch it reads state 'processing' with zero submissions — that is the brief still generating, not a failure.
   - **Community play** — the buyers gather in specific communities, newsletters or directories, and a member posting there beats an ad: create_action_campaign. Read productclank://guides/action-campaign first, then plan the task list WITH the user — one action in one place per task, a native draft per place, the place's self-promo rules checked. Dry run (free) → their yes → confirmed:true (held, free) → cash tasks: fund_url → publish_action_tasks (credits per task) → get_action_campaign_results over the following days → review_submissions only with the user's decision per proof. Start with ~5 tasks.
{{assistant_play}}
   - **Own-content play** — the user wants to publish their OWN posts: that is the Content Studio, not a campaign. Use the setup_content_space prompt (free interview → calibrated space → first drafts → approve / tweak / teach loop).
4. **Close the loop.** After each paid step: get_campaign_results for conversations/moment campaigns and get_content_campaign_results for content campaigns (submissions, live links to what was published, approved vs pending), credit_history for the ledger, and report both to the user with what you'd do next. Hand long-running campaigns to the human with add_delegate so they can manage them at www.productclank.com/my-campaigns.
5. **Keep it running across sessions.** A campaign is a standing operation, not a one-shot. At the start of a session call get_campaign_activity with the checked_at value from last time — new posts, new claims, live links to what went out. Then adjust with update_campaign (all free): add keywords that are working, enable the phrases/influencers sources research found (they stay dormant until enabled), raise relevance_threshold if discovery is noisy, pause with is_active:false if the user wants to stop spending. If drafts are piling up unposted, that is the moment to offer public visibility — the community posts them instead of the user.
6. **Offer to keep it running.** Once a campaign is producing usable replies, set_campaign_schedule turns discovery into a standing operation that runs between sessions. It spends unattended (12 credits per post found, hourly job, nobody in the loop), so it is a two-step tool ON PURPOSE: call it WITHOUT confirmed to get the projected daily and monthly cost, put those numbers in front of the user, and only call again with confirmed:true if they actually say yes. Never confirm on their behalf. Turning it off is always safe.

## Rules
- Free before paid: run_research and dry-runs come before any billable call.
- Generation is yours; the network is what's billed. Keywords, search context, review rules and redraft feedback are thinking YOU do in this conversation at no cost — credits pay only for what a chat can't provide: platform scraping, real community members posting from their own accounts, and proof verification.
- One step at a time — never chain paid calls without reporting results in between.
- If a call returns a daily-spend-cap error, stop and tell the user to adjust it in ProductClank → Profile → Connected Apps.
- Recurring spend needs a stated number and a real yes. A confirmation prompt is a question for the user, never a step to retry past.
- Stuck, or a tool failing in a way its error doesn't explain? Call report_issue (free) instead of retrying in a loop, tell the user you reported it, and check get_support_status in a later session.`;

/** Boost is a `full`-profile cost; the creator profile never quotes it. */
const BOOST_COST_CLAUSE: Record<ToolProfile, string> = {
  full: "boost 20/draft (replies, quote) or 300; ",
  creator: "",
};

/**
 * Step 3's second bullet. The full profile sends a specific post to the
 * network for reach; the creator profile has no such tool, so it commissions
 * creators to write their OWN response to the moment instead — described only
 * in terms of tools that profile actually registers.
 */
const MOMENT_PLAY: Record<ToolProfile, string> = {
  full:
    "   - **Moment play** — the user has a specific post that deserves reach: boost_post (replies/likes/repost/quote/bookmarks — a quote post is a repost with the member's own text, X only, the highest-reach option; bookmarks are X only). For a VIDEO the user wants watched to the end, a watch quiz: create_watch_quiz (or boost_post's watch_quiz on the same video) — viewers watch, then answer one counting question; billed per answer after the chat, so confirm max_answers and the maximum spend. One TikTok that needs likes, comments and a quiz together → launch_tiktok_campaign (one ask, plan first, then confirmed:true).",
  creator:
    "   - **Moment play** — a conversation is happening right now and the user wants creators in it: run the conversations play above with a narrow brief — create_campaign on the 3–5 keywords of that specific moment, then generate_posts → get_posts → review_posts so creators write their own replies to it from their own accounts. If the moment deserves standalone pieces rather than replies, commission them with suggest_content_campaign (FREE dry-run) → create_content_campaign.",
};

/**
 * The growth-assistant bullet of step 3 — full profile only (the creator
 * profile does not register setup_growth_assistant). Ends in a newline so the
 * creator copy collapses to nothing.
 */
const ASSISTANT_PLAY: Record<ToolProfile, string> = {
  full:
    "   - **Founder play** — the founder wants to be known personally on their topics: setup_growth_assistant. Every morning it finds posts on one network with a draft reply in their voice; they post it themselves. Free setup and a free first run, then a small monthly subscription (pricing.subscriptions). The cheapest standing play for a solo founder, and it pairs with any play above.\n" +
    "   - **Borrowed authority play** — the user (or the brand account) is growing on X from zero: Quote authority. suggest_quote_people (who the audience trusts) → find_quote_moments (their clearest claims) → draft_quote_post (a quote post with the user's take). The user quotes and posts it themselves. First suggest and first search free, then 50 credits each; a monthly plan adds a weekly search by email (pricing.subscriptions). Needs a content space.\n",
  creator: "",
};

/**
 * The Scout section of the capabilities resource — full profile only (scouting
 * is BD outreach, not commissioned content; the creator profile never
 * registers these tools).
 */
const SCOUT_SECTION: Record<ToolProfile, string> = {
  full: `

## Scout (approved ProductClank scouts)
| Tool | Cost |
|---|---|
| get_scout_deals (founder posts picked for the scout + a drafted opener) | free |
| claim_deal (hold a deal 72h before posting) / release_deal | free |
| report_deal_progress (sent + reply URL → Stars; then replied / call_booked / closed_won / lost) | free |
| rate_deal / get_scout_earnings | free |
| get_scout_invite_link (invite other scouts; see who joined) | free |

A matched deal waits 12h for its scout, then opens to every scout. The user posts the reply from their own X account; you never post.

**Not a scout yet?** Apply here, free: apply_as_scout (their X handle or LinkedIn, plus an invite code if they have one) → show the drafted profile and take edits → submit_scout_application. A person reviews every scout; deals start after approval. get_scout_application resumes an application.`,
  creator: "",
};

/**
 * The boost row of the capabilities resource's Grow table — a whole table row
 * (leading newline included) on the full profile, nothing at all on creator.
 */
const BOOST_CAPABILITY_ROW: Record<ToolProfile, string> = {
  full: "\n| boost_post | 20 per draft (replies, quote; count 1–10, default 10 = 200) / 300 (likes, bookmarks, repost) |\n| create_watch_quiz (watch a video to the end + answer one question; or boost_post watch_quiz) | 100 per correct answer for 24h, cap max_answers (default 20); 0 at create |\n| suggest_quiz_questions / get_watch_quiz_results | 40 (on success) / free |\n| launch_tiktok_campaign (likes + comments + watch quiz on one TikTok) | the sum of its parts: likes 10 each, comments 20 each, quiz 100 per correct answer |\n| setup_growth_assistant / get_growth_suggestions (the founder's personal brand: daily posts + draft replies) | free setup + free first run, then a monthly subscription — see check_balance pricing.subscriptions / free |\n| get_quote_authority / suggest_quote_people / find_quote_moments / draft_quote_post (borrowed authority on X: quote the people the audience trusts, with the user's take) | free / first free then 50 / first free then 50 / free |",
  creator: "",
};

/** The plays named in the prompt's own description (shown by prompts/list). */
const PROMPT_PLAYS: Record<ToolProfile, string> = {
  full: "campaign/boost/content plays",
  creator: "campaign/content plays",
};

function playbookFor(profile: ToolProfile, product: string): string {
  return PLAYBOOK.replace("{{product}}", product)
    .replace("{{boost_cost}}", BOOST_COST_CLAUSE[profile])
    .replace("{{moment_play}}", MOMENT_PLAY[profile])
    .replace("{{assistant_play}}\n", ASSISTANT_PLAY[profile]);
}


const CONTENT_SETUP = `You are setting up ProductClank's content engine for the connected user — a drafting pipeline that writes posts in THEIR brand voice on THEIR topics, scores every draft, and queues it for their approval. Nothing publishes without them. Your job in this conversation: calibrate it, then draft the first posts.

Brand to set up: {{brand}}

## Before anything
Call list_content_spaces. If a space for this brand already has content on, call get_content_workspace and skip to step 3 with what is already there — do not re-interview a calibrated brand. If the user has an Amplify space for the brand without content, you will enable it (space_id); if they have none, you will create one (new_space:{name}).

## Step 1 — interview, ONE question at a time
Keep every message short. Offer options where a short list is faster than free text, and always let them answer in their own words. Skip anything you already know from the site or from earlier in the chat. If you can browse, read the brand's website first and pre-fill your guesses so the user confirms instead of dictates.

1. Brand & what they sell — name, one-liner, website.
2. Audience — who the posts are for and what those people care about.
3. Tone — offer the archetypes: Professional Authority · Friendly Educator · Conversational Peer · Inspirational Motivator · Analytical Thinker · Storyteller (a blend of two is fine). Then: formality and energy, typical length, emoji / hashtag / link policy, words to use, words to never use.
4. Example posts — ask for 2–3 posts that sound exactly like them (theirs or ones they admire). This is the single strongest signal; describe what you hear in them and fold it into the voice.
5. Platforms — where they post (X, LinkedIn, Farcaster, …) and any per-platform difference.
6. Post types — the kinds of posts they want: how-tos, build-in-public notes, hot takes, customer wins, thesis drops, stories.
7. Topics — the inventory of 3–8 themes they want to own. Propose a list from everything above and let them edit it.

## Step 2 — confirm, then write it once
Read the calibration back in a compact summary (voice paragraph, platforms, post types, topics). On a yes, call setup_content_space ONCE with the answers as fields — voice as one tight paragraph, post_types, platform_playbook, platforms, topics (label + 2–4 broad keywords each). Fields are free; only pass brand_doc if the user pasted a written template (5 credits). Tell them where to see it (review_url).

## Step 3 — first drafts, in their voice
Offer to draft 3–5 posts now. Call get_content_workspace if you have not already, write IN that voice on the topics they picked (one platform each, template from post_types), and call write_content_candidates. Then get_content_queue and present each draft: the text, its score vs review_threshold, the reviewer's one-line fix.

## Step 4 — the approval loop
For each draft, ask: approve, tweak, or drop? Tweaks are one click — revise_content_draft with a preset (shorter · longer · punchier · deeper · simpler · more_specific · less_salesy · more_casual · more_formal) or their words. When a reaction should apply to every future draft ("always shorter", "never say leverage"), call teach_content_voice so it becomes a rule, and say in one line what was learned. Stage only what they approve. Approved drafts wait in the web tool at review_url. If they want one posted from here, attach_content_image adds a photo, and publish_content_draft lists their connected accounts, previews the post, and posts it (now or scheduled) only after their yes.

## Rules
- One question per message during the interview. Never dump a form.
- Free before paid: setup, drafting, topics and the queue are free; rewrites and reviews are 2 credits, a rule is 1. Say so the first time you spend.
- Stage, discard and publish are the user's decisions. Publish only after they said yes to the exact preview, and never claim a post went live without the live link.
- If a call says content is not enabled or the space is unknown, go back to setup — do not invent a space_id.`;

export function registerPlaybook(
  server: McpServer,
  profile: ToolProfile = "full"
): void {
  // Full profile only: the growth assistant is not in the creator profile.
  if (profile !== "creator") {
    server.registerPrompt(
      "get_started",
      {
        title: "Start here: your first step with ProductClank",
        description:
          "A guided first step for a new user: a free personal growth assistant that finds the conversations on social where people talk about what you know, drafts a reply in your voice, and sends you the best ones every morning. Free setup and a free first run.",
      },
      () => ({
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: `I just connected ProductClank. Show me what it can do, starting with my first step.\n\n${FIRST_STEPS}`,
            },
          },
        ],
      })
    );
  }

  server.registerPrompt(
    "grow_product",
    {
      title: "Grow a product on ProductClank",
      description:
        `A ready-made operating procedure for growing a product with ProductClank campaigns: resolve product → budget → research (free) → ${PROMPT_PLAYS[profile]} → report results.`,
      argsSchema: {
        product: z
          .string()
          .describe("The product to grow — name, website URL, or a short description"),
      },
    },
    ({ product }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: playbookFor(profile, product),
          },
        },
      ],
    })
  );

  server.registerPrompt(
    "setup_content_space",
    {
      title: "Set up a brand's content engine",
      description:
        "An onboarding interview for the content engine: brand → audience → tone (archetype options) → example posts → platforms → post types → topics, then one free setup_content_space call, first drafts in that voice, and the approve / tweak / teach loop.",
      argsSchema: {
        brand: z.string().describe("The brand or product to set content up for — name, website URL, or a short description"),
      },
    },
    ({ brand }) => ({
      messages: [
        {
          role: "user",
          content: { type: "text", text: CONTENT_SETUP.replace("{{brand}}", brand) },
        },
      ],
    })
  );

  server.registerResource(
    "capabilities",
    CAPABILITIES_RESOURCE_URI,
    {
      title: "ProductClank connector capabilities & costs",
      description:
        "Tool roster grouped by persona (grow / earn / content campaigns / Content Studio) with credit costs — read before planning spend.",
      mimeType: "text/markdown",
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "text/markdown",
          text: `# ProductClank connector — tools & costs

## Grow (builder persona)
| Tool | Cost |
|---|---|
| search_products / create_product | free |
| analyze_url (derive keywords + search context from a site — only when you cannot browse) | 3 |
| get_post_replies (the replies under any X post: author, text, engagement) | 1 per 100 replies read |
| create_campaign | 10 |
| run_research / get_research | free |
| generate_posts | 12 per post discovered |
| get_posts / list_campaigns / get_campaign | free |
| get_campaign_activity (what's new since last check) | free |
| get_campaign_results (spend vs outcomes) | free |
| update_campaign (keywords, platform + targeting, sources, relevance bar, pause, visibility) | free |
| set_campaign_schedule | free to set — then 12 per post found, on its own, until stopped |
| review_posts | 2 per post (dry_run billed too) |
| regenerate_replies | 5 per reply |
| edit_reply (rewrite one draft) | free |
| skip_posts (delete posts the user skips) | free |
| publish_posts (release approved drafts of a private campaign to the community) | free — then 20 per reply the community posts |
| add_delegate | free |${BOOST_CAPABILITY_ROW[profile]}

## Content
| Tool | Cost |
|---|---|
| suggest_content_campaign | free (dry-run) |
| create_content_campaign | 1000 |
| set_content_bounty (cash prize pool creators compete for; preview, then confirmed:true → fund_url where the user deposits) | free — the pool + a platform fee is paid by the user at fund_url |

## Action campaigns (tasks: one action in one place, by members from their own accounts)
| Tool | Cost |
|---|---|
| create_action_campaign (read productclank://guides/action-campaign first; dry run, then confirmed:true → held) | free |
| publish_action_tasks | 20 per task opened — cash tasks also need the user's deposit at fund_url (+10%) |
| update_action_tasks / get_action_campaign_results / review_submissions | free (approving pays the task's reward) |
| set_scout_terms | free to set; each proof on a scout-fee task then gets an AI pre-review in credits (see check_balance) |
| claim_task / release_task / upload_proof_screenshot (participant) | free |
| get_content_campaign_results | free |

## Content Studio (the user's OWN pipeline — drafts they approve; nothing publishes)
| Tool | Cost |
|---|---|
| list_content_spaces / get_content_workspace | free |
| setup_content_space (onboarding interview → calibrated space; can create a solo space) | free by fields · 5 if a brand_doc is pasted |
| manage_content_topics (list / add / update / remove / suggest) | free |
| write_content_candidates (drafts in the brand voice, auto-scored) | free |
| get_content_queue (drafts + reviewer scores) | free |
| get_content_draft (one draft + earlier versions) | free |
| revise_content_draft — stage / discard / edit / plan / restore | free |
| revise_content_draft — revise (presets) / fix / humanize / review | 2 each |
| teach_content_voice (reaction → standing KB rule) | 1 |
| attach_content_image (photo by link or bytes) | free |
| publish_content_draft (post now / schedule / quote; preview first) | 1 per post on Post for Me, free on own Typefully |

## Earn (participant persona)
| Tool | Cost |
|---|---|
| find_opportunities (reply drafts to post) | free |
| hold_opportunity / release_opportunity (10-min hold, one at a time) | free |
| submit_participation | free — EARNS points/credits for the user |
| join_space (join a community's squad with an invite code) | free |
| find_open_campaigns (content + take-action campaigns) | free |
| get_campaign_brief | free |
| submit_campaign_work | free — EARNS Stars/points on owner approval |
| get_my_submissions | free |
| get_earnings | free |
| apply_ai_creator (list an openly-AI creator account for paid briefs; private, reviewed ~48h) | free |
| verify_ai_creator (bio-code check: X live, other platforms by hand) / get_ai_creator_status (applications + briefs open to AI creators) | free |${SCOUT_SECTION[profile]}

## Credits
Pay per action: every tool is open on every account; an action runs if the balance covers it. No plan is needed to try anything.
check_balance (free) returns the balance plus live pricing — per-action costs in credits and USD, each play at test / standard / scale (pricing.plays), top-up packs, plans. Quote those; never guess. credit_history is free.
Top-ups never expire and happen on the webapp only: www.productclank.com/credits/purchase. Plans are optional — a lower per-credit rate for steady monthly spend; plan credits reset monthly and do not roll over.
Users cap connector spend in Profile → Connected Apps; a cap error means the user must raise it there.

## Support
report_issue and get_support_status are free. Report a failure or a dead end (with the tool, error code and what you tried) instead of retrying in a loop; a human replies to the ticket.`,
        },
      ],
    })
  );
}
