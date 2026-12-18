# Gyanu Mayank

[Personal portfolio](https://portfolio-gyanu.vercel.app/) featuring applied AI engineering, backend systems and open-source work.

The projects, selected fixes and contact links are static HTML. Expanding the recent contributions list loads public merged pull requests through Vercel's cached `/api/prs` endpoint, with a direct GitHub fallback.

The site is also a read-only MCP server at `/api/mcp` (Streamable HTTP, stateless, POST only). Its tools return the facts in `lib/profile.json` plus live merged pull requests from GitHub, cached for five minutes. No model runs anywhere. The "For agents" section plays a real session with that endpoint when it scrolls into view, and `llms.txt` describes the site for agents.

The server is listed in the official MCP Registry as `io.github.gyanu2507/portfolio`. The listing comes from `server.json`. To update it, bump `version` there and run the `publish-mcp` workflow by hand. It signs in with GitHub's OIDC token, so it needs no secrets.

```bash
npx add-mcp https://portfolio-gyanu.vercel.app/api/mcp --name gyanu
```

The page also has one-click install links for Cursor and VS Code, and the Claude Code and Codex commands.

`lib/profile.json` repeats what the page says, so update both together. Run the endpoint tests with `node --test test/` (Node 20 or later).

Open `index.html` or serve the folder with `python3 -m http.server`. No build step is required. The Vercel endpoint optionally reads a server-side `GITHUB_TOKEN` for rate limits.
