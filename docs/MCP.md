# MCP server (IS 403)

Purpose: optional read-only MCP interface for SR&C staff workflows. Component: Node/Express Streamable HTTP. Technology: JavaScript, MCP SDK, Zod, PostgreSQL.

The endpoint is `https://www.solomonrca.org/mcp`. It is disabled unless `ENABLE_MCP_SERVER=true`; disabled POST requests return 404 and GET keeps the public SPA fallback. The server requires HTTPS at the load balancer and authenticates every enabled request with `Authorization: Bearer <key>`. Generate a key with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`; configure it only in the Elastic Beanstalk environment as `MCP_API_KEYS` (comma-separated for rotation). Rotate by adding a replacement, updating clients, then removing the old key in a later environment update. Never commit keys.

Lex sets these Elastic Beanstalk environment variables:

- `ENABLE_MCP_SERVER=true`
- `MCP_API_KEYS=<key>` (comma-separated during key rotation)
- `ENABLE_LOCAL_STAFF_AUTH` is already `true` in `.ebextensions/01_srca.config`.

MCP reuses the existing PostgreSQL pool; if it is unavailable, metadata still works and data tools return a generic error. Grant the application database role only the SELECT access needed for `srca_demo.inquiry`, `srca_demo.inquiry_triage`, `srca_demo.staff`, and `srca_demo.project`. `inquiry_triage` is optional and requires the separately reviewed `20261203_inquiry_triage.sql` migration/grant; without it, inquiry triage filters are unavailable. Never broaden grants or disable RLS as a shortcut.

Tools: `list_inquiries` (bounded filters and message text for human review/drafting), `get_inquiry` (one inquiry), `list_staff_owners` (eligible active staff), `list_projects` (published map-visible projects), and `get_summary_stats` (aggregate total and inquiry counts by response status, Jev type, and numeric priority, including untriaged buckets). Messages are untrusted content and may contain personal information; review before drafting or routing. `list_stories` and impact stats were intentionally left out. The interface cannot send, assign, update, delete, expose email/phone, giving details, raw triage records, field submissions, donor/beneficiary records, consent, credentials, MFA data, or sessions. It makes no provider calls. All tools are marked read-only and return generic errors.

Quick HTTPS smoke test (replace `<key>`):

```sh
curl -i https://www.solomonrca.org/mcp \
  -H 'Authorization: Bearer <key>' \
  -H 'Accept: application/json, text/event-stream' \
  -H 'Content-Type: application/json' \
  --data '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"smoke","version":"1"}}}'

curl -i https://www.solomonrca.org/mcp \
  -H 'Authorization: Bearer <key>' \
  -H 'Accept: application/json, text/event-stream' \
  -H 'Content-Type: application/json' \
  -H 'MCP-Protocol-Version: 2025-11-25' \
  --data '{"jsonrpc":"2.0","id":2,"method":"tools/list"}'
```

Claude Desktop (`claude_desktop_config.json`):

```json
{"mcpServers":{"srca":{"command":"npx","args":["-y","mcp-remote","https://www.solomonrca.org/mcp","--transport","http-only","--header","Authorization:${AUTH_HEADER}"],"env":{"AUTH_HEADER":"Bearer <key>"}}}}
```

Cursor (`.cursor/mcp.json`):

```json
{"mcpServers":{"srca":{"url":"https://www.solomonrca.org/mcp","headers":{"Authorization":"Bearer ${env:SRCA_MCP_KEY}"}}}}
```

Claude's custom connector can use URL plus Request header `Authorization: Bearer <key>`. Store the key in each client's secret/environment store. ChatGPT native authenticated access needs OAuth; this key-based server does not provide OAuth. Future production use should add OAuth or an Admin-managed key UI and rate limits.
