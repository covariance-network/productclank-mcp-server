/**
 * Campaigns — full lifecycle of Communiply discovery campaigns.
 *
 * Wraps /agents/campaigns/** — create (10 cr), list/get/posts (free),
 * research (free, cached 7 days), generate-posts (12 cr/post),
 * review-posts (2 cr/post), regenerate-replies (5 cr/reply), delegates (free),
 * analyze-url (3 cr, pre-create brief derivation).
 * Every call authenticates as the acting user's own per-user agent (see
 * client.ts) — the key itself scopes access; no caller_user_id is sent.
 */

import { request } from "./client.js";

export interface CampaignSummary {
  id: string;
  campaign_number: string | null;
  title: string | null;
  status: string | null;
  is_active: boolean | null;
  campaign_type: string | null;
  boost_action_type: string | null;
  product_id: string | null;
  created_at: string | null;
  url: string;
  admin_url: string;
}

export const CAMPAIGN_LANGUAGES = ["he", "es", "pt", "fr"] as const;
export type CampaignLanguage = (typeof CAMPAIGN_LANGUAGES)[number];

export interface CreateCampaignParams {
  /** X only: search + draft language. Omit = English. */
  language?: CampaignLanguage;
  callerUserId: string;
  productId: string;
  title: string;
  keywords: string[];
  searchContext: string;
  mentionAccounts?: string[];
  replyStyleTags?: string[];
  replyLength?: "very-short" | "short" | "medium" | "long" | "mixed";
  replyPostedBy?: "brand" | "community";
  replyGuidelines?: string;
  /** X only. "mention" (default) = awareness: replies put the product in the
   *  thread. "flag" = sales: replies tag the brand/founder at the post's author
   *  as a lead. The API 400s either field on a non-X campaign. */
  replyApproach?: ReplyApproach;
  /** X only, for "flag": up to 2 handles to tag, brand first then founder. */
  replyTagAccounts?: string[];
  minFollowerCount?: number;
  maxPostAgeDays?: number;
  /** private = drafts stay in the owner's workbench; public = community earn
   *  feed distribution (network replies bill the owner). */
  visibility?: "public" | "private";
  /** Visibility of each discovered post, independent of the campaign (held mode = public campaign + private posts). */
  postVisibility?: "public" | "private";
  /** Which network discovery works. NOT `sources` — see updateCampaign. */
  platform?: CampaignPlatform;
  /** Reddit only. Bare names or "r/x"; omit for all of Reddit. */
  targetSubreddits?: string[];
  /** YouTube only. Handles, ids or URLs; omit for keyword search alone. */
  targetYoutubeChannels?: string[];
  /** Amplify space to file the campaign under (`owner_space_id`). Omit = the user's oldest space. */
  ownerSpaceId?: string;
  /** AUDIENCE: run members-only in this space (`space_id`) — Stars, never the
   *  public network. Not the same as ownerSpaceId (filing only). */
  spaceId?: string;
  /** Start with the daily email of new posts + drafts on. Omit = off. */
  digestEnabled?: boolean;
}

/**
 * The four networks a campaign can work. Each has its own discovery pipeline
 * and reply shape. TikTok is absent on purpose: its proof is screenshot-only
 * and agents have no upload path, so offering it would let an agent set up
 * work it cannot complete.
 */
export type CampaignPlatform = "twitter" | "linkedin" | "reddit" | "youtube";

/** What community X replies are for: awareness (mention) or sales (flag). */
export type ReplyApproach = "mention" | "flag";

/** Non-blocking API note — a setting that was saved but won't take effect as-is. */
export interface ApiWarning {
  code: string;
  message: string;
  fields?: string[];
}

export interface AnalyzeUrlParams {
  callerUserId: string;
  /** The product's website. */
  url: string;
  /** Platform the brief is written for; the vocabulary adapts. */
  platform?: CampaignPlatform;
  /** Optional listing whose name/tagline sharpen the brief. */
  productId?: string;
  productName?: string;
  productTagline?: string;
}

