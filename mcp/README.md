# Connect an assistant with MCP

Address: `https://astra3d.ai/mcp`. The first time, you sign in to Astra 3D and choose **Allow**. Models use your credits.

| App | What to do |
| --- | --- |
| Claude Code | `claude mcp add --transport http astra3d https://astra3d.ai/mcp`, or save [claude-code.mcp.json](claude-code.mcp.json) as `.mcp.json` in your project |
| Codex | `codex mcp add astra3d --url https://astra3d.ai/mcp` |
| Gemini CLI | `gemini mcp add --transport http astra3d https://astra3d.ai/mcp` |
| Antigravity CLI | `agy mcp add astra3d https://astra3d.ai/mcp` |
| Cursor | Save [cursor.mcp.json](cursor.mcp.json) as `~/.cursor/mcp.json` |
| VS Code | Save [vscode.mcp.json](vscode.mcp.json) as `.vscode/mcp.json` |
| Windsurf (Devin) | Save [devin.mcp_config.json](devin.mcp_config.json) as `~/.config/devin/mcp_config.json` |
| Claude, ChatGPT | Paste the address in their settings: see the [docs](https://astra3d.ai/docs/api?ref=github&utm_source=github&utm_medium=referral&utm_campaign=cli&utm_content=mcp#assistants) |

If you already have one of these files, add the `astra3d` part to it instead of replacing it.
