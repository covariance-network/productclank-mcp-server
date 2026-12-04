# ProductClank plugin for Rakazo

Hire a distribution squad, or turn your community into one. Real people post about your product,
share it and list it for you; you pay only for what gets delivered.

This folder is a [Rakazo](https://rakazo.com/docs/build-a-plugin/) plugin. It connects the hosted
ProductClank MCP server (`https://mcp.productclank.com/mcp`, streamable HTTP) and adds one skill,
`productclank-growth`, that picks the right play for the user's goal.

## Sign-in

The server uses OAuth with dynamic client registration. After you connect the plugin, open
**Integrations**, find the ProductClank server and choose **Sign in**. A free ProductClank account
works: every tool is open on every plan, and an action runs if your credit balance covers it.

## Try it

- "Check my ProductClank balance and show me the prices." (`check_balance`, free)
- "What do ChatGPT and Claude say about my product?" (`create_ai_visibility_check`, dry run first)
- "Get people replying to my launch post." (`boost_post`)
- "Which squads can I hire?" (`find_squads`, free)
- "Create a space for my founders group." (`create_space`, free)

The assistant states the cost in credits and dollars before every paid call and waits for a yes.

## Files

- `plugin.json`: plugin manifest
- `mcp.json`: the hosted MCP server connection
- `skills/productclank-growth/SKILL.md`: how to choose a growth play