/**
 * Derive a campaign brief (keywords + search_context) from a product URL.
 * 3 credits, charged only on success. Creates nothing.
 *
 * This is the fallback for a client that CANNOT browse the web. When the
 * assistant can read the page itself, it should — that derivation is free and
 * better informed by the conversation.
 */
export function analyzeUrlForCampaign(params: AnalyzeUrlParams): Promise<{
  success: boolean;
  platform: CampaignPlatform;
  product: { id: string; name: string; tagline: string | null } | null;
  search_context: string;
  keywords: string[];
  suggested_title: string | null;
  credits: { credits_used: number; credits_remaining: number };
}> {
  return request(params.callerUserId, "/agents/campaigns/analyze-url", {
    method: "POST",
    body: JSON.stringify({
      url: params.url,
      ...(params.platform ? { platform: params.platform } : {}),
      ...(params.productId ? { product_id: params.productId } : {}),
      ...(params.productName ? { product_name: params.productName } : {}),
      ...(params.productTagline ? { product_tagline: params.productTagline } : {}),
    }),
  });
}

export function createCampaign(params: CreateCampaignParams): Promise<{
  success: boolean;
  campaign: CampaignSummary & { keywords: string[]; digest_enabled?: boolean };
  credits: { credits_used: number; credits_remaining: number };
  platform_note?: string;
  targeting_notes?: string[];
  warnings?: ApiWarning[];
  next_step?: unknown;
}> {
  return request(params.callerUserId, "/agents/campaigns", {
    method: "POST",
    body: JSON.stringify({
      product_id: params.productId,
      title: params.title,
      keywords: params.keywords,
      search_context: params.searchContext,
      ...(params.mentionAccounts ? { mention_accounts: params.mentionAccounts } : {}),
      ...(params.replyStyleTags ? { reply_style_tags: params.replyStyleTags } : {}),
      ...(params.replyLength ? { reply_length: params.replyLength } : {}),
      ...(params.replyPostedBy ? { reply_posted_by: params.replyPostedBy } : {}),
      ...(params.replyGuidelines ? { reply_guidelines: params.replyGuidelines } : {}),
      ...(params.replyApproach ? { reply_approach: params.replyApproach } : {}),
      ...(params.replyTagAccounts ? { reply_tag_accounts: params.replyTagAccounts } : {}),
      ...(params.minFollowerCount != null ? { min_follower_count: params.minFollowerCount } : {}),
      ...(params.maxPostAgeDays != null ? { max_post_age_days: params.maxPostAgeDays } : {}),
      ...(params.language ? { language: params.language } : {}),
      ...(params.visibility ? { visibility: params.visibility } : {}),
      ...(params.postVisibility ? { post_visibility: params.postVisibility } : {}),
      ...(params.platform ? { platform: params.platform } : {}),
      ...(params.digestEnabled != null ? { digest_enabled: params.digestEnabled } : {}),
      ...(params.targetSubreddits ? { target_subreddits: params.targetSubreddits } : {}),
      ...(params.targetYoutubeChannels
        ? { target_youtube_channels: params.targetYoutubeChannels }
        : {}),
      ...(params.spaceId
        ? { space_id: params.spaceId }
        : params.ownerSpaceId
          ? { owner_space_id: params.ownerSpaceId }
          : {}),
    }),
  });
}

export function listCampaigns(params: {
  callerUserId: string;
  limit?: number;
  offset?: number;
  status?: string;
}): Promise<{ success: boolean; campaigns: CampaignSummary[]; total: number }> {
  const qs = new URLSearchParams();
  if (params.limit != null) qs.set("limit", String(params.limit));
  if (params.offset != null) qs.set("offset", String(params.offset));
  if (params.status) qs.set("status", params.status);
  return request(params.callerUserId, `/agents/campaigns?${qs.toString()}`, { method: "GET" });
}

/** GET /agents/campaigns/{id}: the fields the tools read; the rest passes through. */
export interface CampaignDetail extends Record<string, unknown> {
  title?: string | null;
  is_active?: boolean | null;
  /** Who can post its drafts: private | held | public | members. */
  drafts?: string;
  digest_enabled?: boolean;
  schedule?: { enabled: boolean };
}

