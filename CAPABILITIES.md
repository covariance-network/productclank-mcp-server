# MCP ↔ Agent-Skill Parity

**The ProductClank agent REST API (`/api/v1/agents/*`) is the single source of truth.**
The [agent skill](https://github.com/covariance-network/productclank-agent-skill) and
this MCP server are **both wrappers** over that API. They drift unless we keep them
aligned — so every agent endpoint the skill documents is tracked in
[`capabilities.json`](./capabilities.json) with an explicit MCP status.

> Parity means **intentional coverage decisions**, not 1:1. Some skill endpoints are
> deliberately *not* MCP tools (registration/linking is replaced by OAuth; credit
> top-up is kept off the connector for the crypto-policy reason).

## How it stays in sync

1. **`capabilities.json`** — machine-readable matrix (source of truth for this repo).
   Every agent endpoint → `live` | `planned` | `excluded`.
2. **`scripts/check-skill-parity.mjs`** (`npm run check:parity`) — fetches the skill's
   docs from GitHub, extracts every endpoint it references, and **fails** if the skill
   mentions one that isn't in `capabilities.json`. Runs on every PR + weekly cron
   (`.github/workflows/skill-parity.yml`).
3. **PR checklist** — the PR template reminds contributors to update `capabilities.json`
   when an agent capability changes.

**When the check fails (drift):** the skill grew a new capability. Add it to
`capabilities.json` with a status — `planned` (we'll build a tool, set a `tier`),
`excluded` (with a `note` why), or `live` (if you just shipped the tool) — and re-run.

## Status snapshot

Legend: ✅ live · 🔜 planned (tier) · 🚫 excluded

| Endpoint | Status | MCP tool / reason |
|---|---|---|
| `GET /agents/products/search` | ✅ | `search_products` |
| `POST /agents/products` | ✅ | `create_product` (URL-first token-free listing, free) |
| `POST /agents/campaigns/boost` | ✅ | `boost_post` |
| `POST /agents/campaigns/watch-quiz` | ✅ | `create_watch_quiz` (100cr per correct answer, cap `max_answers` people; full profile only) · also `launch_tiktok_campaign` (likes + replies boosts + quiz on one TikTok, one ask) |
| `POST /agents/campaigns/watch-quiz/suggest-questions` | ✅ | `suggest_quiz_questions` (40cr on success) |
| `GET /agents/campaigns/watch-quiz/{id}` | ✅ | `get_watch_quiz_results` (free) |
| `POST /agents/campaigns/actions` | ✅ | `create_action_campaign` (dry run free; confirmed = held, free) |
| `POST /agents/campaigns/actions/{id}/publish` | ✅ | `publish_action_tasks` (20cr per task opened) |
| `PATCH /agents/campaigns/actions/{id}/tasks` | ✅ | `update_action_tasks` (free); `set_scout_terms` (scout share + payout hold only; free) |
| `GET /agents/campaigns/actions/{id}` | ✅ | `get_action_campaign_results` (free) |
| `POST /agents/campaigns/{id}/submissions/{sid}/review` | ✅ | `review_submissions` (free; approve pays the task reward) |
| `POST /agents/participate/campaigns/{id}/tasks/{taskId}/claim` · `/release` | ✅ | `claim_task` · `release_task` (free) |
| `POST /agents/participate/proof-upload` | ✅ | `upload_proof_screenshot` (free) |
| `POST /agents/campaigns/ai-visibility` | ✅ | `create_ai_visibility_check` (flat 1000cr at create, `dry_run` first; the panel earns points, the report is free; full profile only) |
| `GET /agents/campaigns/ai-visibility/{id}` | ✅ | `get_ai_visibility_results` (free) |
| `POST /agents/campaigns/ai-visibility/{id}/report` | ✅ | `generate_ai_visibility_report` (free; waits for the check to end unless `allow_partial`) |
| `POST /agents/campaigns/content` | ✅ | `suggest_content_campaign` (free preview) + `create_content_campaign` (1000cr) |
| `POST /agents/campaigns/content/{id}/bounty` | ✅ | `set_content_bounty` (free; preview → confirmed:true → `fund_url`, the user deposits) · GET folded into `get_content_campaign_results` |
| `GET /agents/content/spaces` | ✅ | `list_content_spaces` (Content Studio) |
| `POST /agents/content/candidates` | ✅ | `write_content_candidates` (Content Studio — free, auto-scored, human-staged drafts) |
| `GET /agents/content/workspace` | ✅ | `get_content_workspace` (Content Studio — the brand's voice + topics; free) |
| `POST /agents/content/workspace` | ✅ | `setup_content_space` (Content Studio onboarding — free by fields, 5cr for a pasted brand_doc) |
| `GET/POST/PATCH/DELETE /agents/content/topics`, `POST /agents/content/topics/suggest` | ✅ | `manage_content_topics` (Content Studio — free) |
| `GET /agents/content/queue` | ✅ | `get_content_queue` (Content Studio — drafts + scores; free) |
| `GET /agents/content/drafts` | ✅ | `get_content_draft` (Content Studio — one draft: per-axis score + earlier versions; free) |
| `PATCH /agents/content/drafts` | ✅ | `revise_content_draft` (Content Studio — stage/discard/edit/plan/tag/restore free; revise presets / fix / humanize / review 2cr) |
| `POST /agents/content/feedback` | ✅ | `teach_content_voice` (Content Studio — reaction → KB rule, 1cr) |
| `POST` / `DELETE /agents/content/media` | ✅ | `attach_content_image` (Content Studio — image by https URL or base64; free) |
| `GET` / `POST` / `DELETE /agents/content/publish` | ✅ | `publish_content_draft` (Content Studio — list accounts, post now or schedule incl. X quote posts after a preview, cancel; 1cr per post on Post for Me, free on own Typefully) |
| `GET /agents/credits/balance` | ✅ | `check_balance` (balance + live `pricing`) |
| `POST /agents/campaigns` | ✅ | `create_campaign` (10cr) |
| `GET /agents/campaigns` | ✅ | `list_campaigns` (caller-scoped for trusted agents) |
| `GET /agents/campaigns/{id}` | ✅ | `get_campaign` |
| `POST /agents/campaigns/{id}/generate-posts` | ✅ | `generate_posts` (12cr/post) |
| `POST/GET /agents/campaigns/{id}/research` | ✅ | `run_research` / `get_research` (free) |
| `GET /agents/campaigns/{id}/posts` | ✅ | `get_posts` |
| `POST /agents/campaigns/{id}/review-posts` | ✅ | `review_posts` (2cr/post, dry_run billed too) |
| `POST /agents/campaigns/{id}/regenerate-replies` | ✅ | `regenerate_replies` (5cr/reply) |
| `POST /agents/campaigns/{id}/delegates` | ✅ | `add_delegate` |
| `PATCH /agents/campaigns/{id}` | ✅ | `update_campaign` (free — keywords merge, discovery sources, relevance bar, pause/resume, visibility flip, platform + Reddit/YouTube targeting, reply approach + tag accounts on X) |
| `GET /agents/campaigns/{id}/activity` | ✅ | `get_campaign_activity` (free — since-watermark delta with live posted links) |
| `GET /agents/campaigns/{id}/results` | ✅ | `get_campaign_results` (free — funnel, approval + survival rates, cost per usable reply) |
| `GET /agents/campaigns/{id}/schedule` | ✅ | `set_campaign_schedule` (free — the un-confirmed call is the read: changes nothing, returns the projection) |
| `PUT /agents/campaigns/{id}/schedule` | ✅ | `set_campaign_schedule` (free to call; **authorizes unattended spend** — 12cr/post found, hourly, no human in the loop. Enabling requires `confirm:true` after showing the projection; the per-app daily spend cap is enforced here as a ceiling because scheduled runs never pass through it) |
| `GET /agents/credits/history` | ✅ | `credit_history` (caller-scoped for trusted agents) |
| `GET /agents/participate/feed` | ✅ | `find_opportunities` (public network + the user's private spaces; a space item carries `campaign.space`; `space_id` narrows to one space) |
| `POST /agents/participate/hold` | ✅ | `hold_opportunity` (10-min hold, one live hold per user, capped server-side) |
| `DELETE /agents/participate/hold` | ✅ | `release_opportunity` (own hold only) |
| `POST /agents/participate/submit` | ✅ | `submit_participation` (author-match vs the EARNING user's linked X handle) |
| `GET /agents/participate/earnings` | ✅ | `get_earnings` (caller-scoped reply counts) |
| `POST /agents/spaces` | ✅ | `create_space` (plain space owned by the user, `seed:false`; the seeded partner path stays a partner integration) |
| `GET /agents/squads` | ✅ | `find_squads` (ProductClank network self-serve first, then brokered squads; full profile only) |
| `POST /agents/squads/hire` | ✅ | `hire_squad` (`productclank` → plays; other squads → brokered request behind `confirmed: true`; full profile only) |
| `POST /agents/spaces/join` | ✅ | `join_space` (invite code → the acting user joins the space; idempotent) |
| `GET /agents/games` | ✅ | `get_game_status` (rank, points, open reply and quote tasks; full profile only) |
| `POST /agents/games/join` | ✅ | `join_game` (optional community invite code; the user picks their community; full profile only) |
| `GET /agents/participate/campaigns` | ✅ | `find_open_campaigns` (public + the user's community campaigns) |
| `GET /agents/participate/campaigns/{id}` | ✅ | `get_campaign_brief` |
| `POST /agents/participate/campaigns/{id}/submissions` | ✅ | `submit_campaign_work` (pending → owner review → Stars/points) |
| `GET /agents/participate/campaigns/{id}/my-submissions` | ✅ | `get_my_submissions` |
| `GET /agents/growth-assistant` | ✅ | `get_growth_suggestions` (free; full profile only) |
| `POST /agents/growth-assistant` | ✅ | `setup_growth_assistant` (free setup; $9/month or $99/year subscription in the app) |
| `POST /agents/growth-assistant/handoffs` | ✅ | `prepare_growth_assistant` (a chat agent prepares an assistant for someone else; link to confirm; optional X/LinkedIn preview; optional space join) |
| `GET /agents/content/authority` | ✅ | `get_quote_authority` (free; full profile only) |
| `POST /agents/content/authority` | ✅ | `find_quote_moments` (first search free, then 50cr) |
| `PUT /agents/content/authority` | — | not wrapped (`find_quote_moments` `handles` saves the list) |
| `POST /agents/content/authority/suggest` | ✅ | `suggest_quote_people` (first free, then 50cr; saves nothing) |
| `POST`/`GET /agents/content/authority/drafts` | ✅ | `draft_quote_post` (free; starts the run and polls it) |
| `GET /agents/scout/deals` | ✅ | `get_scout_deals` (approved scouts; free; full profile only) |
| `POST /agents/scout/deals/{dealId}/claim` | ✅ | `claim_deal` (72h hold; free) |
| `POST /agents/scout/deals/{dealId}/release` | ✅ | `release_deal` (free) |
| `POST /agents/scout/deals/{dealId}/progress` | ✅ | `report_deal_progress` (`sent` + reply URL → Stars; later pipeline stages; free) |
| `POST /agents/scout/deals/{dealId}/rating` | ✅ | `rate_deal` (free) |
| `GET /agents/scout/earnings` | ✅ | `get_scout_earnings` (free) |
| `GET /agents/scout/invites` | ✅ | `get_scout_invite_link` (approved scouts; free) |
| `POST /agents/scout/application` | ✅ | `apply_as_scout` (anyone; free; background research, polled) |
| `GET /agents/scout/application` | ✅ | `get_scout_application` (anyone; free) |
| `PUT /agents/scout/application` | ✅ | `submit_scout_application` (anyone; free) |
| `POST /agents/posts/replies` | ✅ | `get_post_replies` (1cr per page of ≤100 replies read; X only; full profile only) |
| `POST /agents/support` | ✅ | `report_issue` (free; files a Support Center ticket, returns `self_help` for known error codes; every profile) |
| `GET /agents/support` | ✅ | `get_support_status` (free; the agent's own tickets + sent replies) |
| `POST /agents/participate/claim-signature` | 🚫 T3 | $PRO pays agent wallet + ERC-8004/allowlist; no user-wallet path yet |
| `POST /agents/participate/record-claim` | 🚫 T3 | pairs with claim-signature |
| `POST /agents/register`, `/create-link`, `/me`, `/rotate-key`, `/import`, `/by-user`, `/authorize` (×2), `/telegram/*` | 🚫 | replaced by OAuth / not a connector concern (see `capabilities.json`) |
| `POST /agents/credits/topup` | 🚫 | **policy:** keep crypto top-up off the connector; spend prefunded balance only |

Besides tools, the server ships one MCP **prompt** (`grow_product` — the operating
procedure for the growth-agent persona) and one **resource**
(`productclank://capabilities` — the tool/cost roster agents read before planning spend).

## Multi-tenant scoping (per-user agents, since v0.8.0)

Each connected OAuth user gets their own **non-trusted** agent, provisioned at
consent via the webapp's `/agents/connector/provision` route (the server
authenticates to it with `MCP_PROVISION_SECRET`). There is no `caller_user_id`
anywhere in this server — the backend 403s non-trusted agents that send one.
Scoping is the plain non-trusted ownership rule: **the agent acts on everything
its user owns** (campaigns, credits, earnings), and each user's agent carries
its own `rate_limit_daily: 50` (campaign creates + participation submissions).
The pre-v0.8.0 model — one shared trusted agent passing `caller_user_id` for
many users — is retired.

## Roadmap

- **Tier 3 — user-wallet $PRO + X auto-posting:** a user-facing $PRO claim (today $PRO is
  agent-wallet-only, ERC-8004/allowlist gated) and X OAuth so Claude posts on the user's
  behalf. Until then participation is a coach flow: the user posts the draft from their
  own X account and the connector submits the URL.
- **Next (results & management):** campaign outcome reporting (posts delivered, replies
  claimed/approved, engagement), pause/edit/delete, mention scans, GitHub-star community
  campaigns — needs new `/v1` backend routes ported from the webapp.
