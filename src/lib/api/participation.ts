/**
 * Participation — the connected user EARNS by doing campaign work.
 *
 * Wraps /agents/participate/** — feed (free), submit (earns points/credits),
 * earnings (free). Submissions are attributed to the acting user via their
 * own per-user agent key: the backend
 * author-matches the posted reply against THAT user's linked X handle
 * (UserSocial.twitter) and awards points/credits to them.
 */

import { request } from "./client.js";

export interface FeedReply {
  id: string;
  replyText: string;
  actionType: string;
  /** Only on the user's own live hold (ISO). */
  heldUntil?: string;
  /** ProductClank page that opens the claim dialog for this draft. */
  appUrl?: string;
  /** What this draft pays the user (null = not known right now). Absent on an older backend. */
  reward?: FeedReward | null;
}

export interface FeedReward {
  /** Stars inside the space (0 on the ProductClank network). */
  stars: number;
  /** Public leaderboard points (0 inside a space). */
  points: number;
  /** $PRO per accepted claim; 0 = none. */
  pro: number;
  /** Why the user earns nothing here; null when the reward applies. */
  withheld: "owner_self_claim" | "unfunded_campaign" | "peer_funded" | null;
  /** One short line to show the user, e.g. "2 Stars". */
  label: string;
}

export interface FeedPost {
  id: string;
  campaignId: string;
  campaign: {
    id: string;
    campaignNumber: string | null;
    title: string | null;
    productId: string | null;
    /** Set only for a campaign inside a private space the user is a member of. */
    space?: { id: string; name: string } | null;
    /** When the campaign stops taking claims (ISO); null = no end date. */
    endsAt?: string | null;
  } | null;
  /** ProductClank page to take this opportunity — share this, never tweetUrl. */
  appUrl?: string;
  platform: string | null;
  tweetId: string | null;
  tweetUrl: string | null;
  tweetText: string | null;
  tweetCreatedAt: string | null;
  author: {
    username: string | null;
    displayName: string | null;
    followerCount: number;
    verified: boolean;
  };
  unclaimedReplies: FeedReply[];
}

/** `matching` = what the page returned after filtering; `total` counts posts
 *  with any unclaimed reply and is an upper bound. */
export function getParticipationFeed(params: {
  callerUserId: string;
  limit?: number;
  offset?: number;
  campaignId?: string;
  /** Only this private space's drafts (the user must be a member); no public posts. */
  spaceId?: string;
  actionType?: "reply" | "quote" | "like" | "repost";
}): Promise<{ success: boolean; posts: FeedPost[]; total: number; matching?: number }> {
  const qs = new URLSearchParams();
  if (params.limit != null) qs.set("limit", String(params.limit));
  if (params.offset != null) qs.set("offset", String(params.offset));
  if (params.campaignId) qs.set("campaignId", params.campaignId);
  if (params.spaceId) qs.set("spaceId", params.spaceId);
  if (params.actionType) qs.set("actionType", params.actionType);
  const suffix = qs.size > 0 ? `?${qs.toString()}` : "";
  return request(params.callerUserId, `/agents/participate/feed${suffix}`, {
    method: "GET",
  });
}

/** 10-minute hold on one draft for the acting user (one live hold per user). */
export function holdOpportunity(params: { callerUserId: string; replyId: string }): Promise<{
  success: boolean;
  replyId: string;
  replyText: string;
  actionType: string;
  heldUntil: string;
  holdSeconds: number;
}> {
  return request(params.callerUserId, "/agents/participate/hold", {
    method: "POST",
    body: JSON.stringify({ replyId: params.replyId }),
  });
}

/** Release the acting user's own hold; `released: false` = there was none. */
export function releaseOpportunity(params: { callerUserId: string; replyId: string }): Promise<{
  success: boolean;
  replyId: string;
  released: boolean;
}> {
  return request(params.callerUserId, `/agents/participate/hold?replyId=${encodeURIComponent(params.replyId)}`, {
    method: "DELETE",
  });
}

/** Join a space (a distribution squad) with an invite code. Idempotent. Free. */
export function joinSpace(params: { callerUserId: string; inviteCode: string }): Promise<{
  success: boolean;
  space_id: string;
  space_name: string;
  role: string;
  already_member: boolean;
  space_url: string;
  /** The squad games this community plays now. */
  games?: { game: string; name: string; url: string }[];
}> {
  return request(params.callerUserId, "/agents/spaces/join", {
    method: "POST",
    body: JSON.stringify({ invite_code: params.inviteCode }),
  });
}

