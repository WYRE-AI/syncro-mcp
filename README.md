# Syncro MCP Server

A Model Context Protocol (MCP) server for Syncro MSP, implementing a decision tree architecture for efficient tool navigation.


## One-Click Deployment

[![Deploy to DO](https://www.deploytodo.com/do-btn-blue.svg)](https://cloud.digitalocean.com/apps/new?repo=https://github.com/WYRE-AI/syncro-mcp/tree/main)

> **Operator note — GitHub Packages authentication (required for one-click deploys).**
> This server depends on the private `@wyre-ai/node-syncro` SDK, which is
> hosted on **GitHub Packages**. GitHub Packages requires an authentication token
> on every install (no anonymous reads, even for public packages), so the cloud
> builders fail during `npm install` with `401 Unauthorized` unless you supply a
> token. Create a GitHub **Personal Access Token** with the `read:packages` scope
> and provide it to the builder:
>
> - **Cloudflare Workers** — set a build/environment variable named `NODE_AUTH_TOKEN` to your PAT.
> - **DigitalOcean App Platform** — set a **build-time** secret named `GITHUB_TOKEN` to your PAT.
>
> For local `npm install`, run `export NODE_AUTH_TOKEN=$(gh auth token)` first.

## Deployment models

### Behind Conduit (supported)

Conduit runs `syncro-mcp` as a container sidecar and calls it through the Conduit gateway.
The gateway signs every `/mcp` request with `X-Gateway-S2S` using the sidecar’s own
`CONDUIT_S2S_SECRET`. This is the supported production path.
Behind Conduit, `CONDUIT_S2S_SECRET` is the per-vendor key Conduit issues, not a shared master secret.

### Self-hosted Node container (supported, with S2S)

Set `MCP_TRANSPORT=http` and provide a `CONDUIT_S2S_SECRET` of at least 32 characters
after trimming whitespace. Every `/mcp` request
must carry a valid `X-Gateway-S2S` header signed with that secret. Use
`AUTH_MODE=gateway` (the container default) for per-request `X-Syncro-API-Key` and
optional `X-Syncro-Subdomain` headers, or `AUTH_MODE=env` for `SYNCRO_API_KEY` and
optional `SYNCRO_SUBDOMAIN`.

The HTTP server refuses to start with a missing or known placeholder secret.
For local development only, `MCP_ALLOW_INSECURE_DEV=1` permits an empty secret
and forces the server to bind to `127.0.0.1`. Placeholders and short non-empty secrets are always rejected.

### Self-hosted Cloudflare Worker (not supported for production)

[`wrangler.json`](wrangler.json) points to [`src/worker.ts`](src/worker.ts).
Set `CONDUIT_S2S_SECRET` as a Worker secret of at least 32 characters.
Every `/mcp` request except OPTIONS preflight must carry a valid `X-Gateway-S2S`
header signed with that secret, whether `AUTH_MODE` is `env` (the default) or
`gateway`. A missing, short, or placeholder secret returns 503. A missing, invalid, or
expired signature returns 401. For local development only, `MCP_ALLOW_INSECURE_DEV=1`
permits an empty secret. Short secrets and placeholders still return 503, and
a configured signing key still requires a valid signature.

The Worker omits `Access-Control-Allow-Origin` by default. Set `CORS_ALLOWED_ORIGINS`
to a comma-separated list of exact origins to allow browser access from those origins.
The Deploy to Cloudflare button has been removed because it did not prompt for
`CONDUIT_S2S_SECRET`.

### Durable Objects

This repo does not ship a Durable Object entry.

## Features

- **Decision Tree Architecture**: Tools are organized by domain and loaded lazily
- **Domain Navigation**: Navigate between customers, tickets, assets, contacts, and invoices
- **Lazy Loading**: Domain handlers and the Syncro client are loaded on-demand
- **Full Syncro API Coverage**: Access to key Syncro MSP functionality
- **Interactive Ticket Card (MCP Apps)**: `syncro_tickets_get` renders as an interactive card in MCP Apps hosts (Claude Desktop/web) with an in-card "Add comment" round-trip via `syncro_tickets_add_comment` (internal-only by default); plain-JSON behavior is unchanged in other hosts. The card is neutral by default, brandable via `window.__BRAND__` injection or `MCP_BRAND_*` env vars (`MCP_BRAND_NAME`, `MCP_BRAND_LOGO_URL`, `MCP_BRAND_PRIMARY_COLOR`, `MCP_BRAND_ACCENT_COLOR`, `MCP_BRAND_BG`, `MCP_BRAND_TEXT`) — no rebuild needed.

## Installation

> WYRE MCP servers are distributed via OCI/GHCR images and (where available) MCPB bundles. The npm package `@wyre-ai/syncro-mcp` is also published to **GitHub Packages** (`npm.pkg.github.com`); installing it requires an authenticated `.npmrc` with `read:packages` scope (run `export NODE_AUTH_TOKEN=$(gh auth token)` locally).

### Option 1: WYRE MCP Gateway (Recommended)

Use the hosted gateway at [mcp.wyre.ai](https://mcp.wyre.ai) — paste your Syncro API key into the gateway UI and you're done.

```json
{
  "mcpServers": {
    "syncro": {
      "type": "http",
      "url": "https://mcp.wyre.ai/v1/syncro/mcp",
      "headers": {
        "X-Syncro-Api-Key": "${SYNCRO_API_KEY}"
      }
    }
  }
}
```

### Option 2: Claude Code CLI (run from GitHub)

```bash
claude mcp add syncro \
  -e SYNCRO_API_KEY=your-api-key \
  -e SYNCRO_SUBDOMAIN=your-subdomain \
  -- npx -y github:WYRE-AI/syncro-mcp
```

### Option 3: Docker (GHCR)

The image listens on `0.0.0.0` inside the container and defaults to `AUTH_MODE=gateway`. Publish the port on loopback and pass the service-to-service secret. In gateway mode, Syncro credentials arrive on each request as headers; they are not read from the environment.

```bash
docker run --rm \
  -e CONDUIT_S2S_SECRET=your-s2s-secret \
  -p 127.0.0.1:8080:8080 \
  ghcr.io/wyre-ai/syncro-mcp:latest
```

Compose refuses to start when `CONDUIT_S2S_SECRET` is unset, runs `AUTH_MODE=gateway` with no static `SYNCRO_*` credentials, and publishes `127.0.0.1:8080:8080`:

```bash
CONDUIT_S2S_SECRET=your-s2s-secret docker compose up
```

Single-tenant HTTP (`AUTH_MODE=env`) still requires the S2S secret, then uses `SYNCRO_API_KEY`:

```bash
docker run --rm \
  -e CONDUIT_S2S_SECRET=your-s2s-secret \
  -e AUTH_MODE=env \
  -e SYNCRO_API_KEY=your-api-key \
  -e SYNCRO_SUBDOMAIN=your-subdomain \
  -p 127.0.0.1:8080:8080 \
  ghcr.io/wyre-ai/syncro-mcp:latest
```

### Option 4: From Source

```bash
git clone https://github.com/WYRE-AI/syncro-mcp.git
cd syncro-mcp
npm ci
npm run build
node dist/index.js
```

## Configuration

Copy [`.env.example`](.env.example) and set the variables below.

| Variable | Required | Description |
|----------|----------|-------------|
| `SYNCRO_API_KEY` | For stdio and `AUTH_MODE=env` | Your Syncro API key |
| `SYNCRO_SUBDOMAIN` | No | Your Syncro subdomain, for example `acme` for `acme.syncromsp.com`. Letters, digits and hyphens only; a host name or URL is rejected before any request is sent. |
| `MCP_TRANSPORT` | No | `stdio` (default) or `http` |
| `AUTH_MODE` | No | `gateway` (Docker image and Compose default) or `env`. Gateway mode requires `X-Syncro-API-Key` on each `/mcp` request and never falls back to `SYNCRO_*`. `env` uses those variables only after S2S auth succeeds. |
| `CONDUIT_S2S_SECRET` | Yes for HTTP | Service-to-service secret. The HTTP server logs an error and exits non-zero when this is empty, shorter than 32 characters after trimming, or a known placeholder (`changeme`, `your-s2s-secret`, `replace-with-a-real-secret`, `secret`, an unresolved `${...}` value, and the other example strings). Compose will not start without it. Never commit a real value. Generate one with `openssl rand -hex 32`. |
| `MCP_ALLOW_INSECURE_DEV` | No | Set to exactly `1` only for local development to start HTTP without `CONDUIT_S2S_SECRET`. The process logs a warning, does not enforce `X-Gateway-S2S`, and binds `127.0.0.1` only. A wider `MCP_HTTP_HOST` (including `0.0.0.0`) is ignored and the override is logged. The server still rejects placeholders and short non-empty secrets. |
| `MCP_HTTP_HOST` | No | Bind address when `MCP_TRANSPORT=http` and `CONDUIT_S2S_SECRET` is set. Defaults to `127.0.0.1` when unset. The container image sets `0.0.0.0`. |
| `MCP_HTTP_PORT` | No | HTTP port. Defaults to `8080`. |

`/health` is a health check (no credentials required) and does not read credentials. The stdio transport does not use `CONDUIT_S2S_SECRET`.

### HTTP authentication

With `MCP_TRANSPORT=http` and `CONDUIT_S2S_SECRET` set, every `/mcp` request must include `X-Gateway-S2S`. The value is `t=<unix seconds>,v1=<hex>`, where the hex is HMAC-SHA256 of the literal string `t=<unix seconds>` keyed with `CONDUIT_S2S_SECRET` (64 lowercase hex characters). The timestamp must be within 300 seconds of the server clock. A missing or invalid header returns 401 before vendor credentials are read. The secret is never logged.

```bash
TS=$(date +%s)
SIG=$(printf 't=%s' "$TS" | openssl dgst -sha256 -hmac "$CONDUIT_S2S_SECRET" -hex | awk '{print $NF}')
curl -sS http://127.0.0.1:8080/mcp \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -H "X-Gateway-S2S: t=${TS},v1=${SIG}" \
  -H "X-Syncro-API-Key: $SYNCRO_API_KEY" \
  -H "X-Syncro-Subdomain: $SYNCRO_SUBDOMAIN" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

In `AUTH_MODE=gateway`, `/mcp` also requires `X-Syncro-API-Key` (`X-Syncro-Subdomain` is optional). Those headers are the only credential source for that request. A request missing the API key returns 401 and does not fall back to `SYNCRO_API_KEY` in the process environment.

In `AUTH_MODE=env`, `/mcp` still requires a valid `X-Gateway-S2S` header. Vendor credentials come from `SYNCRO_API_KEY` and `SYNCRO_SUBDOMAIN` when the request does not carry `X-Syncro-API-Key`.

Local HTTP without a secret is development-only. It binds `127.0.0.1` and logs a warning:

```bash
MCP_TRANSPORT=http MCP_ALLOW_INSECURE_DEV=1 npm start
```

### Getting Your API Key

1. Log in to your Syncro MSP account
2. Navigate to Settings > API Tokens
3. Generate a new API token with appropriate permissions

## Architecture

### Decision Tree Navigation

The server uses a hierarchical approach to tool discovery:

1. **Initial State**: Only navigation and status tools are exposed
2. **After Navigation**: Domain-specific tools become available
3. **Back Navigation**: Return to the main menu to switch domains

This reduces cognitive load and improves LLM tool selection accuracy.

### Available Domains

| Domain | Description | Tools |
|--------|-------------|-------|
| `customers` | Manage customer accounts | list, get, create, search |
| `tickets` | Manage support tickets | list, get, create, update, add_comment, add_line_item |
| `assets` | Manage assets and RMM actions | list, get, search, get_patches, list_installed_applications, list_policy_folders, set_policy_folder, run_script |
| `contacts` | Manage customer contacts | list, get, create |
| `invoices` | View and manage billing | list, get, create, email |
| `time` | Ticket time entries | list_entries, log_entry, set_billable |

Four writes deserve particular care:

| Tool | What it does that you may not expect | Confirmation |
|------|--------------------------------------|--------------|
| `syncro_tickets_add_comment` | Unless `hidden: true`, the comment is public and Syncro emails it to the customer. `do_not_email: true` stops the email but a public comment stays visible. | Not confirm-gated: no prompt and no `confirm` flag on any transport. |
| `syncro_tickets_create` | With `comment_body`, creates a comment that may be visible to the customer and emailed to them; this tool cannot mark it hidden. | Not confirm-gated, as above. |
| `syncro_assets_set_policy_folder` | Changes which RMM policies (patch schedule, monitoring, automation, scripts) apply to a managed device. | Prompts over stdio with an elicitation-capable client; otherwise runs with no confirmation. |
| `syncro_invoices_email` | Emails the invoice to the customer and cannot be undone. | Destructive: requires `confirm: true` when there is no prompt. |

Every tool carries MCP annotations (`readOnlyHint`, `destructiveHint`, `idempotentHint`) that classify it as read, write, or destructive. The annotations are hints for MCP clients, not enforcement. See [`docs/WYREAI-464-capability-diff.md`](docs/WYREAI-464-capability-diff.md) for how this server and the official Syncro MCP split coverage.

### Write confirmation

How a write is confirmed depends on the transport.

- **stdio, client supports elicitation:** the new write tools (`syncro_time_log_entry`, `syncro_time_set_billable`, `syncro_tickets_add_line_item`, `syncro_assets_set_policy_folder`, `syncro_assets_run_script`) and `syncro_invoices_email` ask the user through MCP elicitation. A client that declares an empty `elicitation` capability counts as supporting it, because the MCP specification defines that as form support. A declined or cancelled prompt stops the call, and a prompt that fails stops it too.
- **stdio, client cannot elicit:** the ordinary writes proceed without a prompt. The two destructive tools, `syncro_assets_run_script` and `syncro_invoices_email`, require `confirm: true`.
- **HTTP, including behind the gateway:** there is no prompt. The HTTP transport builds a new server for every request, so the server never learns whether the client can elicit. Ordinary writes proceed with no confirmation. `syncro_assets_run_script` and `syncro_invoices_email` require `confirm: true`, but the calling model supplies that flag itself, so it is a convention the model is asked to honour after asking the user, not an enforcement boundary. This server has no other confirmation step.

On the gateway, the enforcement boundary is the gateway's per-tool tier policy (read, write, admin). Restrict `syncro_assets_run_script`, which runs code on a managed device, to the gateway's admin tier.

**What a prompt shows.** The same text is returned in the "Confirmation required" message when `confirm: true` is needed.

- **Ids.** Every id that any tool puts in a request path, SDK-backed or not, is checked first: `ticket_id`, `customer_id`, `contact_id`, `asset_id`, `invoice_id`, `script_id`, `policy_folder_id` and `timer_id`, and the id of a time entry that Syncro returns, must be positive integers. Anything else is rejected with an error before a prompt is built or a request is sent. An id that is only a query filter or a JSON body field (for example `customer_id` on `syncro_tickets_list`) cannot change the endpoint and is passed through as given.
- **Other values.** `user_id` and `product_id` must be positive integers, `duration_minutes` a positive whole number (Syncro's schema is an integer), `quantity` a number above 0, `price_retail` and `price_cost` finite numbers, `billable` and `taxable` true or false (a string such as `"false"` is rejected), and `run_at`, `start_at` and `end_at` real ISO 8601 date-times with `Z` or an offset, such as `2026-11-07T02:00:00Z`. A date without an offset is rejected because its time zone would be ambiguous.
- **Every free-text value that is sent is shown exactly as sent, or the call is refused.** This covers `notes` on `syncro_time_log_entry`, `name` and `description` on `syncro_tickets_add_line_item`, `run_as` and every script variable name and value on `syncro_assets_run_script`, and `cc_emails`, `subject` and `message` on `syncro_invoices_email`. What you approve is what is sent: nothing is trimmed, cut or cleaned between the prompt and the request. The call is refused, with no prompt and no request, if the value is not a string; contains a control character other than newline, carriage return and tab (so CRLF line endings are accepted, and a lone `\r` too); a format character (zero-width, direction-changing), a private-use, unassigned or surrogate code point; any space or separator other than the plain space (no-break and other wide or narrow spaces, line and paragraph separators); or a character that draws nothing (variation selectors, for example U+FE0F; Hangul and Khmer fillers; U+034F; U+2800); or is too long. The limit is 200 characters (1000 for time entry `notes`, a line item `description`, an email `message`, and for the script variables together as listed), counted on the raw value, so a run of newlines counts and a CRLF is two characters. The prompt shows the raw value as a JSON string: a newline appears as `\n`, a carriage return as `\r`, a tab as `\t` and a quote as `\"`. A line item name or description that was not given is shown as "not set" (the request omits it).

### Write failures

Only a 4xx response (including a 429) means Syncro rejected a write, and it is reported as a plain rejection. A write that ends any other way may still have been applied: a network error, a timeout, or a 5xx or other non-4xx status. Its error says "The change may or may not have been applied; check Syncro before retrying." This holds for the writes made through the REST helper (`syncro_time_log_entry`, `syncro_time_set_billable`, `syncro_tickets_add_line_item`, `syncro_assets_set_policy_folder`, `syncro_assets_run_script`) and for the SDK-backed writes (`syncro_tickets_create`, `syncro_tickets_update`, `syncro_tickets_add_comment`, `syncro_customers_create`, `syncro_contacts_create`, `syncro_invoices_create`, `syncro_invoices_email`). One more case holds for the REST helper only: a 2xx whose body is not a JSON object (HTML, `null`, an array) is reported as an error with the same note. An SDK-backed write that gets a 2xx with an array or a bare value is returned to the caller as a success, without the note; this server does not check the shape of an SDK response. Reads never carry the note.

Every write is sent exactly once. The REST helper never retries, and SDK-backed writes use a client with retries turned off, so a create, comment or email is not repeated after a 5xx or 429. Reads keep the SDK's retries. Only the REST helper sets a timeout (30 seconds per call); the SDK has no timeout and this server does not add one, so an SDK-backed write that never receives a response does not end on its own.

## Tools Reference

### Navigation Tools

#### syncro_navigate
Navigate to a domain to access its tools.

```json
{
  "domain": "customers" | "tickets" | "assets" | "contacts" | "invoices" | "time"
}
```

#### syncro_back
Return to the main menu from any domain.

#### syncro_status
Show current navigation state and credential status.

### Customers Domain

#### syncro_customers_list
List customers with optional filters.

```json
{
  "query": "search term",
  "business_name": "Company Inc",
  "email": "contact@example.com",
  "include_disabled": false,
  "page": 1,
  "per_page": 25
}
```

#### syncro_customers_get
Get a specific customer by ID.

```json
{
  "customer_id": 123
}
```

#### syncro_customers_create
Create a new customer.

```json
{
  "business_name": "Acme Corp",
  "firstname": "John",
  "lastname": "Doe",
  "email": "john@acme.com"
}
```

#### syncro_customers_search
Search customers by query string.

```json
{
  "query": "acme",
  "limit": 25
}
```

### Tickets Domain

#### syncro_tickets_list
List tickets with optional filters.

```json
{
  "customer_id": 123,
  "status": "Open",
  "user_id": 456,
  "resolved": false
}
```

#### syncro_tickets_get
Get a specific ticket by ID.

```json
{
  "ticket_id": 789
}
```

#### syncro_tickets_create
Create a new ticket. `comment_body` creates an initial comment that may be visible to the customer, and Syncro may email it to them. This tool cannot mark that comment hidden; to leave an internal note, omit `comment_body` and call `syncro_tickets_add_comment` with `hidden: true`.

```json
{
  "customer_id": 123,
  "subject": "Network Issue",
  "problem_type": "Network",
  "comment_body": "Initial description"
}
```

#### syncro_tickets_update
Update an existing ticket.

```json
{
  "ticket_id": 789,
  "status": "Resolved",
  "user_id": 456
}
```

#### syncro_tickets_add_comment
Add a comment to a ticket. Unless `hidden` is `true`, the comment is public: the customer can see it and Syncro emails it to them. Use `hidden: true` for an internal note, and `do_not_email: true` to stop the notification email. This tool does not set either flag for you.

```json
{
  "ticket_id": 789,
  "body": "Comment text",
  "hidden": false
}
```

#### syncro_tickets_add_line_item
Add a billable line item to a ticket (write; see [Write confirmation](#write-confirmation)). The prompt shows `name` and `description` exactly as sent, so the call is refused if one is not a string, contains a character the prompt cannot show, or is over its limit (200 characters for `name`, 1000 for `description`).

```json
{
  "ticket_id": 789,
  "name": "Onsite labor",
  "description": "1h onsite",
  "quantity": 1,
  "price_retail": 150
}
```

### Assets Domain

#### syncro_assets_list
List assets with optional filters.

```json
{
  "customer_id": 123,
  "asset_type": "Desktop"
}
```

#### syncro_assets_get
Get a specific asset by ID.

```json
{
  "asset_id": 456
}
```

#### syncro_assets_search
Search assets by query or serial number.

```json
{
  "query": "workstation",
  "asset_serial": "SN12345"
}
```

#### syncro_assets_get_patches
Windows patch status for an RMM-managed asset (installed, missing, failed, rejected).

```json
{
  "asset_id": 456
}
```

#### syncro_assets_list_installed_applications
Software installed on an RMM-managed asset, e.g. to confirm a backup agent is present.

```json
{
  "asset_id": 456
}
```

#### syncro_assets_list_policy_folders
A customer's RMM policy folders.

```json
{
  "customer_id": 123
}
```

#### syncro_assets_set_policy_folder
Move an asset into a policy folder, which changes its RMM and patch policy. Moving a device into a policy folder can apply that folder's policies and scripts to it (write; see [Write confirmation](#write-confirmation)).

```json
{
  "asset_id": 456,
  "policy_folder_id": 2
}
```

#### syncro_assets_run_script
Run an existing Syncro RMM script once on an asset, now or at `run_at` (destructive; requires `confirm: true` without a prompt, see [Write confirmation](#write-confirmation)). `script_id` must be a positive integer and `run_at` an ISO 8601 date-time with `Z` or an offset. The prompt shows `run_as` and every variable exactly as sent, so the call is refused if `run_as` or a variable name or value is not a string, contains a control or invisible character (newline, carriage return and tab are allowed) or a space other than the plain space (such as a non-breaking space), or is over 200 characters, or if the variables together are over 1000 when listed. Restrict it to the gateway's admin tier.

```json
{
  "asset_id": 456,
  "script_id": 77,
  "run_at": "2026-11-07T02:00:00Z",
  "confirm": true
}
```

### Contacts Domain

#### syncro_contacts_list
List contacts with optional filters.

```json
{
  "customer_id": 123,
  "query": "john"
}
```

#### syncro_contacts_get
Get a specific contact by ID.

```json
{
  "contact_id": 789
}
```

#### syncro_contacts_create
Create a new contact.

```json
{
  "customer_id": 123,
  "name": "Jane Smith",
  "email": "jane@example.com"
}
```

### Invoices Domain

#### syncro_invoices_list
List invoices with optional filters.

```json
{
  "customer_id": 123,
  "status": "sent",
  "since_date": "2024-01-01"
}
```

#### syncro_invoices_get
Get a specific invoice by ID.

```json
{
  "invoice_id": 456
}
```

#### syncro_invoices_create
Create a new invoice.

```json
{
  "customer_id": 123,
  "due_date": "2024-02-01"
}
```

#### syncro_invoices_email
Email an invoice to the customer (destructive; requires `confirm: true` without a prompt, see [Write confirmation](#write-confirmation)). The prompt shows `cc_emails`, `subject` and `message` exactly as sent, so the call is refused if one is not a string, contains a control or invisible character (newline, carriage return and tab are allowed) or a space other than the plain space (such as a non-breaking space), or is over its limit (200 characters for `cc_emails` and `subject`, 1000 for `message`).

```json
{
  "invoice_id": 456,
  "subject": "Your Invoice",
  "confirm": true
}
```

### Time Domain

#### syncro_time_list_entries
List ticket time entries. `billing_status: "unbilled"` finds billable work not yet charged.

```json
{
  "customer_id": 123,
  "billing_status": "unbilled",
  "created_after": "2026-10-01"
}
```

#### syncro_time_log_entry
Log completed time on a ticket with a billable flag (write; see [Write confirmation](#write-confirmation)). The prompt shows `notes` exactly as sent, so the call is refused if it is not a string, contains a character the prompt cannot show, or is over 1000 characters.

```json
{
  "ticket_id": 789,
  "start_at": "2026-11-05T14:00:00Z",
  "duration_minutes": 30,
  "billable": true,
  "notes": "Reset MFA"
}
```

#### syncro_time_set_billable
Mark an existing time entry billable or non-billable (write; see [Write confirmation](#write-confirmation)).

```json
{
  "timer_id": 11,
  "billable": false
}
```

## Rate Limiting

Syncro API has a rate limit of 180 requests per minute. How a tool copes depends on how it calls Syncro:

- **SDK-backed tools** (customers, contacts, ticket list, get, create, update and comment, asset list, get and search, invoices): the `@wyre-ai/node-syncro` client slows itself down near the limit and retries a read after a 429 or 5xx, up to three times with backoff. Writes are never retried, see [Write failures](#write-failures). The server uses one client for reads and another for writes, and the SDK counts requests per client, so each counts against its own budget.
- **REST-helper tools** (`syncro_time_*`, `syncro_tickets_add_line_item`, `syncro_assets_get_patches`, `syncro_assets_list_installed_applications`, `syncro_assets_list_policy_folders`, `syncro_assets_set_policy_folder`, `syncro_assets_run_script`): these call Syncro directly with `fetch`. They do not throttle or retry, so a 429 is returned to the caller as an error.

## Development

```bash
# Install dependencies. The @wyre-ai/node-syncro SDK lives on GitHub
# Packages, so authenticate first:
export NODE_AUTH_TOKEN=$(gh auth token)
npm install

# Build
npm run build

# Run in development (stdio)
npm run dev

# HTTP refuses to start until CONDUIT_S2S_SECRET is a real secret
CONDUIT_S2S_SECRET="$CONDUIT_S2S_SECRET" MCP_TRANSPORT=http npm start

# Local HTTP only, without a service-to-service secret (always binds 127.0.0.1)
MCP_ALLOW_INSECURE_DEV=1 MCP_TRANSPORT=http npm start

# Type check
npm run typecheck

# Lint
npm run lint
```

## Verifying the image

Release images on `ghcr.io/wyre-ai/syncro-mcp` are signed with
[cosign](https://docs.sigstore.dev/cosign/overview/) keyless signing (Sigstore,
GitHub OIDC) by the shared
[release workflow](https://github.com/WYRE-AI/reusable-workflows#verifying-the-image).
Releases published before signing was turned on are not signed.

**cosign v3 or later is required.** Images are signed with cosign v3, which uses
the new Sigstore bundle format; cosign v2 does not find the signature.

Resolve the tag to a digest, then verify the digest:

```bash
IMAGE=ghcr.io/wyre-ai/syncro-mcp
DIGEST=$(docker buildx imagetools inspect "$IMAGE:latest" --format '{{json .Manifest.Digest}}' | tr -d '"')

cosign verify "$IMAGE@$DIGEST" \
  --certificate-identity-regexp '^https://github\.com/WYRE-AI/reusable-workflows/\.github/workflows/mcp-server-release\.yml@.+$' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  --certificate-github-workflow-repository WYRE-AI/syncro-mcp \
  --certificate-github-workflow-ref refs/heads/main \
  --certificate-github-workflow-trigger push
```

Deploy by the `@sha256:...` digest, not a tag. Each release's workflow summary
prints the digest and this command with the values filled in.

## License

Apache-2.0
