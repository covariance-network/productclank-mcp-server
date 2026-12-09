/**
 * Action campaigns — a list of concrete tasks, each ONE action in ONE place
 * ("post our launch in the FraCMO Slack #intros", "list us on this directory").
 * Members claim a task, do it from their OWN account, send proof; the owner
 * approves; the reward is paid (points, or USDC from a pool the user deposits).
 *
 * Owner tools: create_action_campaign (dry run → confirmed), publish_action_tasks,
 * update_action_tasks, get_action_campaign_results, review_submissions.
 * Participant tools: claim_task, release_task, upload_proof_screenshot (proof
 * itself goes through submit_campaign_work with task_id).
 * Scout bounties (cash tasks with scout_fee_pct): find_scout_bounties,
 * get_task_scout_link, get_my_scouting (anyone can scout); set_scout_terms,
 * choose_refund (owner).
 * Planning guidelines: the resource productclank://guides/action-campaign.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import * as api from "../lib/api/index.js";
import { scaleHint } from "./scaleHint.js";
import { getUserId, textResult, errorResult, toolError, NOT_AUTHED, type ToolExtra } from "./_shared.js";

export const ACTION_GUIDE_URI = "productclank://guides/action-campaign";

const ACTION_GUIDE = `# Planning an action campaign

An action campaign is a list of tasks. Each task is ONE action in ONE place, done by a member from their own account. You plan the list WITH the user; ProductClank checks it, runs it, and pays for approved work. ProductClank never posts for anyone.

## 1. Pick destinations
- Places where the product's buyers already gather: Slack / Discord communities, subreddits, newsletters that take submissions, directories, review sites, repos.
- READ EACH PLACE'S RULES on self-promotion. If the rules forbid it, do NOT create the task. If it allows it only in one channel or on one day ("self-promo Friday"), say so in \`instructions\` and set \`claim_ttl_hours\` up to 168 so the member can wait for that day.
- One live task per destination. A destination where any ProductClank campaign posted in the last 14 days is blocked (the dry run flags it).
- Do NOT create a task when: there is no way to join, placement is paid only, the rules forbid it, or nobody in the network is likely to be a member.

## 2. Write a draft per destination
- Native to that place: its tone, its length, its format. Value first (what the reader gets), the product second.
- A link only where the place allows links: write {{TRACKED_LINK}} there and the member gets the draft with their own tracked link in its place.
- The draft is a starting point. The member is told to rewrite it in their own words; never ask them to paste it as is.

## 3. Exclusive or open
- **exclusive** (default): one member does it. Right for any community, group chat or forum — one post per place.
- **open** (max_completions): many members may do it. ONLY for actions that are naturally many-per-person: reviews, stars, sign-ups. Open in a community = the same post many times = spam and bans.

## 4. Rewards
- An amount per task, never a percentage: points, or dollars (\`reward_kind: "usdc"\`). Harder or gated places pay more ($10–$50 is a normal range).
- Cash tasks need a deposit: Σ reward × completions + a 10% fee, paid by the USER at fund_url (card or USDC). Points-only campaigns need no deposit.
- Publishing costs credits per task (see check_balance). Start with a test of ~5 tasks, read the results, then add more.

## 5. Eligibility and proof
- Membership by default: the claimer confirms they are already a member and gives a profile link. Add \`extra_requirements\` for high-value places.
- \`proof_type\`: \`link\` where the post has a URL, \`screenshot\` for closed groups, \`either\` when unsure.

## 6. After launch
- get_action_campaign_results: task states, holders, proofs, clicks, sign-ups. Claims trickle in over days; check back, don't poll.
- Show each proof to the user before review_submissions — approving pays.

## 7. Let scouts help (cash tasks only)
- Some places need access the user's network may not have: an invite-only directory, a subreddit with a karma minimum, a closed group. Give those cash tasks a scout share (25% is the default to suggest): ANYONE can then pass the task to someone who has that access and earn that share when it is done.
- How: create the campaign with create_action_campaign, then call set_scout_terms (campaign_id, scout_fee_pct, optional task_ids and payout_hold_days). It works before or after publish, while nobody holds the task.
- The share is INSIDE the reward, not on top: a $200 task with 25% pays $150 to the doer and $50 to the scout. A doer who found it alone gets the full $200. The user's cost never changes.
- \`payout_hold_days\` (7 by default with a scout fee): an approved payout waits that long and is paid only if the result is still up (posts that mods remove are voided and the task reopens).
- Each proof gets an AI pre-review (a few credits, see check_balance). It is a suggestion: the user still approves.
- After the campaign ends, unspent money comes back: choose_refund (credits, or cash at $100+). Ask the user.
`;

const taskSchema = z.object({
  destination_name: z.string().min(1).max(200).describe('Where, e.g. "FraCMO Slack"'),
  destination_url: z.string().url().optional().describe("Invite, channel or listing URL — identifies the place for the one-task-per-place rule"),
  destination_kind: z.enum(["community", "newsletter", "directory", "review_site", "social", "repo", "other"]).optional().describe("What kind of place the task happens in"),
  title: z.string().min(1).max(200).describe('The action, e.g. "Post in #intros"'),
  instructions: z.string().max(4000).optional().describe("Where exactly, when, the place's rules"),
  draft_text: z.string().max(4000).optional().describe("A starting draft written for that place. Members rewrite it."),
  requires_membership: z.boolean().optional().describe("Default true"),
  extra_requirements: z.string().max(1000).optional().describe("Extra conditions the claimer must meet, beyond already being a member of the place"),
  proof_type: z.enum(["link", "screenshot", "either"]).optional().describe("How the work is proved: link where the post has a URL, screenshot for closed groups, either when unsure"),
  reward_kind: z.enum(["points", "usdc"]).optional().describe("Default points"),
  reward_amount: z.number().positive().describe("Points, or dollars for usdc — an amount, never a percent"),
  mode: z.enum(["exclusive", "open"]).optional().describe("Default exclusive. open ONLY for reviews / stars / sign-ups"),
  max_completions: z.number().int().min(1).max(500).optional().describe("open tasks only"),
  claim_ttl_hours: z.number().int().min(1).max(168).optional().describe("Hours a claimer may hold this task before it reopens (overrides the campaign default)"),
  scout_fee_pct: z
    .number()
    .int()
    .min(1)
    .max(50)
    .optional()
    .describe("usdc tasks only: let scouts help. A scout who sends the doer earns this % of the reward — INSIDE it, not on top (suggest 25). Adds an AI pre-review per proof (a few credits)"),
  payout_hold_days: z
    .number()
    .int()
    .min(0)
    .max(30)
    .optional()
    .describe("usdc tasks only: days an approved payout waits and is paid only if the result is still live (default 7 with scout_fee_pct)"),
});

export function registerActionTaskTools(server: McpServer): void {
  // ─── guidelines resource ──────────────────────────────────────────────────
  server.registerResource(
    "action-campaign-guide",
    ACTION_GUIDE_URI,
    {
      title: "How to plan an action campaign",
      description: "Read BEFORE create_action_campaign: picking destinations, drafts, exclusive vs open, rewards, when a task should not exist.",
      mimeType: "text/markdown",
    },
    async (uri) => ({ contents: [{ uri: uri.href, mimeType: "text/markdown", text: ACTION_GUIDE }] })
  );

  // ─── create_action_campaign ───────────────────────────────────────────────
  server.registerTool(
    "create_action_campaign",
    {
      title: "Create an action campaign (tasks: one action in one place)",
      description:
        `A list of concrete tasks, each ONE action in ONE place done by a community member from their own account: "post our launch in the FraCMO Slack #intros", "list us on this directory", "submit us to this newsletter". Use it when the user's buyers gather in specific communities, newsletters or directories, and a member posting there beats an ad. NOT for several people replying to, quoting or reposting ONE social post — that is boost_post (it takes space_id too); here every task needs its own place. Read ${ACTION_GUIDE_URI} first and plan the list WITH the user. TWO STEPS: (1) call without confirmed — a FREE dry run: every task is checked (duplicate places, places in the 14-day cooldown, open tasks in communities), and you get the publish price (credits per task) and the cash deposit for usdc tasks. Show the user the list, the warnings and the price. (2) On a yes, call again with confirmed:true: the campaign is created HELD (tasks are drafts, nothing is live, nothing charged). Then: usdc tasks → give the user fund_url to deposit; then publish_action_tasks (charges credits per task). For places the user's network can't reach (invite-only directories, karma-gated subreddits), give those cash tasks a scout share so anyone can pass them on: after this call, use set_scout_terms (see the guide, section 7).`,
      inputSchema: {
        title: z.string().min(1).max(120).describe("Campaign title shown to members"),
        brief: z.string().max(4000).optional().describe("What the campaign is for, shown to participants"),
        product_id: z.string().optional().describe("From search_products / create_product"),
        space_id: z.string().optional().describe("Run inside one of the user's spaces (id from list_spaces; members only, Stars). Omit for the public network."),
        target_url: z.string().url().optional().describe("Where each task's tracked link sends people (the product / a landing page). Default: the product's website."),
        tasks: z.array(taskSchema).min(1).max(50).describe("The tasks: one action in one place each"),
        claim_ttl_hours: z.number().int().min(1).max(168).optional().describe("Default hold for exclusive tasks (24)"),
        duration_days: z.number().int().min(1).max(90).optional().describe("Default 30"),
        confirmed: z.boolean().optional().describe("Leave unset for the free dry run. true ONLY after the user agreed to the list and the price."),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        const r = await api.createActionCampaign({
          callerUserId: userId,
          title: args.title,
          brief: args.brief,
          productId: args.product_id,
          spaceId: args.space_id,
          targetUrl: args.target_url,
          tasks: args.tasks,
          claimTtlHours: args.claim_ttl_hours,
          durationDays: args.duration_days,
          confirmed: args.confirmed === true,
        });
        return textResult({
          ...r,
          guide: ACTION_GUIDE_URI,
          user_note:
            args.confirmed === true
              ? "Created and held: nothing is live and nothing is charged yet."
              : "Dry run: nothing created, nothing charged.",
        });
      } catch (error) {
        return toolError(error, "Could not create the action campaign");
      }
    }
  );

  // ─── publish_action_tasks ─────────────────────────────────────────────────
  server.registerTool(
    "publish_action_tasks",
    {
      title: "Publish action-campaign tasks (make them live)",
      description:
        "Draft tasks → open: members can now see, claim and do them. Charges credits PER TASK opened (see the dry run's pricing; confirm with the user first). A cash campaign must be funded first (the error returns fund_url). Tasks whose place is in the 14-day cooldown stay draft, are listed in `blocked`, and cost nothing. Omit task_ids to publish every draft.",
      inputSchema: {
        campaign_id: z.string().describe("Action campaign id (from create_action_campaign, or the listing the task came from)"),
        task_ids: z.array(z.string()).optional().describe("Publish only these"),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ campaign_id, task_ids }, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        return textResult(await api.publishActionTasks({ callerUserId: userId, campaignId: campaign_id, taskIds: task_ids }));
      } catch (error) {
        return toolError(error, "Could not publish the tasks");
      }
    }
  );

  // ─── update_action_tasks ──────────────────────────────────────────────────
  server.registerTool(
    "update_action_tasks",
    {
      title: "Add, edit or close action-campaign tasks",
      description:
        "Free (tasks are charged when published). add: new tasks (they start as drafts — publish them). edit: [{task_id, …fields}] — the place, reward, cap and mode are locked while someone holds the task or after an approval. close: task ids; a held task can't be closed until the hold ends. A funded cash pool never changes, so cash tasks can be added or re-priced only before funding; the new deposit is returned.",
      inputSchema: {
        campaign_id: z.string().describe("Action campaign id (from create_action_campaign, or the listing the task came from)"),
        add: z.array(taskSchema).optional().describe("New tasks to add (created as drafts)"),
        edit: z.array(taskSchema.partial().extend({ task_id: z.string().describe("Task id from the campaign's task list") })).optional().describe("Changes to existing tasks: task_id plus only the fields to change"),
        close: z.array(z.string()).optional().describe("Task ids to close so nobody new can claim them"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async ({ campaign_id, add, edit, close }, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        return textResult(await api.updateActionTasks({ callerUserId: userId, campaignId: campaign_id, add, edit, close }));
      } catch (error) {
        return toolError(error, "Could not change the tasks");
      }
    }
  );

  // ─── set_scout_terms ──────────────────────────────────────────────────────
  // A separate tool on purpose: clients that cached create_action_campaign /
  // update_action_tasks before scout_fee_pct existed never see the new task
  // fields, but they DO pick up new tool names. See ./README.md.
  server.registerTool(
    "set_scout_terms",
    {
      title: "Let scouts help on action-campaign cash tasks",
      description:
        "Owner, free. Sets a scout share on existing usdc tasks of the user's action campaign, so ANYONE can pass a task to someone who has the access (invite-only directory, karma-gated subreddit, closed group) and earn that share when it is done. Use it after create_action_campaign (confirmed), before or after publish_action_tasks, while nobody holds the task. The share is INSIDE the reward, not on top: a $40 task at 25% pays $30 to the doer and $10 to the scout; a doer who found the task alone gets 100%. The user's cost never changes. Suggest 25. payout_hold_days (default 7 with a scout fee): an approved payout waits that long and is paid only if the result is still live. Each proof on these tasks then gets an AI pre-review charged to the owner in credits — quote the price from check_balance (pricing.action_costs) before calling, and get a yes. Omit task_ids to apply to every draft/open usdc task. Tasks that are held or have an approval come back in `refused` (their terms are locked).",
      inputSchema: {
        campaign_id: z.string().describe("Action campaign id (from create_action_campaign, or the listing the task came from)"),
        task_ids: z
          .array(z.string())
          .min(1)
          .max(50)
          .optional()
          .describe("Only these tasks. Omit for every draft/open usdc task in the campaign."),
        scout_fee_pct: z
          .number()
          .int()
          .min(1)
          .max(50)
          .describe("The scout's % of each task's reward, INSIDE it (suggest 25)"),
        payout_hold_days: z
          .number()
          .int()
          .min(0)
          .max(30)
          .optional()
          .describe("Days an approved payout waits and is paid only if still live. Omit to keep the task's value (7 by default with a scout fee)."),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ campaign_id, task_ids, scout_fee_pct, payout_hold_days }, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        let ids = task_ids;
        if (!ids?.length) {
          const results = await api.getActionCampaignResults({ callerUserId: userId, campaignId: campaign_id });
          const tasks = Array.isArray(results.tasks) ? (results.tasks as Record<string, unknown>[]) : [];
          ids = tasks
            .filter((t) => t.reward_kind === "usdc" && (t.status === "draft" || t.status === "open"))
            .map((t) => String(t.task_id));
          if (ids.length === 0) {
            return errorResult(
              "This campaign has no draft or open usdc tasks. A scout share is paid from a cash reward: add usdc tasks with update_action_tasks first."
            );
          }
        }
        const r = await api.setScoutTerms({
          callerUserId: userId,
          campaignId: campaign_id,
          taskIds: ids,
          scoutFeePct: scout_fee_pct,
          payoutHoldDays: payout_hold_days,
        });
        const edited = Array.isArray(r.edited) ? r.edited.length : 0;
        return textResult({
          ...r,
          user_note:
            edited > 0
              ? `Scout share set to ${scout_fee_pct}% of the reward on ${edited} task(s) (inside the reward, so your cost does not change). Each proof on these tasks gets an AI pre-review, charged in credits.`
              : "No task changed — see `refused` for why (a held task or one with an approval keeps its terms).",
        });
      } catch (error) {
        return toolError(error, "Could not set the scout terms");
      }
    }
  );

  // ─── get_action_campaign_results ──────────────────────────────────────────
  server.registerTool(
    "get_action_campaign_results",
    {
      title: "Action campaign results",
      description:
        "Free, read-only. Every task's state (draft / available / held / in_review / done / closed), who holds it, clicks and sign-ups through its tracked link, and every proof (pending first) with its submission_id — show proofs to the user, then review_submissions. Also the cash pool and whether it is funded. Scout-fee tasks add per proof: ai_review (a suggestion, never a decision), the scout who sent the doer, and payout (doer + scout share, on_hold_until, paid, or voided_reason when the result was taken down); and refund once the campaign ended (use choose_refund). Claims trickle in over days: check back later, don't poll.",
      inputSchema: { campaign_id: z.string().describe("Action campaign id (from create_action_campaign, or the listing the task came from)") },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ campaign_id }, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        return textResult({
          ...(await api.getActionCampaignResults({ callerUserId: userId, campaignId: campaign_id })),
          reading_guide:
            "Report approved tasks as delivered; pending proofs are unreviewed work, not results. Clicks exclude link-preview bots; sign-ups count new ProductClank accounts only.",
          ...(await scaleHint(userId, "action_campaign")),
        });
      } catch (error) {
        return toolError(error, "Could not load the results");
      }
    }
  );

  // ─── review_submissions ───────────────────────────────────────────────────
  server.registerTool(
    "review_submissions",
    {
      title: "Approve or reject action-campaign proofs",
      description:
        "The owner's decision on proofs, free. approve PAYS the task's reward (points at once, or USDC from the funded pool via ProductClank's payout run) — show the user each proof (proof_url / screenshot_url, the member's profile_url) and get their decision first; never approve on your own judgment. reject reopens an exclusive task for others; that member can't redo it. Scout-fee tasks: the proof's ai_review is only a suggestion — show it with the proof; approve splits the reward between doer and scout and starts the payout hold (paid only if the result is still live when it ends). Up to 20 decisions per call, each applied on its own.",
      inputSchema: {
        campaign_id: z.string().describe("Action campaign id (from create_action_campaign, or the listing the task came from)"),
        decisions: z
          .array(
            z.object({
              submission_id: z.string().describe("submission_id of the proof, from get_action_campaign_results"),
              decision: z.enum(["approve", "reject"]).describe("approve pays the task reward; reject reopens an exclusive task for others"),
              note: z.string().max(1000).optional().describe("Shown to the member; say why on a reject"),
            })
          )
          .min(1)
          .max(20)
          .describe("One entry per proof the user has decided on"),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    },
    async ({ campaign_id, decisions }, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      const results: Record<string, unknown>[] = [];
      for (const d of decisions) {
        try {
          const r = await api.reviewSubmission({
            callerUserId: userId,
            campaignId: campaign_id,
            submissionId: d.submission_id,
            decision: d.decision,
            note: d.note,
          });
          results.push({ submission_id: d.submission_id, ok: true, ...r });
        } catch (error) {
          results.push({ submission_id: d.submission_id, ok: false, error: error instanceof Error ? error.message : "failed" });
        }
      }
      return textResult({ results });
    }
  );

  // ─── participant: claim_task / release_task / upload_proof_screenshot ─────
  server.registerTool(
    "claim_task",
    {
      title: "Claim an action-campaign task for the user",
      description:
        "Hold an exclusive task for the user (default 24h) and get its draft, tracked link and proof rule. Pick tasks in places the user is ALREADY a member of — ask them. Membership tasks need attest_member:true (the USER confirms; never assume) and profile_url. If the user came through someone's scout link (a URL with ?task=…&s=…), pass that s value as scout_ref so the person who found them keeps their share — the response shows referred_by and the user's share. Then: help the user rewrite draft_text in their own voice and post it THEMSELVES; then submit_campaign_work with task_id. If they can't, release_task. Open tasks need no claim. Free.",
      inputSchema: {
        campaign_id: z.string().describe("Action campaign id (from create_action_campaign, or the listing the task came from)"),
        task_id: z.string().describe("From get_campaign_brief's tasks"),
        attest_member: z.boolean().optional().describe("The USER confirmed they are already a member there"),
        profile_url: z.string().url().optional().describe("The user's profile in that place, or a public profile"),
        scout_ref: z.string().max(64).optional().describe("The s value of the scout link the user came through (…?task=…&s=<this>)"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async ({ campaign_id, task_id, attest_member, profile_url, scout_ref }, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        return textResult(
          await api.claimTask({
            callerUserId: userId,
            campaignId: campaign_id,
            taskId: task_id,
            attestMember: attest_member,
            profileUrl: profile_url,
            scoutRef: scout_ref,
          })
        );
      } catch (error) {
        return toolError(error, "Could not claim the task");
      }
    }
  );

  server.registerTool(
    "release_task",
    {
      title: "Release a held task",
      description: "Drop the user's hold so someone else can take the task. Not possible once their proof is in review. Free.",
      inputSchema: { campaign_id: z.string().describe("Action campaign id (from create_action_campaign, or the listing the task came from)"), task_id: z.string().describe("Task id from the campaign's task list") },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ campaign_id, task_id }, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        return textResult(await api.releaseTask({ callerUserId: userId, campaignId: campaign_id, taskId: task_id }));
      } catch (error) {
        return toolError(error, "Could not release the task");
      }
    }
  );

  server.registerTool(
    "upload_proof_screenshot",
    {
      title: "Upload a proof screenshot",
      description:
        "Store a screenshot the user gave you as proof (for tasks whose proof is a screenshot, e.g. a closed Slack). Returns screenshot_url → pass it to submit_campaign_work with task_id. PNG / JPG / WebP / GIF, 5 MB max; a blank image is refused. Free.",
      inputSchema: {
        campaign_id: z.string().describe("Action campaign id (from create_action_campaign, or the listing the task came from)"),
        image_base64: z.string().min(1).describe("The image as base64 (a data: URL also works)"),
        content_type: z.enum(["image/png", "image/jpeg", "image/webp", "image/gif"]).describe("MIME type of the screenshot"),
        file_name: z.string().max(200).optional().describe("Original file name, if known"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async ({ campaign_id, image_base64, content_type, file_name }, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        return textResult(
          await api.uploadProofScreenshot({ callerUserId: userId, campaignId: campaign_id, imageBase64: image_base64, contentType: content_type, fileName: file_name })
        );
      } catch (error) {
        return toolError(error, "Upload failed");
      }
    }
  );

  // ─── scout bounties ───────────────────────────────────────────────────────
  server.registerTool(
    "find_scout_bounties",
    {
      title: "Find bounties the user can pass on (and earn a scout share)",
      description:
        "Free, read-only. Open cash tasks that pay a scout share, which the user can see (public campaigns + their spaces, never their own). Each has who_can_do_it, the reward, the scout and doer shares in dollars, the payout hold, and the user's personal scout_link. The user earns scout_amount_usd when the person they send completes the task and the result stays live. Your job: ask the user who they know that fits who_can_do_it, then draft a short personal message with scout_link for the USER to send. Never post a bounty anywhere and never do the task for anyone. Messages you draft run on the user's own assistant — no ProductClank cost.",
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (_args, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        return textResult(await api.findScoutBounties({ callerUserId: userId }));
      } catch (error) {
        return toolError(error, "Could not load scout bounties");
      }
    }
  );

  server.registerTool(
    "get_task_scout_link",
    {
      title: "Get the user's scout link for one task",
      description:
        "Free, read-only. The user's personal scout link and the dollar split for one open task that pays a scout share (e.g. one you saw in get_campaign_brief). The person who opens it and completes the task earns the doer share; the user earns the scout share. The campaign owner can't scout their own task. Draft a message with the link for the USER to send.",
      inputSchema: { campaign_id: z.string().describe("Action campaign id (from create_action_campaign, or the listing the task came from)"), task_id: z.string().describe("Task id from the campaign's task list") },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ campaign_id, task_id }, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        return textResult(await api.getTaskScoutLink({ callerUserId: userId, campaignId: campaign_id, taskId: task_id }));
      } catch (error) {
        return toolError(error, "Could not get the scout link");
      }
    }
  );

  server.registerTool(
    "get_my_scouting",
    {
      title: "Bounties the user scouted, and where each stands",
      description:
        "Free, read-only. Every task the user sent someone to: link opened → task taken → proof in review → on hold until a date → payable → paid, or taken down / lapsed — with the user's scout share. Use it to answer \"did my scouting pay off?\"",
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (_args, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        return textResult(await api.getMyScouting({ callerUserId: userId }));
      } catch (error) {
        return toolError(error, "Could not load the user's scouting");
      }
    }
  );

  server.registerTool(
    "choose_refund",
    {
      title: "See or choose the refund of an ended cash campaign",
      description:
        "Owner, free. Without choice: shows the unspent part of an ended action campaign's deposit (unpaid rewards + their 10% fee) — credits_preview, whether cash is possible (cash_eligible, $100+), and the deadline after which it becomes credits. With choice: credits (added now) or cash (ProductClank refunds to how they paid, minus transfer fees). ASK THE USER which one — never choose for them. Settled only once nothing is in review or on hold.",
      inputSchema: {
        campaign_id: z.string().describe("Action campaign id (from create_action_campaign, or the listing the task came from)"),
        choice: z.enum(["credits", "cash"]).optional().describe("Leave unset to only look. Set ONLY with the user's answer."),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ campaign_id, choice }, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        return textResult(
          choice
            ? await api.chooseActionCampaignRefund({ callerUserId: userId, campaignId: campaign_id, choice })
            : await api.getActionCampaignRefund({ callerUserId: userId, campaignId: campaign_id })
        );
      } catch (error) {
        return toolError(error, "Could not load or choose the refund");
      }
    }
  );
}
