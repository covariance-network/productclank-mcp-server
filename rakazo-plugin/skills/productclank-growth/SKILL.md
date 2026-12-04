---
name: productclank-growth
description: Plan and run community growth with ProductClank. Use when the user wants to promote a launch or post, get real people replying to or reposting their content, find conversations where buyers talk, commission creator content, or check what AI assistants say about their product.
---

1. If the goal is unclear, ask in one short message only what you cannot infer: what the product is and who buys it, the stage (pre-launch, launch this week, growing), any post or video to amplify, who should be the voice (founder, brand, community), and a first-month budget in dollars.
2. Call `check_balance` (free). It returns the balance, live prices in `pricing.action_costs`, and suggested plays in `pricing.plays`. Quote those numbers; never guess prices.
3. Pick the play from the goal:
   - Reach for one launch or announcement post (replies, quote posts, reposts on the same post): `boost_post`.
   - Join conversations where buyers already talk: `create_campaign`.
   - "What do ChatGPT or Claude say about my product?": `create_ai_visibility_check` (dry run first), then `get_ai_visibility_results`, then `generate_ai_visibility_report`.
   - A video that needs to be watched to the end: `create_watch_quiz`. A TikTok needing replies, likes and a quiz: `launch_tiktok_campaign`.
   - Creators making original content: `suggest_content_campaign` (free dry run), then `create_content_campaign` and `set_content_bounty`.
   - The founder's personal brand: `setup_growth_assistant`.
   - "Hire a squad" or "get people to promote my launch": `find_squads`. The ProductClank network (`squad_id: "productclank"`) is self-serve and the easy first try: `hire_squad` returns the plays to run now. A house or community squad (a niche audience, $1,000+ budget) is brokered: `hire_squad` sends a request the team approves. Show the summary and get a yes before you call it with `confirmed: true`.
   - The user leads a community whose members should back each other's launches: `create_space`, then give them the `invite_url` to share. Members join with `join_space`.
4. Before creating any campaign, call `list_spaces` (free) and ask whether it should run on the public network or only in the user's space.
5. Start small: run the cheapest test of a play, read its results (free), then scale what worked. Before every paid call, state its cost in credits and dollars and wait for a yes.
6. If a tool says the user is not signed in, ask them to open Integrations and choose Sign in on the ProductClank server.