export function getCampaign(params: {
  callerUserId: string;
  campaignId: string;
}): Promise<{ success: boolean; campaign: CampaignDetail; stats: Record<string, unknown> }> {
  const qs = new URLSearchParams();
  return request(params.callerUserId, `/agents/campaigns/${params.campaignId}?${qs.toString()}`, { method: "GET" });
}

export function getPosts(params: {
  callerUserId: string;
  campaignId: string;
  limit?: number;
  offset?: number;
  status?: string;
  includeReplies?: boolean;
}): Promise<{ success: boolean; posts: unknown[]; total: number }> {
  const qs = new URLSearchParams();
  if (params.limit != null) qs.set("limit", String(params.limit));
  if (params.offset != null) qs.set("offset", String(params.offset));
  if (params.status) qs.set("status", params.status);
  if (params.includeReplies === false) qs.set("include_replies", "false");
  return request(params.callerUserId, `/agents/campaigns/${params.campaignId}/posts?${qs.toString()}`, { method: "GET" });
}

export function generatePosts(params: {
  callerUserId: string;
  campaignId: string;
  /** Cap on posts found and billed this run; the API only ever lowers the run. */
  maxPosts?: number;
  /**
   * Start the run in the background: the API answers at once (202) with a
   * `run_id`, followed with getRunStatus. A sync run takes 1-4 minutes and MCP
   * clients time out on it (claude.ai at 230 s) while the run still bills.
   */
  async?: boolean;
}): Promise<Record<string, unknown>> {
  return request(params.callerUserId, `/agents/campaigns/${params.campaignId}/generate-posts`, {
    method: "POST",
    body: JSON.stringify({
      ...(params.maxPosts ? { max_posts: params.maxPosts } : {}),
      ...(params.async ? { async: true } : {}),
    }),
  });
}

/** A background discovery run, as GET /agents/campaigns/{id}/runs/{runId} returns it. */
export interface CampaignRunStatus extends Record<string, unknown> {
  run_id: string;
  status: "running" | "succeeded" | "failed";
  stage: string;
  message: string;
  progress?: Record<string, unknown>;
  elapsed_seconds?: number;
  poll_after_seconds?: number;
  result?: Record<string, unknown>;
  error?: string;
}

export function getRunStatus(params: {
  callerUserId: string;
  campaignId: string;
  /** The run id from generatePosts (async), or "latest". */
  runId: string;
}): Promise<CampaignRunStatus> {
  return request(
    params.callerUserId,
    `/agents/campaigns/${params.campaignId}/runs/${encodeURIComponent(params.runId)}`,
    { method: "GET" }
  );
}

/**
 * Research response also reports which findings the campaign is actually
 * searching — `active_sources` plus the `dormant_until_enabled` list — so the
 * tool can offer to switch the unused ones on rather than silently reporting
 * findings that discovery ignores.
 */
export interface ResearchResponse extends Record<string, unknown> {
  analysis?: Record<string, unknown>;
  active_sources?: string[];
  applied_automatically?: string[];
  dormant_until_enabled?: { source: string; finding: string }[];
}

export function runResearch(params: {
  callerUserId: string;
  campaignId: string;
  force?: boolean;
}): Promise<ResearchResponse> {
  return request(params.callerUserId, `/agents/campaigns/${params.campaignId}/research`, {
    method: "POST",
    body: JSON.stringify({
      ...(params.force ? { force: true } : {}),
    }),
  });
}

export function getResearch(params: {
  callerUserId: string;
  campaignId: string;
}): Promise<ResearchResponse> {
  const qs = new URLSearchParams();
  return request(params.callerUserId, `/agents/campaigns/${params.campaignId}/research?${qs.toString()}`, { method: "GET" });
}

export function reviewPosts(params: {
  callerUserId: string;
  campaignId: string;
  reviewRules?: string;
  threshold?: number;
  dryRun?: boolean;
  saveRules?: boolean;
}): Promise<Record<string, unknown>> {
  return request(params.callerUserId, `/agents/campaigns/${params.campaignId}/review-posts`, {
    method: "POST",
    body: JSON.stringify({
      ...(params.reviewRules ? { review_rules: params.reviewRules } : {}),
      ...(params.threshold != null ? { threshold: params.threshold } : {}),
      dry_run: params.dryRun ?? false,
      ...(params.saveRules != null ? { save_rules: params.saveRules } : {}),
    }),
  });
}

