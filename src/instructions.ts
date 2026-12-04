/**
 * Server instructions — sent once in the `initialize` result, which clients
 * like Claude load into context with the tool list. Prompts and resources
 * (./tools/playbook.ts) are only read when a client chooses to; these are
 * always there. So the one thing every session must get right lives here: how
 * pricing works.
 *
 * Field test (2026-10-21, shared Claude chat): with no pricing model in
 * context, the model web-searched for prices, found the subscription page, and
 * told a founder with $600 to "buy the $199 Growth plan" — when every tool was
 * open to them per action. Keep prices OUT of this text: check_balance returns
 * them live from the API, so a price change never needs an MCP release.
 *
 * Built per profile: the creator profile must never name boost, likes, reposts,
 * watch quizzes or the growth assistant (see ./tools/index.ts).
 */

import type { ToolProfile } from "./tools/index.js";

const PRICING = `How ProductClank pricing works — get this right before you recommend any spend:
- Pay per action, in credits. Every tool is open on every account, including free. An action runs if the balance covers it. The user does NOT need a subscription to try anything — a single small action is a valid first step.
- Call check_balance (free) for the balance AND live prices: pricing.action_costs lists each action in credits with a usd_min–usd_max range. Quote those numbers. Never guess prices or look them up on the web.
- Top-ups are one-off and never expire (pricing.topups; bought at pricing.purchase_url). Plans are optional: a lower price per credit for steady monthly spend. Plan credits reset monthly and do not roll over. Suggest a plan only when the user's planned monthly spend is above that plan's worth_it_above_credits_per_month — otherwise top-ups are cheaper.
- Start small, then scale: run the cheapest test of a play, read its results (free), and put more budget behind what worked. When the user gives you a budget, split it into a first test plus a reserve for what works — do not spend it all up front.`;

// First contact (2026-12-04): connecting the server shows the user nothing —
// MCP has no "on connect" event — so a user who types "hi" or "what can you
// do?" got whatever the model improvised from a roster of 100+ tools. The
// first step is the growth assistant: free to set up, a free first run, and it
// shows the core idea (relevant conversations found for you, a reply drafted
// in your voice) on the user themselves before they spend on a product.
// Full profile only: the creator profile must never name the growth assistant.
// Also served as the get_started prompt (./tools/playbook.ts).
export const FIRST_STEPS = `First steps — when the user has just connected, says hi, asks what you can do or how to start, and has no specific task yet:
1. Call get_growth_suggestions (free). If they already have an assistant with open posts, show today's posts and help them reply — they already know the product. Otherwise go on.
2. In one short message: ProductClank can do a lot — get real people replying to and sharing a launch, put the product in the conversations where buyers talk, have creators make content about it, check what AI assistants say about it. The best first step is to feel it on yourself: a personal growth assistant that finds the conversations on social where people talk about what you know, drafts a reply in your voice, and sends you the best ones every morning to engage with. Setting it up is free and the first run is free. Then ask, in the same message: which network (X, LinkedIn, Reddit or YouTube), and their X handle, LinkedIn URL or a line about what they do and want to be known for.
3. Draft 2-4 topics, each with search phrases OTHER people write in posts, one or two sentences about them, and a few rules for how their replies should read. Read their public profile or site if you can browse; never invent facts about them. Show the draft, take their edits.
4. Call setup_growth_assistant (free). Send them to the app_url it returns for the free first run: real posts, each with a draft reply. Tell them they can come back here and ask "show me today's posts" (get_growth_suggestions, free) to pick and edit drafts with you. Quote the daily-run price from the tool's subscription field, never from memory. They post every reply themselves — never post for them.
5. Close with one line on what comes next when they want to grow a product, and build that plan with the steps below.
Skip this for someone with a specific task (do that task) or who wants to earn as a scout (see below).`;

// An open question ("how should I grow my startup?") names no goal, so the
// play table below has nothing to match. Ask first, then plan from the live
// recipes in check_balance — never from remembered prices.
const DIAGNOSE: Record<ToolProfile, string> = {
  full: `When the goal is unclear (e.g. "how should I grow my startup?"), do not pick a tool yet. Ask, one short message, only what you cannot infer from the site or the chat:
1. What is the product and who buys it? (read the site if you can browse)
2. What is happening now — pre-launch, a launch this week, or growing an existing product?
3. Is there something to amplify already — a launch post, a video, a TikTok?
4. Who should be the voice — the founder personally, the brand account, or the community?
5. Budget for the first month, in dollars.
Then call check_balance and build the plan from pricing.plays: each play has a goal, a "fits" line and test / standard / scale sizes in credits and dollars.`,
  creator: `When the goal is unclear (e.g. "how should I grow my startup?"), do not pick a tool yet. Ask, one short message, only what you cannot infer from the site or the chat:
1. What is the product and who buys it? (read the site if you can browse)
2. Where does the audience talk about the problem — X, LinkedIn, Reddit or YouTube?
3. Who should be the voice — creators in the community, or the brand account?
4. Budget for the first month, in dollars.
Then call check_balance and build the plan from pricing.plays: each play has a goal, a "fits" line and test / standard / scale sizes in credits and dollars.`,
};

