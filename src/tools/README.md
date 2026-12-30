# MCP tools — structure & how to add one

Tools are **grouped by domain**, one file per domain, mirroring the
[agent-skill](https://github.com/covariance-network/productclank-agent-skill)'s
capability folders. Each domain file exports a `register<Domain>Tools(server)`
function; [`index.ts`](./index.ts) composes them. This keeps each tool small and
makes adding endpoints a repeatable, low-conflict change.

```
src/
├── lib/api/            REST client, one file per domain
│   ├── client.ts       base transport (per-user agent key resolved at request time)
│   ├── products.ts     searchProducts, createProduct
│   ├── boost.ts        boostPost
│   ├── watchQuiz.ts    createWatchQuiz, suggestQuizQuestions, getWatchQuizResults
│   ├── aiVisibility.ts createAiVisibilityCheck, getAiVisibilityResults, generateAiVisibilityReport
│   ├── content.ts      composeContentCampaign, createContentCampaign
│   ├── contentStudio.ts listContentSpaces, getContentWorkspace, setupContentWorkspace, list/add/update/remove/suggestContentTopics, writeContentCandidates, getContentQueue, actOnContentDraft, teachContentVoice
│   ├── campaigns.ts    create/list/getCampaign, run/getResearch, generate/getPosts, reviewPosts, regenerateReplies, skipPosts, updateCampaign, getCampaignActivity, getCampaignResults, addDelegate
│   ├── participation.ts getParticipationFeed, submitParticipation, getEarnings, getCreditHistory
│   ├── scout.ts        getScoutDeals, claimScoutDeal, releaseScoutDeal, reportScoutDealProgress, rateScoutDeal, getScoutEarnings, startScoutApplication, getScoutApplication, submitScoutApplication, getScoutInvites
│   ├── aiCreators.ts   applyAiCreator, verifyAiCreator, getAiCreatorStatus
│   ├── spaces.ts       listCampaignSpaces, createSpace, listSquads, hireSquad
│   ├── posts.ts        getPostReplies
│   ├── inboundPitches.ts listInboundPitches, decideInboundPitch (owner API, not the public Agents API)
│   ├── support.ts      reportIssue, getSupportTickets
│   ├── quoteAuthority.ts getQuoteAuthority, suggestQuotePeople, findQuoteMoments, startQuoteDrafts, getQuoteDrafts
│   ├── authorize.ts    authorizeUser (server-side, OAuth callback)
│   └── index.ts        barrel — `import * as api from "../lib/api/index.js"`
└── tools/
    ├── _shared.ts      getUserId / textResult / errorResult / NOT_AUTHED / DecisionOffer
    ├── instrument.ts   registerTool proxy → PostHog tool-call / tool-error events
    ├── products.ts     registerProductTools       → search_products, create_product
    ├── credits.ts      registerCreditTools        → check_balance, credit_history
    ├── boost.ts        registerBoostTools         → boost_post
    ├── watchQuiz.ts    registerWatchQuizTools     → create_watch_quiz, suggest_quiz_questions, get_watch_quiz_results (full profile only)
    ├── tiktokCampaign.ts registerTikTokCampaignTools → launch_tiktok_campaign (full profile only)
    ├── aiVisibility.ts registerAiVisibilityTools   → create_ai_visibility_check, get_ai_visibility_results, generate_ai_visibility_report (full profile only)
    ├── content.ts      registerContentTools       → suggest_content_campaign, create_content_campaign
    ├── contentStudio.ts registerContentStudioTools → list_content_spaces, get_content_workspace, setup_content_space, manage_content_topics, write_content_candidates, get_content_queue, get_content_draft, revise_content_draft, teach_content_voice, attach_content_image, publish_content_draft
    ├── campaigns.ts    registerCampaignTools      → list_spaces, create/list/get_campaign, run/get_research, generate/get/review_posts, regenerate_replies, skip_posts, get_campaign_activity, get_campaign_results, update_campaign, add_delegate
    ├── participation.ts registerParticipationTools → find_opportunities, hold_opportunity, release_opportunity, submit_participation, get_earnings, join_space, find_open_campaigns, get_campaign_brief, submit_campaign_work, get_my_submissions
    ├── games.ts        registerGameTools          → get_game_status, join_game (full profile only)
    ├── growthAssistant.ts registerGrowthAssistantTools → setup_growth_assistant, prepare_growth_assistant, get_growth_suggestions (full profile only)
    ├── quoteAuthority.ts registerQuoteAuthorityTools → get_quote_authority, suggest_quote_people, find_quote_moments, draft_quote_post (full profile only)
    ├── scout.ts        registerScoutTools         → get_scout_deals, claim_deal, release_deal, report_deal_progress, rate_deal, get_scout_earnings, apply_as_scout, get_scout_application, submit_scout_application, get_scout_invite_link (full profile only)
    ├── aiCreators.ts   registerAiCreatorTools     → apply_ai_creator, verify_ai_creator, get_ai_creator_status (every profile)
    ├── squads.ts       registerSquadTools         → create_space, find_squads, hire_squad (full profile only)
    ├── posts.ts        registerPostTools          → get_post_replies (full profile only)
    ├── inboundPitches.ts registerInboundPitchTools → list_inbound_pitches, decide_inbound_pitch (owner only: hidden unless the session's user is in OWNER_USER_IDS)
    ├── support.ts      registerSupportTools       → report_issue, get_support_status
    ├── dailyUpdate.ts  dashboard link + how to show found posts (get_posts), the daily task offered by set_campaign_schedule
    ├── playbook.ts     registerPlaybook           → grow_product + setup_content_space prompts + productclank://capabilities resource
    └── index.ts        registerTools() — composes the above
```

## Current tools

| Tool | Domain | Wraps | Cost |
|---|---|---|---|
| `search_products` | products | `GET /agents/products/search` | free |
| `create_product` | products | `POST /agents/products` | free |
| `check_balance` | credits | `GET /agents/credits/balance` (balance + live `pricing`) | free |
| `credit_history` | credits | `GET /agents/credits/history` | free |
| `boost_post` | boost | `POST /agents/campaigns/boost` | 20 cr/draft (replies, quote; `count` 1–10) / likes 300 cr per 30 (`count` 1–300 at 10 cr each) / bookmarks, repost 300 cr per 10 (`count` 1–100 at 30 cr each); `watch_quiz` +100 cr per graded answer |
| `create_watch_quiz` | watchQuiz | `POST /agents/campaigns/watch-quiz` | 100 cr per correct answer over 24h (wrong free) (cap `max_answers`, default 20); 0 at create |
| `launch_tiktok_campaign` | tiktokCampaign | `boost` ×2 + `watch-quiz` (via boost `watch_quiz`) | likes 10 cr each (`likes_count` 1–300, default 30 = 300 cr) + replies 20 cr each up front; quiz 100 cr per correct answer (cap `quiz_answers` 0–1000, default 10); +40 cr if questions are suggested. Plan call free, `confirmed: true` creates |
| `suggest_quiz_questions` | watchQuiz | `POST /agents/campaigns/watch-quiz/suggest-questions` | 40 cr (only on success) |
| `get_watch_quiz_results` | watchQuiz | `GET /agents/campaigns/watch-quiz/{id}` | free |
| `create_ai_visibility_check` | aiVisibility | `POST /agents/campaigns/ai-visibility` (`dry_run` first) | 1000 cr flat at create; report free |
| `get_ai_visibility_results` | aiVisibility | `GET /agents/campaigns/ai-visibility/{id}` | free |
| `generate_ai_visibility_report` | aiVisibility | `POST /agents/campaigns/ai-visibility/{id}/report` | free |
| `suggest_content_campaign` | content | `POST /agents/campaigns/content` (`dry_run`) | free |
| `create_content_campaign` | content | `POST /agents/campaigns/content` | 1000 cr |
| `create_action_campaign` | actionTasks | `POST /agents/campaigns/actions` (dry run until `confirmed`) | free — tasks are charged at publish |
| `publish_action_tasks` | actionTasks | `POST /agents/campaigns/actions/{id}/publish` | 20 cr per task opened |
| `update_action_tasks` | actionTasks | `PATCH /agents/campaigns/actions/{id}/tasks` | free |
| `get_action_campaign_results` | actionTasks | `GET /agents/campaigns/actions/{id}` | free |
| `review_submissions` | actionTasks | `POST /agents/campaigns/{id}/submissions/{sid}/review` | free (approve pays the task reward) |
| `claim_task` / `release_task` | actionTasks | `POST /agents/participate/campaigns/{id}/tasks/{taskId}/claim` · `/release` (claim takes `scout_ref`) | free |
| `find_scout_bounties` | actionTasks | `GET /agents/participate/scout-bounties` | free |
| `get_task_scout_link` | actionTasks | `GET /agents/participate/campaigns/{id}/tasks/{taskId}/scout-link` | free |
| `get_my_scouting` | actionTasks | `GET /agents/participate/scouting` | free |
| `set_scout_terms` | actionTasks | `PATCH /agents/campaigns/actions/{id}/tasks` (`edit` with `scout_fee_pct` / `payout_hold_days` only; no `task_ids` = every draft/open usdc task, read via `GET …/actions/{id}`) | free (each proof then gets an AI pre-review in credits) |
| `choose_refund` | actionTasks | `GET` / `POST /agents/campaigns/actions/{id}/refund` | free (credits back, or cash at $100+) |
| `upload_proof_screenshot` | actionTasks | `POST /agents/participate/proof-upload` | free |
| `set_content_bounty` | content | `POST /agents/campaigns/content/{id}/bounty` (`dry_run` until `confirmed`) | free — the user deposits the pool at `fund_url` |
| `list_content_spaces` | contentStudio | `GET /agents/content/spaces` | free |
| `get_content_workspace` | contentStudio | `GET /agents/content/workspace` | free |
| `setup_content_space` | contentStudio | `POST /agents/content/workspace` | free (5 cr with brand_doc) |
| `manage_content_topics` | contentStudio | `GET/POST/PATCH/DELETE /agents/content/topics`, `POST …/topics/suggest` | free |
| `write_content_candidates` | contentStudio | `POST /agents/content/candidates` | free |
| `get_content_queue` | contentStudio | `GET /agents/content/queue` | free |
| `get_content_draft` | contentStudio | `GET /agents/content/drafts` | free |
| `revise_content_draft` | contentStudio | `PATCH /agents/content/drafts` | free / 2 cr |
| `teach_content_voice` | contentStudio | `POST /agents/content/feedback` | 1 cr |
| `attach_content_image` | contentStudio | `POST` / `DELETE /agents/content/media` (image by https URL or base64; `remove` detaches) | free |
| `publish_content_draft` | contentStudio | `GET` (accounts) / `POST` (post now or schedule; `quote_url`; preview until `confirmed`) / `DELETE` (`cancel`) `/agents/content/publish` | 1 cr per post on Post for Me; free on own Typefully |
| `list_spaces` | campaigns | `GET /agents/spaces` | free |
| `create_campaign` | campaigns | `POST /agents/campaigns` (`space_id` + `members_only` = members-only in a space; private = `digest_enabled: true` unless told otherwise) | 10 cr |
| `list_campaigns` / `get_campaign` / `get_posts` | campaigns | `GET /agents/campaigns{,/{id},/{id}/posts}` | free |
| `run_research` / `get_research` | campaigns | `POST/GET /agents/campaigns/{id}/research` | free |
| `generate_posts` | campaigns | `POST /agents/campaigns/{id}/generate-posts` with `async: true` (`max_posts` caps the run); returns a `run_id` at once | 12 cr/post, up to the campaign's per-run size |
| `get_run_status` | campaigns | `GET /agents/campaigns/{id}/runs/{runId}` (or `latest`); waits up to ~25 s for the next step (`runWait.ts`), sends MCP progress notifications when the client asked | free |
| `review_posts` | campaigns | `POST /agents/campaigns/{id}/review-posts` | 2 cr/post |
| `regenerate_replies` | campaigns | `POST /agents/campaigns/{id}/regenerate-replies` | 5 cr/reply |
| `skip_posts` | campaigns | `POST /agents/campaigns/{id}/skip-posts` (delete skipped posts + drafts; claimed/reserved kept in `blocked`) | free |
| `update_campaign` | campaigns | `PATCH /agents/campaigns/{id}` | free |
| `get_campaign_activity` | campaigns | `GET /agents/campaigns/{id}/activity` | free |
| `get_campaign_results` | campaigns | `GET /agents/campaigns/{id}/results` | free |
| `add_delegate` | campaigns | `POST /agents/campaigns/{id}/delegates` | free |
| `find_opportunities` | participation | `GET /agents/participate/feed` | free |
| `hold_opportunity` | participation | `POST /agents/participate/hold` | free (10-min hold, one per user) |
| `release_opportunity` | participation | `DELETE /agents/participate/hold` | free |
| `submit_participation` | participation | `POST /agents/participate/submit` | earns |
| `get_earnings` | participation | `GET /agents/participate/earnings` | free |
| `create_space` | squads | `POST /agents/spaces` (`seed: false`) | free |
| `find_squads` | squads | `GET /agents/squads` | free |
| `hire_squad` | squads | `POST /agents/squads/hire` (brokered request only with `confirmed: true`) | free |
| `join_space` | participation | `POST /agents/spaces/join` | free (idempotent) |
| `get_game_status` | games | `GET /agents/games` | free |
| `join_game` | games | `POST /agents/games/join` | free (idempotent) |
| `find_open_campaigns` | participation | `GET /agents/participate/campaigns` | free |
| `get_campaign_brief` | participation | `GET /agents/participate/campaigns/{id}` | free (watch quizzes: `participation: "human_only"` → send the user to the page) |
| `submit_campaign_work` | participation | `POST /agents/participate/campaigns/{id}/submissions` | earns |
| `get_my_submissions` | participation | `GET /agents/participate/campaigns/{id}/my-submissions` | free |
| `setup_growth_assistant` | growthAssistant | `POST /agents/growth-assistant` | free ($9/month or $99/year subscription in the app) |
| `prepare_growth_assistant` | growthAssistant | `POST /agents/growth-assistant/handoffs` | free to prepare; optional X/LinkedIn preview ≈ 1 credit per post returned (agent's account). For a chat agent helping SOMEONE ELSE: returns a link the person signs in to and confirms |
| `get_growth_suggestions` | growthAssistant | `GET /agents/growth-assistant` | free |
| `apply_ai_creator` | aiCreators | `POST /agents/ai-creators` | free |
| `verify_ai_creator` | aiCreators | `POST /agents/ai-creators/{listingId}/verify` | free |
| `get_ai_creator_status` | aiCreators | `GET /agents/ai-creators` | free |
| `get_quote_authority` | quoteAuthority | `GET /agents/content/authority` | free |
| `suggest_quote_people` | quoteAuthority | `POST /agents/content/authority/suggest` | first free, then 50 cr |
| `find_quote_moments` | quoteAuthority | `POST /agents/content/authority` | first free (5 people), then 50 cr |
| `draft_quote_post` | quoteAuthority | `POST` + `GET /agents/content/authority/drafts` | free |
| `get_scout_deals` | scout | `GET /agents/scout/deals` | free |
| `claim_deal` | scout | `POST /agents/scout/deals/{dealId}/claim` | free |
| `release_deal` | scout | `POST /agents/scout/deals/{dealId}/release` | free |
| `report_deal_progress` | scout | `POST /agents/scout/deals/{dealId}/progress` | free |
| `rate_deal` | scout | `POST /agents/scout/deals/{dealId}/rating` | free |
| `get_scout_earnings` | scout | `GET /agents/scout/earnings` | free |
| `get_scout_invite_link` | scout | `GET /agents/scout/invites` | free |
| `apply_as_scout` | scout | `POST` + `GET /agents/scout/application` | free |
| `get_scout_application` | scout | `GET /agents/scout/application` | free |
| `submit_scout_application` | scout | `PUT /agents/scout/application` | free |
| `get_post_replies` | posts | `POST /agents/posts/replies` | 1 cr per page of up to 100 replies read (`limit` 1–500, default 100); X only |
| `report_issue` | support | `POST /agents/support` | free |
| `get_support_status` | support | `GET /agents/support` | free |

## Adding a new tool

1. **API fn** — add a typed function to the matching `src/lib/api/<domain>.ts`
   (or create a new domain file + export it from `src/lib/api/index.ts`). Pass the
   acting user's id as `request()`'s first argument — the call authenticates as
   that user's own per-user agent (no `caller_user_id` field; the backend 403s
   non-trusted agents that send one).
2. **Tool** — in `src/tools/<domain>.ts`, `server.registerTool(...)` inside the
   domain's `register<Domain>Tools`. Resolve the user with `getUserId(extra)`;
   return via `textResult` / `errorResult`. Set `annotations`
   (`readOnlyHint` for reads; `destructiveHint` when it spends credits).
   If the result carries something the *user* must know or decide, add a
   `user_note` and/or a `decision_offer` (see `_shared.ts`) — the tool
   description is read by the model, not by the person paying. Telemetry is
   automatic: every tool registered through `registerTools` goes through the
   `instrument.ts` proxy.
3. **Wire it** — if you added a new domain, call its registrar in
   [`index.ts`](./index.ts).
4. **Parity** — add the endpoint to [`../../capabilities.json`](../../capabilities.json)
   with an `mcp` status (`live` once shipped) and update
   [`../../CAPABILITIES.md`](../../CAPABILITIES.md). CI (`npm run check:parity`)
   fails if the skill references an endpoint missing from `capabilities.json`.
5. **Verify** — `npm run typecheck`.

## New parameters on an existing tool don't reach stale clients

Adding a parameter to an existing tool does not reach clients that cached its
schema. A client connected before the deploy keeps the OLD input schema for a
tool it already knows (often with `additionalProperties: false`, so the new
field is rejected), even though it does pick up NEW tool names. When a new
capability must work immediately, expose it as a new tool too (or tell users
to reconnect). Example: `scout_fee_pct` on `create_action_campaign` (#83) →
`set_scout_terms`.

The server already declares `tools.listChanged` (the SDK sets it), but it
never needs to send `notifications/tools/list_changed`: sessions live in
memory, a redeploy drops them all, and the client re-initializes on the 404.
Whether the client then refreshes a cached schema is up to the client.

## Tool-list budget

Every client loads the whole tool list on every request, so its size is paid by
every user. `npm run check:tools` (CI: `tool-budget`) fails when a tool
description is over 700 characters, an input has no description, or a tool has
no annotations, and prints the total size per profile. Keep a description to
what the tool is for, when to use it, and the decisions the user must make;
put per-field detail on the field, and anything about the outcome in the result.