export function regenerateReplies(params: {
  callerUserId: string;
  campaignId: string;
  postIds: string[];
  editRequest: string;
  applyToSystemPrompt?: boolean;
  newReplyGuidelines?: string;
}): Promise<Record<string, unknown>> {
  return request(params.callerUserId, `/agents/campaigns/${params.campaignId}/regenerate-replies`, {
    method: "POST",
    body: JSON.stringify({
      post_ids: params.postIds,
      edit_request: params.editRequest,
      ...(params.applyToSystemPrompt ? { apply_to_system_prompt: true } : {}),
      ...(params.newReplyGuidelines ? { new_reply_guidelines: params.newReplyGuidelines } : {}),
    }),
  });
}

export interface SkipPostsResult {
  deleted: number;
  deleted_ids: string[];
  blocked: Array<{ post_id: string; reason: "claimed" | "reserved" }>;
  not_found: string[];
  [key: string]: unknown;
}

/** Free. Deletes posts the user skipped + their unclaimed drafts; claimed/reserved posts come back in `blocked`. */
export function skipPosts(params: {
  callerUserId: string;
  campaignId: string;
  postIds: string[];
}): Promise<SkipPostsResult> {
  return request(params.callerUserId, `/agents/campaigns/${params.campaignId}/skip-posts`, {
    method: "POST",
    body: JSON.stringify({ post_ids: params.postIds }),
  });
}

export function addDelegate(params: {
  callerUserId: string;
  campaignId: string;
  userId: string;
}): Promise<{ success: boolean; message?: string }> {
  return request(params.callerUserId, `/agents/campaigns/${params.campaignId}/delegates`, {
    method: "POST",
    body: JSON.stringify({
      user_id: params.userId,
    }),
  });
}

export interface UpdateCampaignParams {
  /** X only: search + draft language. Omit or null = English. */
  language?: CampaignLanguage | null;
  callerUserId: string;
  campaignId: string;
  addKeywords?: string[];
  removeKeywords?: string[];
  /** enabled_verticals: keywords | phrases | influencers | lists | competitors */
  sources?: string[];
  monitorAccounts?: string[];
  relevanceThreshold?: number;
  isActive?: boolean;
  /** Daily digest email of new posts + drafts to the owner and delegates. */
  digestEnabled?: boolean;
  visibility?: "public" | "private";
  postVisibility?: "public" | "private";
  /** Required (true) when flipping private → public — the backend 400s
   *  `confirmation_required` without it, because public authorizes per-posted-
   *  reply billing. */
  confirm?: boolean;
  /** Only accepted while the campaign has discovered nothing — 409 after that. */
  platform?: CampaignPlatform;
  /** Replace-semantics; [] clears back to "search the whole platform". */
  targetSubreddits?: string[];
  targetYoutubeChannels?: string[];
  /** X only — see CreateCampaignParams.replyApproach. */
  replyApproach?: ReplyApproach;
  /** X only, for "flag". null or [] clears (falls back to mention_accounts, then the product's X handle). */
  replyTagAccounts?: string[] | null;
  maxPostAgeDays?: number | null;
  searchContext?: string;
  replyLength?: "very-short" | "short" | "medium" | "long" | "mixed";
}

/**
 * PATCH the campaign's live configuration. Free. Only the fields present are
 * touched, and keywords MERGE rather than replace — an agent adding a keyword
 * must never silently drop the ones already working.
 */