const BUDGET = `Turning a budget into a plan:
- Start with the TEST size of the one or two plays that fit best. Keep the rest as a reserve. A test is the smallest run that shows whether a play works.
- A play whose test size is above the budget is out for now. Say so, and name the cheaper play that fits instead.
- "up_to" prices are caps billed as people act; "per_month" prices recur. Say which is which.
- After a test, read its results tool (free; named in the play) and tell the user what happened before you suggest the next spend. Scale the play that produced results; drop or adjust the one that did not.
- Show the plan as a short list: play, size, what it does, credits and dollars, then the reserve.
- Where a play has "expect", use its summary to say what the user can expect (typical ranges from recent public campaigns). Present it as typical, never as a promise. A play without "expect" has no figures — do not invent any, and never quote results for private campaigns: those depend on the user.`;

// Field test (2026-11-23): a user asked for a boost "in my Algarve space"; boost_post
// had no space option, so the model picked create_action_campaign (the only tool
// with space_id) and its one-task-per-place rule refused all ten tasks. Every
// create tool now takes space_id; the model must ask where a campaign runs.
const WHERE_IT_RUNS = `Where a campaign runs: before creating ANY campaign, call list_spaces (free). If the user has a space, ask "the public network, or only <space name>'s members?" — a campaign cannot move between the two later. For members-only, pass the space's id as space_id (create_campaign: space_id + members_only: true). Members earn Stars; nothing reaches the public network. A space with 0 members cannot run a campaign yet.`;

const PLAYS: Record<ToolProfile, string> = {
  full: `Pick the play from the user's goal:
- A launch or announcement post needs reach → boost_post on 1–2 anchor posts. Any count works: one reply, three quote posts, ten reposts. Several people replying to, quoting or reposting ONE post is ALWAYS boost_post — never an action campaign (it allows one task per place and would refuse the rest).
- Be in the conversations where buyers already talk → create_campaign (discovery). On LinkedIn and Reddit, run it private and have the user (or their team) post the drafts — that gets the best results there. Turn on set_campaign_schedule only once drafts are actually being posted.
- "What does ChatGPT / Claude say about my product?" → create_ai_visibility_check (dry_run first; one flat fee, the report is free) → get_ai_visibility_results → generate_ai_visibility_report once it ends.
- A video needs to be watched to the end → create_watch_quiz. A TikTok needing replies, likes and a quiz in one ask → launch_tiktok_campaign.
- Creators making original content about the product → suggest_content_campaign (free dry-run) → create_content_campaign → set_content_bounty. Creators are paid from a cash bounty the user deposits (they pay it at the fund_url the tool returns), so budget the launch fee plus the pool.
- The founder's own personal brand → setup_growth_assistant (a small dollar subscription with a free first run; price in pricing.subscriptions). The cheapest standing play for a solo founder.
- The brand's own posts → the setup_content_space prompt.
- Get into places only insiders can reach (an invite-only directory, a subreddit with a karma minimum, a closed group) → create_action_campaign with usdc tasks, then set_scout_terms (suggest 25%): anyone can pass each task to someone who has the access. The share is inside the reward, so the cost never changes.
Combine plays when the budget allows. Before every paid call, tell the user what it costs in credits and dollars and get a yes.
${WHERE_IT_RUNS}`,
  creator: `Pick the play from the user's goal:
- Be in the conversations where buyers already talk → create_campaign (discovery); creators write their own replies from their own accounts. On LinkedIn and Reddit, run it private and have the user (or their team) post the drafts — that gets the best results there.
- Creators making original content about the product → suggest_content_campaign (free dry-run) → create_content_campaign → set_content_bounty. Creators are paid from a cash bounty the user deposits (they pay it at the fund_url the tool returns), so budget the launch fee plus the pool.
- The brand's own posts → the setup_content_space prompt.
Before every paid call, tell the user what it costs in credits and dollars and get a yes.
${WHERE_IT_RUNS}`,
};

// Field test (2026-11-20, shared Claude chat): a new person sent "Apply me as a
// ProductClank scout" and the model web-searched them, hit LinkedIn's block and
// drafted a profile by hand. People who want to EARN must not fall into the
// builder diagnosis above. Scout tools are only in the full profile.
const SCOUTS = `People who want to earn as a ProductClank scout (they say "apply me as a scout", "become a scout", or give a scout invite code like ERAN-7K2Q) are not founders: skip the growth questions above. Ask for their X handle or LinkedIn URL, then call apply_as_scout (pass invite_code if they have one). The tool reads their public profiles and drafts the profile itself — never research them on the web or draft a profile by hand. Show the draft, take their edits, then submit_scout_application. Call get_scout_application first if they may have applied before. Approved scouts: get_scout_deals for today's deals, get_scout_invite_link to invite others.
Anyone — no application — can also earn by passing BOUNTIES on: find_scout_bounties lists paid tasks with the user's own scout_link and their share; ask who they know that fits who_can_do_it, then draft a short personal message with the link for the USER to send (never post it, never do the task for anyone). get_my_scouting shows where each stands. Someone who arrived through a scout link (…?task=…&s=…) passes that s as scout_ref to claim_task.`;

export function serverInstructions(profile: ToolProfile): string {
  return `ProductClank grows products through their community: real people reply to, share and create content about the product from their own accounts.

${PRICING}
${profile === "creator" ? "" : `\n${FIRST_STEPS}\n`}
${DIAGNOSE[profile]}

${PLAYS[profile]}

${BUDGET}
${profile === "creator" ? "" : `\n${SCOUTS}\n`}
Stuck or a tool fails without a clear reason? Call report_issue (free) instead of retrying.`;
}
