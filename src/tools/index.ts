/**
 * MCP tool registry for the ProductClank connector.
 *
 * Tools are grouped by domain, one file each. To add a tool: extend (or add) a
 * domain module that exports a `register<Domain>Tools(server)` function, add its
 * REST call under ../lib/api/, wire it below, and record the endpoint in
 * ../../capabilities.json. See ./README.md for the full checklist.
 *
 * Tools are registered through the analytics proxy (./instrument.ts), so every
 * tool is in the PostHog funnel without a per-tool tracking call.
 */

import { McpServer, type RegisteredTool } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerProductTools } from "./products.js";
import { registerCreditTools } from "./credits.js";
import { registerBoostTools } from "./boost.js";
import { registerContentTools } from "./content.js";
import { registerContentStudioTools } from "./contentStudio.js";
import { registerCampaignTools } from "./campaigns.js";
import { registerParticipationTools } from "./participation.js";
import { registerGameTools } from "./games.js";
import { registerSupportTools } from "./support.js";
import { registerScoutTools } from "./scout.js";
import { registerGrowthAssistantTools } from "./growthAssistant.js";
import { registerQuoteAuthorityTools } from "./quoteAuthority.js";
import { registerWatchQuizTools } from "./watchQuiz.js";
import { registerAiVisibilityTools } from "./aiVisibility.js";
import { registerTikTokCampaignTools } from "./tiktokCampaign.js";
import { registerAiCreatorTools } from "./aiCreators.js";
import { registerActionTaskTools } from "./actionTasks.js";
import { registerPostTools } from "./posts.js";
import { registerSquadTools } from "./squads.js";
import { registerInboundPitchTools } from "./inboundPitches.js";
import { registerPlaybook } from "./playbook.js";
import { instrumentTools } from "./instrument.js";

/**
 * Which slice of the tool roster an endpoint serves.
 *
 * - `full`     — every tool. Served at /mcp (Claude, ChatGPT, the registry).
 * - `creator`  — creator-campaign tools only: a brand commissions creators, and
 *                creators get paid for ORIGINAL content they publish from their
 *                own accounts. Served at /creator for Meta's Muse connector
 *                directory.
 *
 * Why `creator` exists: Meta's Spam community standard bans "offering anything
 * of monetary value in exchange for engagement". Every ProductClank tool is a
 * commission for original content EXCEPT boost_post, which buys `likes` and
 * `repost` — pure engagement signals — and accepts Instagram post URLs, a Meta
 * surface. So the Meta-facing profile must not expose boost_post at all.
 *
 * The boundary is the URL, NOT the OAuth client: `tools/list` is in
 * PUBLIC_MCP_METHODS (src/index.ts) so directory health checks can introspect
 * without authenticating, which means a reviewer can list tools before any
 * client identity exists. A separate endpoint is the only filter that holds.
 *
 * Boost returns to the creator profile once Meta has approved the connector.
 */
export type ToolProfile = "full" | "creator";

/** Returns the owner-only tools, disabled: see ./inboundPitches.ts. */
export function registerTools(
  rawServer: McpServer,
  profile: ToolProfile = "full"
): RegisteredTool[] {
  const server = instrumentTools(rawServer);
  registerProductTools(server, profile); // search_products, create_product
  registerCreditTools(server, profile); // check_balance, credit_history
  // Engagement-signal tool — excluded from the creator profile (see above).
  if (profile !== "creator") registerBoostTools(server); // boost_post
  // Paid watch time on TikTok / Reels is an engagement signal too — same rule.
  if (profile !== "creator") registerWatchQuizTools(server); // create_watch_quiz, suggest_quiz_questions, get_watch_quiz_results
  // Likes + replies + watch quiz on one TikTok in one ask — sells likes, so same rule.
  if (profile !== "creator") registerTikTokCampaignTools(server); // launch_tiktok_campaign
  // Real people ask the AI assistants about the product — research, not commissioned content; full profile only.
  if (profile !== "creator") registerAiVisibilityTools(server); // create_ai_visibility_check, get_ai_visibility_results, generate_ai_visibility_report
  registerContentTools(server); // suggest_content_campaign, create_content_campaign
  // Members post ORIGINAL content in places they already belong to — every profile.
  registerActionTaskTools(server); // create_action_campaign, publish_action_tasks, update_action_tasks, get_action_campaign_results, review_submissions, claim_task, release_task, upload_proof_screenshot, find_scout_bounties, get_task_scout_link, get_my_scouting, set_scout_terms, choose_refund (+ resource productclank://guides/action-campaign)
  registerContentStudioTools(server); // list_content_spaces, get_content_workspace, setup_content_space, manage_content_topics, write_content_candidates, get_content_queue, get_content_draft, revise_content_draft, teach_content_voice, attach_content_image, publish_content_draft
  registerCampaignTools(server, profile); // create/list/get_campaign, run/get_research, generate/get/review_posts, regenerate_replies, skip_posts, get_campaign_activity/results, update_campaign, set_campaign_schedule, add_delegate
  registerParticipationTools(server, profile); // find_opportunities, hold_opportunity, release_opportunity, submit_participation, get_earnings, join_space, find_open_campaigns, get_campaign_brief, submit_campaign_work, get_my_submissions
  // Squad games include reposts of members' posts, an engagement signal — full profile only.
  if (profile !== "creator") registerGameTools(server); // get_game_status, join_game
  // Hire a squad / create a community squad. The self-serve plays name boost_post, so full profile only.
  if (profile !== "creator") registerSquadTools(server); // create_space, find_squads, hire_squad
  // Scout BD outreach — not commissioned content, so not in the creator profile.
  if (profile !== "creator") registerScoutTools(server); // scout deals + earnings, apply_as_scout / get_scout_application / submit_scout_application, get_scout_invite_link
  // Personal brand for the user — reply suggestions they post themselves, not commissioned content.
  if (profile !== "creator") registerGrowthAssistantTools(server); // setup_growth_assistant, prepare_growth_assistant, get_growth_suggestions
  // Commissioned original content from openly-AI creators — every profile.
  registerAiCreatorTools(server); // apply_ai_creator, verify_ai_creator, get_ai_creator_status
  // The user's own quote posts on X (borrowed authority) — not commissioned content.
  if (profile !== "creator") registerQuoteAuthorityTools(server); // get_quote_authority, suggest_quote_people, find_quote_moments, draft_quote_post
  // Reads public replies under a post (research, not commissioned content) — full profile only.
  if (profile !== "creator") registerPostTools(server); // get_post_replies
  registerSupportTools(server); // report_issue, get_support_status (every profile)
  registerPlaybook(rawServer, profile); // grow_product + setup_content_space prompts + productclank://capabilities resource
  // Owner only, hidden from every other session: list_inbound_pitches, decide_inbound_pitch
  return profile === "creator" ? [] : registerInboundPitchTools(server);
}