export function submitParticipation(params: {
  callerUserId: string;
  replyId: string;
  replyUrl: string;
  /** Fill a MISSING handle on the user's profile (a stored one always wins). */
  xHandle?: string;
  linkedinHandle?: string;
  redditHandle?: string;
  youtubeHandle?: string;
}): Promise<{
  success: boolean;
  message?: string;
  replyId?: string;
  pointsAwarded?: number;
  creditsAwarded?: number;
}> {
  return request(params.callerUserId, "/agents/participate/submit", {
    method: "POST",
    body: JSON.stringify({
      replyId: params.replyId,
      replyUrl: params.replyUrl,
      x_handle: params.xHandle,
      linkedin_handle: params.linkedinHandle,
      reddit_handle: params.redditHandle,
      youtube_handle: params.youtubeHandle,
    }),
  });
}

export interface EarningsResult {
  success: boolean;
  userId: string;
  points: number;
  credits: number;
  replies: {
    submitted: number;
    approved: number;
    rejected: number;
    strikes: number;
  };
  proClaim?: Record<string, unknown>;
}

export function getEarnings(params: {
  callerUserId: string;
}): Promise<EarningsResult> {
  const qs = new URLSearchParams();
  return request(params.callerUserId, `/agents/participate/earnings?${qs.toString()}`, { method: "GET" });
}

export function getCreditHistory(params: {
  callerUserId: string;
  limit?: number;
  offset?: number;
}): Promise<{ success: boolean; transactions: unknown[]; total: number }> {
  const qs = new URLSearchParams();
  if (params.limit != null) qs.set("limit", String(params.limit));
  if (params.offset != null) qs.set("offset", String(params.offset));
  return request(params.callerUserId, `/agents/credits/history?${qs.toString()}`, { method: "GET" });
}

// ── Content / take-action campaign participation ────────────────────────────
// Wraps /agents/participate/campaigns/** — discover briefs, submit proof,
// track review status. Submissions land PENDING; rewards ship when the
// campaign owner reviews/concludes.

export interface OpenCampaign {
  id: string;
  title: string | null;
  kind: "content" | "take_action";
  is_community: boolean;
  space_id: string | null;
  reward_type: string | null;
  reward_amount: number | null;
  end_date: string | null;
  participants_count: number;
  max_participants: number | null;
  action_message: string | null;
  description: string | null;
  url: string;
  /** "human_only" = a watch quiz: the person does it on the page; never submit it. */
  participation?: "agent" | "human_only";
  watch_quiz?: {
    human_only: true;
    quiz_url: string;
    video_url: string;
    duration_sec: number;
    one_try: boolean;
    points_per_correct_answer: number | null;
    pro_per_correct_answer: number | null;
    pro_first_correct_answers_only: number | null;
    how_to_participate: string;
  };
}

export function listOpenCampaigns(params: {
  callerUserId: string;
  limit?: number;
  kind?: "content" | "take_action";
}): Promise<{ success: boolean; campaigns: OpenCampaign[]; total: number }> {
  const qs = new URLSearchParams();
  if (params.limit != null) qs.set("limit", String(params.limit));
  if (params.kind) qs.set("kind", params.kind);
  return request(params.callerUserId, `/agents/participate/campaigns?${qs.toString()}`, { method: "GET" });
}

export function getCampaignBrief(params: {
  callerUserId: string;
  campaignId: string;
}): Promise<{
  success: boolean;
  campaign: Record<string, unknown>;
  my_participation: { submissions_used: number; submissions_allowed: number };
}> {
  const qs = new URLSearchParams();
  return request(params.callerUserId, `/agents/participate/campaigns/${params.campaignId}?${qs.toString()}`, {
    method: "GET",
  });
}

export function submitCampaignWork(params: {
  callerUserId: string;
  campaignId: string;
  castUrl?: string;
  /** A hosted image or video the user produced for the task. Links only —
   *  the API stores URLs, it never accepts uploads. */
  mediaUrl?: string;
  description?: string;
  /** Action campaigns: the task this proof is for (required there). */
  taskId?: string;
  /** Action campaigns: a screenshot from upload_proof_screenshot. */
  screenshotUrl?: string;
}): Promise<{
  success: boolean;
  data: { submission: Record<string, unknown>; message: string };
}> {
  return request(params.callerUserId, `/agents/participate/campaigns/${params.campaignId}/submissions`, {
    method: "POST",
    body: JSON.stringify({
      ...(params.castUrl ? { cast_url: params.castUrl } : {}),
      ...(params.mediaUrl ? { media_url: params.mediaUrl } : {}),
      ...(params.description ? { description: params.description } : {}),
      ...(params.taskId ? { task_id: params.taskId } : {}),
      ...(params.screenshotUrl ? { screenshot_url: params.screenshotUrl } : {}),
    }),
  });
}

export function getMyCampaignSubmissions(params: {
  callerUserId: string;
  campaignId: string;
}): Promise<{ success: boolean; submissions: unknown[]; total: number }> {
  const qs = new URLSearchParams();
  return request(params.callerUserId, 
    `/agents/participate/campaigns/${params.campaignId}/my-submissions?${qs.toString()}`,
    { method: "GET" }
  );
}