export function updateCampaign(params: UpdateCampaignParams): Promise<{
  success: boolean;
  campaign: Record<string, unknown> & { admin_url: string };
  changed: Record<string, unknown>;
  posts_visibility_updated?: number;
  platform_note?: string;
  targeting_notes?: string[];
  warnings?: ApiWarning[];
  next_step?: string;
}> {
  return request(params.callerUserId, `/agents/campaigns/${params.campaignId}`, {
    method: "PATCH",
    body: JSON.stringify({
      ...(params.addKeywords ? { add_keywords: params.addKeywords } : {}),
      ...(params.removeKeywords ? { remove_keywords: params.removeKeywords } : {}),
      ...(params.sources ? { sources: params.sources } : {}),
      ...(params.monitorAccounts ? { monitor_accounts: params.monitorAccounts } : {}),
      ...(params.relevanceThreshold != null
        ? { relevance_threshold: params.relevanceThreshold }
        : {}),
      ...(params.isActive != null ? { is_active: params.isActive } : {}),
      ...(params.digestEnabled != null ? { digest_enabled: params.digestEnabled } : {}),
      ...(params.visibility ? { visibility: params.visibility } : {}),
      ...(params.postVisibility ? { post_visibility: params.postVisibility } : {}),
      ...(params.confirm !== undefined ? { confirm: params.confirm } : {}),
      ...(params.platform ? { platform: params.platform } : {}),
      ...(params.targetSubreddits !== undefined
        ? { target_subreddits: params.targetSubreddits }
        : {}),
      ...(params.targetYoutubeChannels !== undefined
        ? { target_youtube_channels: params.targetYoutubeChannels }
        : {}),
      ...(params.replyApproach ? { reply_approach: params.replyApproach } : {}),
      ...(params.maxPostAgeDays !== undefined ? { max_post_age_days: params.maxPostAgeDays } : {}),
      ...(params.language !== undefined ? { language: params.language } : {}),
      ...(params.searchContext !== undefined ? { search_context: params.searchContext } : {}),
      ...(params.replyLength !== undefined ? { reply_length: params.replyLength } : {}),
      ...(params.replyTagAccounts !== undefined
        ? { reply_tag_accounts: params.replyTagAccounts }
        : {}),
    }),
  });
}

export interface CampaignActivity {
  success: boolean;
  campaign: Record<string, unknown>;
  since: string;
  /** Pass this back as `since` on the next check. */
  checked_at: string;
  summary: {
    new_posts: number;
    replies_claimed: number;
    replies_posted: number;
    engagement_drawn: { likes: number; replies: number };
    quiet: boolean;
  };
  new_posts: unknown[];
  claimed_replies: unknown[];
}

/** Free, no scraping — what changed since `since` (default 24h). */
export function getCampaignActivity(params: {
  callerUserId: string;
  campaignId: string;
  since?: string;
  limit?: number;
}): Promise<CampaignActivity> {
  const qs = new URLSearchParams();
  if (params.since) qs.set("since", params.since);
  if (params.limit != null) qs.set("limit", String(params.limit));
  return request(params.callerUserId, `/agents/campaigns/${params.campaignId}/activity?${qs.toString()}`, {
    method: "GET",
  });
}

export interface CampaignResults {
  success: boolean;
  campaign: Record<string, unknown>;
  funnel: Record<string, number>;
  /** Slots split by what members were asked to do (reply, like, repost, …). */
  by_action?: Record<
    string,
    { slots: number; done: number; open: number; with_link: number | null; completion_rate: number | null }
  >;
  by_action_note?: string;
  rates: Record<string, number | null>;
  survival: Record<string, unknown>;
  engagement: Record<string, unknown>;
  spend: {
    credits_spent: number;
    by_operation: Record<string, number>;
    usable_replies: number;
    credits_per_usable_reply: number | null;
    actions_done?: number;
    credits_per_action_done?: number | null;
    credits_per_post_discovered: number | null;
    note: string;
  };
}

/** Free — spend vs outcomes, computed from stored columns (never Apify). */
export function getCampaignResults(params: {
  callerUserId: string;
  campaignId: string;
}): Promise<CampaignResults> {
  const qs = new URLSearchParams();
  return request(params.callerUserId, `/agents/campaigns/${params.campaignId}/results?${qs.toString()}`, {
    method: "GET",
  });
}

/**
 * Standing discovery — the only thing the connector can switch on that keeps
 * spending after the conversation ends.
 *
 * Two backend behaviours the caller must respect rather than route around:
 *  - `enabled:true` without `confirm:true` returns 400 `confirmation_required`
 *    carrying the projection. That is not an error to retry past; it is the
 *    user's decision point.
 *  - The per-app daily spend cap is enforced HERE as a ceiling (429
 *    `daily_spend_cap_exceeded`), because scheduled runs bill the campaign
 *    owner directly and never pass through the per-request cap.
 */
export interface ScheduleProjection {
  runs_per_day: number;
  posts_per_run: number;
  max_posts_per_day: number;
  credits_per_post: number;
  projected_daily_credits: number;
  projected_monthly_credits: number;
  days_of_runway: number | null;
  is_upper_bound: true;
  notes: string[];
}

export interface ScheduleState {
  enabled: boolean;
  frequency_per_day: number | null;
  posts_per_run: number | null;
  next_run: string | null;
  last_run: string | null;
}

export interface CampaignScheduleResponse {
  success: boolean;
  campaign?: Record<string, unknown>;
  schedule: ScheduleState;
  projection?: ScheduleProjection;
  credit_balance?: number | null;
  daily_spend_limit_credits?: number | null;
  limits?: Record<string, unknown>;
  /** Reasons an enabled schedule would not actually fire. Relay these. */
  blockers?: string[];
  changed?: Record<string, unknown>;
  message?: string;
}

/** Free — current schedule, projected cost, balance, cap, limits, blockers. */
export function getCampaignSchedule(params: {
  callerUserId: string;
  campaignId: string;
}): Promise<CampaignScheduleResponse> {
  const qs = new URLSearchParams();
  return request(params.callerUserId, `/agents/campaigns/${params.campaignId}/schedule?${qs.toString()}`, {
    method: "GET",
  });
}

export function setCampaignSchedule(params: {
  callerUserId: string;
  campaignId: string;
  enabled: boolean;
  frequencyPerDay?: number;
  postsPerRun?: number;
  /** Must be true to ENABLE. Never send it unless the user actually said yes. */
  confirm?: boolean;
}): Promise<CampaignScheduleResponse> {
  return request(params.callerUserId, `/agents/campaigns/${params.campaignId}/schedule`, {
    method: "PUT",
    body: JSON.stringify({
      enabled: params.enabled,
      ...(params.frequencyPerDay != null
        ? { frequency_per_day: params.frequencyPerDay }
        : {}),
      ...(params.postsPerRun != null ? { posts_per_run: params.postsPerRun } : {}),
      ...(params.confirm ? { confirm: true } : {}),
    }),
  });
}


/* ── Reseller approval flow ─────────────────────────────────────────────── */

export interface EditReplyResult {
  success: boolean;
  reply: { id: string; post_id: string; reply_text: string; previous_text: string };
}

/** PATCH /agents/campaigns/{id}/replies/{replyId} — edit one draft's text. Free. */
export function editReply(params: {
  callerUserId: string;
  campaignId: string;
  replyId: string;
  replyText: string;
}): Promise<EditReplyResult> {
  return request(
    params.callerUserId,
    `/agents/campaigns/${encodeURIComponent(params.campaignId)}/replies/${encodeURIComponent(params.replyId)}`,
    { method: "PATCH", body: JSON.stringify({ reply_text: params.replyText }) }
  );
}

export interface PublishPostsResult {
  success: boolean;
  published: number;
  published_ids: string[];
  skipped_ids: string[];
  held_remaining: number;
  campaign: { id: string; is_public: boolean; is_active: boolean | null; status: string | null };
  note: string;
}

/** POST /agents/campaigns/{id}/publish — release held posts to the community. Free. */
export function publishPosts(params: {
  callerUserId: string;
  campaignId: string;
  postIds?: string[];
  all?: boolean;
  confirm?: boolean;
}): Promise<PublishPostsResult> {
  return request(params.callerUserId, `/agents/campaigns/${encodeURIComponent(params.campaignId)}/publish`, {
    method: "POST",
    body: JSON.stringify({
      ...(params.all ? { all: true } : { post_ids: params.postIds ?? [] }),
      ...(params.confirm ? { confirm: true } : {}),
    }),
  });
}
