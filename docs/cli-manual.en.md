# apexcn-cli Terminal Manual

This manual is for developers who use apexcn-cli directly in a terminal. Except for installation and authentication examples, commands assume that installation and account configuration are complete. Topic and reply ids in examples only demonstrate command syntax; obtain valid ids from search, list, or current-account output before running them.

## Global

```bash
apexcn --help
apexcn --version
apexcn help search
apexcn commands --json
apexcn --config /tmp/apexcn-config.json auth show --json
```

Use `--json` in scripts and AI-assisted tasks. Use root `--config <path>` or `APEXCN_CONFIG_PATH` when automation needs an isolated config file.

When an AI agent needs available commands, aliases, purposes, safety metadata, safe examples, and options, prefer `apexcn commands --json` instead of parsing `--help` text. The current structured manifest contract is `schemaVersion === 1`; if it is missing or unsupported, do not consume structured `safety` or `examples`, and upgrade the CLI or ask the user before continuing. In the manifest, `schema` lists available enum values, `safety.effects` describes command effects, `safety.preview` describes whether preview is available or required, `safety.confirmation` lists explicit confirmation flags, and `examples[].mode` separates read, preview, and execute examples. Additive `manifestVersion === 2` metadata includes `jsonContract`; JSON-capable commands point to their success schema, stable error schema, and contract test, while unsupported commands return `null`.

Every public JSON command has a command-specific, versioned success Schema. Discover them with `apexcn schema list --json`, inspect one with `apexcn schema show <schema-id> --json`, or export the full contract set with `apexcn schema bundle --output schemas.json --json`. All commands share the `apexcn-error-v1` error Schema.

For unstable networks, set `APEXCN_HTTP_TIMEOUT_MS` to provide a default timeout for community API requests. `doctor --timeout-ms` overrides this default. Blank or non-positive values are ignored.

When scripts need parseable failures, prefer passing `--json` to the command. JSON-capable commands write Commander argument parsing, validation, config, network, and API errors as one-line JSON to stderr. You can also set `APEXCN_ERROR_FORMAT=json` to force structured errors; default output remains human-readable text.

## update

```bash
apexcn update
```

Downloads the latest official GitHub Release and verifies its archive before upgrading this managed installation. Authentication configuration is preserved, a rollback backup is kept, and a failed upgrade restores the old installation. No API key or extra arguments are needed. Source checkouts and installations not managed by the official installer must use that installer first. This command downloads files and modifies the local installation; it does not support `--json` or `--preview`. A nonzero exit code means the update failed.

## guide

Curated local task paths for new users. These commands do not read auth, call the API, deploy applications, or write community content:

```bash
apexcn guide learning --json
apexcn guide compatibility --apex-version 24.2 --ords-version 24.4 --json
apexcn guide deployment --format text
apexcn guide security --json
apexcn guide performance --json
```

Compatibility and deployment guides explicitly require verification against official Oracle documentation and the target environment; they are not compatibility certifications.

## auth

Save an API key:

```bash
# Simplest default prod profile; ordinary alphanumeric keys need no quotes
apexcn auth set-token "YOUR_API_KEY"
apexcn auth set-token xxxxxx

# Higher-security environment-variable configuration
export APEXCN_API_KEY="YOUR_API_KEY"
apexcn auth set-token \
  --token-env APEXCN_API_KEY

```

The installer never accepts or configures an API key. Run these authentication commands only as a separate step after installation succeeds.

`apexcn auth set-token <token>` stores the key in the default `prod` profile with `0600` file permissions, does not echo it, and makes no community API request. The legacy `-apikey <token>` alias remains available. Quotes only protect shell-special characters. Command-line arguments may enter shell history and appear briefly in process listings; use `--token-env <name>` when that risk is unacceptable. Pass both `--token-env` and a token argument or `--token` to use the environment credential first and the file credential as fallback. Invalid or missing environment credentials fall back to the file store; if neither backend supplies a usable token, API commands fail before making a request. Tokens must contain visible ASCII characters only, must not contain whitespace, and must not be example placeholders such as `YOUR_API_KEY`. `--base-url` must be an absolute `http` or `https` URL.
Show current profile:

```bash
apexcn auth show
apexcn auth show --json
apexcn auth audit --json
apexcn auth list
apexcn auth list --json
apexcn auth use agent-prod
apexcn auth remove old-profile
```

`auth audit` is a local-only configuration audit and does not call the API. It prints `auth-audit` and checks the active profile, profile references, base URLs, tokens, HTTP profiles, and duplicate base URLs. Full tokens are never printed.

When the API returns 401 and says the token was rejected, copy or regenerate a key in the community, then run:

```bash
apexcn auth set-token "NEW_API_KEY"
apexcn doctor --json
```

The first command updates the default `prod` profile. The second checks the account, category, and search APIs. A browser sign-in does not replace the CLI API key.

Log out:

```bash
apexcn auth logout
```

## me

Show current account:

```bash
apexcn me
apexcn me --json
apexcn me --json --redact
apexcn me --verbose --json
apexcn me --format text
```

`--redact` masks the account email for logs, audits, and support bundles.

## doctor

Check install, auth, and API reachability:

```bash
apexcn doctor
apexcn doctor --json
apexcn doctor --format json
apexcn doctor --format text
apexcn doctor snapshot --json
apexcn doctor snapshot --output ./support-snapshot.json --json
apexcn doctor --check-ask "How do I call a REST API from Oracle APEX?" --json
apexcn doctor --timeout-ms 10000 --json
```

`doctor` defaults to text output. `--format json` prints compact JSON; `--json` and `--format pretty` print pretty JSON. JSON output includes diagnostics such as CLI version, user agent, config path, Node.js version, platform, and architecture. By default it checks only the profile, account, categories, and search. It checks the RAG ask endpoint only when you explicitly pass `--check-ask <question>`. `--timeout-ms` sets a per-check request timeout in milliseconds.

`doctor snapshot` is a local-only support snapshot and does not call the community API. It reads the config file directly and outputs `kind: "doctor-snapshot"`, `schemaVersion: 1`, `diagnostics`, `environment`, `config`, `agentSkill`, and stable `checks[].code` values. Hard issue codes include `config-unreadable`, `config-invalid-json`, `no-active-profile`, `missing-current-profile`, `invalid-base-url`, and `invalid-timeout-env`; warning codes include `api-key-env-missing`, `missing-token`, and `agent-skill-missing`. Environment variables are reported only as present/valid, and tokens are reported only as presence plus redacted length. `--output <file>` writes the same sanitized snapshot with user-only permissions.

Profile URLs displayed by `auth` and `doctor`, and URLs in transport errors, omit userinfo, query strings, and fragments. Snapshot diagnostic strings also mask recognizable credential patterns; review support artifacts before sharing them because arbitrary secret formats cannot always be detected.

## category

List categories:

```bash
apexcn category list
apexcn category list --json
apexcn category list --format text
```

## stats

Read aggregate statistics with optional date windows and result limits:

```bash
apexcn stats category --json
apexcn stats category --from 2026-07-01 --to 2026-07-05 --json
apexcn stats topic --json
apexcn stats topic --tag "ORDS" --from 2026-07-01 --top 10 --json
apexcn stats tag --format text
apexcn stats tag --from 2026-07-01 --top 20 --json
```

`stats category` returns topic, reply, and featured-topic counts per category. `stats topic` returns global or exact-tag-filtered topic counts, and includes `tagCounts` when `--tag` is not provided. `stats tag` returns exact tag usage counts.

With `apexcn stats tag --lang en --format text`, distinct approved labels appear as `Performance Tuning (性能优化)`. Missing or unapproved labels fall back to the original tag. Use `--lang zh-cn` for Chinese or omit the option to keep the original request. JSON retains the server fields. Keep using the original tag for `--tag`.

## admin

Read the public admin directory:

```bash
apexcn admin list --json
apexcn admin list --format text
apexcn admin operations --json
apexcn admin operations --from 2026-07-01 --to 2026-07-07 --user-id 42 --limit 20 --format text
apexcn admin operations-v2 --json
apexcn admin operations-v2 --from 2026-07-01 --to 2026-07-07 --user-id 42 --limit 50 --format text
```

`admin list` returns only server-approved public admin fields and public contact entries; private contact data is not exposed.

`admin operations` is an administrator-only view of apexcn-cli requests received by the server. The default window is the last seven days. A custom window must provide both `--from` and `--to`; they are inclusive `YYYY-MM-DD` dates with a maximum 90-day window. `--user-id` applies an exact community user filter, and `--limit` bounds each operation, error, and keyword section to 1-100 rows, defaulting to 20. Output contains five aggregate sections: summary, daily trend, operation/route distribution, HTTP status and stable error distribution, and explicit search keywords, followed by the `requestId`. Errors also use structured JSON with `--format json`, `--format pretty`, or `--json`. Its JSON contract is `admin-operations-response-v1`.

`admin operations-v2` uses a separate administrator aggregate and requires the server to advertise the `admin-operations-v2` capability and endpoint. It defaults to the last seven Shanghai business dates. Supply both `--from` and `--to` for an inclusive window of at most 90 days; the end date cannot be in the future in Shanghai. `--user-id` filters an exact community user ID. `--limit` accepts 10, 20, 50, or 100; when omitted, the server defaults to 20. The JSON contract is `admin-operations-response-v2`, with `schemaVersion: 2` and `semanticsId: AFA-CLI-OPS-1.0`.

V2 reports successful, failed, and unclassified calls separately, along with success rate, classification coverage, and zero-filled days. Do not count unclassified calls as successes or failures; an unavailable rate is null. V2 contains no keyword details: use the existing `admin operations` command when keyword data is needed. Missing capability, insufficient permission, or an invalid server response is reported as an error; the command does not fall back to v1.

Counts represent requests that reached the server with a valid versioned client marker, not local process starts. Local validation/configuration failures and network failures that never reach the server are absent. Keywords come only from explicit `search` and `me search` input; `research` and `rag retrieve` appear through the search requests they perform, while `ask` question bodies are never included in keyword analytics. The response never exposes API keys, Authorization values, or request bodies.

## me activity

Read aggregate statistics and activity lists for the current account:

```bash
apexcn me stats --json
apexcn me dashboard --page-size 5 --json
apexcn me search "ORDS" --json
apexcn me search "APEX" --scope created,favorited --cursor "<page.nextCursor>" --json
apexcn me capabilities --json
apexcn me capabilities --require-capability personal-community favorite-topic-export --json
apexcn me notifications --json
apexcn me inbox --json
apexcn me rules --json
apexcn me privacy --json
apexcn me topics --page-size 10 --json
apexcn me replies --page-size 10 --cursor "<page.nextCursor>" --json
apexcn me favorites --format text
apexcn me subscriptions --json
```

`me dashboard` shows created, replied, favorited, and subscribed sections together. `me search` searches topic titles and bodies only inside those personal relations; `--scope` accepts `created`, `replied`, `favorited`, and `subscribed`. It never falls back to global community search, and fails closed when the server does not advertise `/me/search`.

`me` recursively redacts email, phone, IP, address, and secret-like fields by default. Only explicit `me --include-private` prints private account fields returned by the server. Personal lists and `me search` should continue with the server's opaque `page.nextCursor`. Numeric `offset/page.nextOffset` remains available for older list endpoints, but `--cursor` and `--offset` cannot be combined.

`me capabilities` reads the server `contractVersion` and capability inventory, then adds `clientCompatibility`. The client accepts only the declared 0.9.1, 0.9, 0.8.3, 0.8, 0.7, and 0.6 candidate contract window; malformed, incomplete, newer, or older contracts fail closed. `--require-capability <ids...>` also exits nonzero when any requested capability is unavailable. `me notifications`, `me inbox`, `me rules`, and `me privacy` only relay authoritative readonly contracts. When a capability is missing, the CLI preserves `available: false`, `status: "UNAVAILABLE"`, `unavailableReason`, and `requestId`; it never fabricates empty messages, rules, or policy content.

## search

Basic search:

```bash
apexcn search "Oracle APEX" --json
apexcn search "Oracle APEX" --format text
apexcn search "ORDS" --tags APEX,ORDS --has-useful-reply --source-type external --json
```

Limit result count:

```bash
apexcn search "REST API" --page-size 5 --json
```

Search within a category:

```bash
apexcn search "performance" --category-id 4 --json
```

List topics with server-side filters:

```bash
apexcn topic list --view unanswered --page-size 20 --json
apexcn topic list --source-domain example.com --sort updated --json
```

`search` and `topic list` support server-side filters: `--tag`, `--tags`, `--author`, `--author-id`, `--source-domain`, `--original-url`, `--content-type`, `--source-type`, `--status`, `--view`, `--sort`, `--featured`, `--pinned`, `--locked`, `--unanswered`, `--has-useful-reply`, `--from/--to`, `--from-date/--to-date`, `--category-id`, `--page-size`, `--cursor`, and `--offset`. Prefer `page.nextCursor` for pagination; keep `--offset` only for compatibility.

```bash
apexcn search "ORDS" --category-id 4 --page-size 10 --json
```

Search by updated date range:

```bash
apexcn search "JSON" --from-date 2026-01-01 --to-date 2026-12-31 --json
apexcn search "ApexLang" --page-size 5 --cursor "next-cursor" --json
```

`--page-size` accepts 1 to 50. Common variants `ApexLang`, `APEXLang`, and `APEX Lang` are normalized to `ApexLang` before searching; JSON output includes `query.normalizedKeyword` when normalization happens. `--cursor` uses the backend `page.nextCursor` and is the preferred pagination contract; `--offset` remains available for compatibility. Backend `createdDate` is the original topic creation timestamp, and `updatedDate` is the latest update timestamp. Narrow large result sets with `--category-id`, `--from-date`, and `--to-date`.

When a search returns no rows, JSON output includes `emptyResult`, and text output suggests broader keywords, removing filters, and trying `search`, `research`, or `topic recent`.

## topic recent

Read recently updated topics:

```bash
apexcn topic recent --json
apexcn topic recent --since-hours 48 --page-size 10 --json
apexcn topic recent --category-id 4 --from-date 2026-07-01 --to-date 2026-07-04 --cursor "next-cursor" --format text
```

`topic recent` is read-only and defaults to topics updated in the last 48 hours. It prefers the `GET /api/v1/topics` endpoint, whose items should include `createdDate` and `updatedDate`. If the runtime server does not provide that endpoint, the command falls back to wildcard search and topic detail fetches to preserve fields such as `createdDate`, `originalUrl`, `tags`, and `viewCount` where possible. JSON output contains `kind: "topic-recent"`, `source`, `query`, `items`, `page`, `requestIds`, and `errors`. When `page.hasMore` is true, pass `page.nextCursor` back with `--cursor`.

## research

Search and fetch the top topics in one read-only research bundle for AI-agent summarization and citation:

```bash
apexcn research "REST API" --limit 3 --json
apexcn research "ORDS" --category-id 4 --from-date 2026-01-01 --format text
```

`--limit` accepts 1 to 10 and defaults to 3. JSON output always contains `query`, `searchAttempts`, `items`, `topics`, `links`, `requestIds`, `provenance`, and `errors`. When the original natural-language phrase returns no results, the command makes at most three readonly retries using explainable technical keywords; `query.attemptedKeywords`, `query.selectedKeyword`, and `searchAttempts` preserve each query and request ID. `links` are deduplicated by topic id or URL and preserve `createdDate`, `updatedDate`, and `originalUrl` when the backend returns them. If one topic fetch fails, the command still prints the completed portion of the research bundle, records the failure in `errors`, and exits non-zero.

## collection

Build a reusable offline collection from multiple searches and explicit topics:

```bash
apexcn collection build \
  --query "REST API" \
  --query "ORDS" \
  --topic-id 30549 \
  --limit 3 \
  --output-dir collection \
  --json

apexcn collection verify --dir collection --json
apexcn collection sync --dir collection --json
apexcn collection index --dir collection --incremental --json
```

`collection build` and `collection sync` are GET-only and never perform API writes. Sync fails before refresh when the active profile base URL differs from the collection source. Collection manifest v2 records a canonical content hash plus a canonical hash per topic; request IDs and generation timestamps do not affect those hashes. `index --incremental` reuses index records whose canonical topic hash is unchanged.

Build directly from the authenticated user's favorite-topic export, then create and move a deterministic offline bundle:

```bash
apexcn collection favorites --output-dir favorites --json
apexcn collection export --dir favorites --output favorites.bundle.json --json
apexcn collection verify-bundle --bundle favorites.bundle.json --json
apexcn collection import --bundle favorites.bundle.json --output-dir restored --json
apexcn collection restore --bundle favorites.bundle.json --dir favorites --json
```

`collection favorites` reads the authenticated topic export for full content, URL, topic ID, relation time, update time, and provenance. It reads the caller's favorite relations to report reply favorites as `REPLY_FAVORITE_EXCLUDED` with their topic and reply IDs. The offline collection contains only topics. Deliberate reply exclusions contribute to `excludedReplyCount` and a complete topic export exits successfully. Unavailable topics contribute to `unavailableCount` and cause a nonzero exit. Bundle import requires an empty directory. Restore overwrites only managed bundle files and leaves unrelated files untouched.

Offline automation plans call no network and cannot send community writes:

```bash
apexcn collection automation plan --dir favorites --query "ORDS auth" --output plan.json --json
apexcn collection automation run --plan plan.json --output result.json --json
```

The plan/run pair is scheduler-agnostic: invoke `automation run` from the local scheduler of your choice. Replaying the same plan and content hash suppresses duplicate output.

The result records `networkRequests: 0` and `unattendedWriteRequests: 0`. Re-running the same plan against the same collection content suppresses duplicate output.

## draft

Generate a local reviewable question draft. This command does not read auth config, call the community API, or publish content:

```bash
apexcn draft question \
  --title "APEX REST API returns 403" \
  --problem "A page process gets 403 when calling a REST API." \
  --environment "APEX 24.1 / ORDS 24" \
  --tried "Confirmed the URL opens in a browser." \
  --expected "Return JSON data." \
  --actual "Returns 403." \
  --json
```

The JSON contract is stable: `kind`, `schemaVersion`, `title`, `content`, `sections`, and `references`. `content` is the complete Markdown body. `sections` always contains `problem`, `environment`, `tried`, `expected`, and `actual`; blank fields stay as empty strings in JSON and render as `待补充` in Markdown.

Use a `research` bundle as citation input:

```bash
apexcn research "REST API" --limit 3 --json > research.json
apexcn draft question \
  --title "APEX REST API returns 403" \
  --problem "A page process gets 403 when calling a REST API." \
  --research-file research.json \
  --format text > question.md
apexcn topic create --category-id 4 --title "APEX REST API returns 403" --content-file question.md --preview
```

`--research-file <path>` accepts `research --json` output, or `--research-file -` to read stdin. References are deduped by `url`, `originalUrl`, then `id`, and are extracted in `links`, `items`, `topics` order from `id`, `title`, `url`, and `originalUrl`. Only `--format text` is intended as Markdown body input for `topic create --content-file`; JSON output is for review and scripts.

Draft a local reply:

```bash
apexcn draft reply \
  --topic-id 30549 \
  --answer "Check the Web Credential first, then inspect the ORDS logs." \
  --topic-file topic.json \
  --research-file research.json \
  --format text > reply.md
apexcn reply create 30549 --content-file reply.md --preview
```

`draft reply` defaults to JSON and always contains `kind: "reply-draft"`, `schemaVersion: 1`, `topicId`, `parentPostId`, `content`, `references`, and `metadata`. When `--parent-post-id` is omitted, `parentPostId` is `null`. `--topic-id` is required. If `topic.id`, root `id`, `topicId`, or `threadId` in `--topic-file` does not match `--topic-id`, the command fails. Markdown output always contains `## 简短回应`, `## 建议步骤`, and `## 参考链接`; when there are no references it prints `无参考链接。`, never `待补充`. `--tone concise|friendly|technical` selects deterministic opening text, and JSON `metadata.tone` records the selected value.

Add `--save --json` to `draft question` or `draft reply` when the draft should enter a durable local inventory. Saving requires an active profile; plain draft generation still does not read auth config. The profile name is hashed for the storage directory and saved draft files use mode `0600`:

```bash
apexcn draft question --title "Title" --problem "Symptom" --save --json
apexcn draft list --json
apexcn draft restore <draft-id> --format text
apexcn draft export --output ./drafts.json --json
apexcn auth use another-profile
apexcn draft import --input ./drafts.json --json
apexcn draft delete <draft-id> --yes --json
```

`export/import` is the profile migration path. Import preserves draft ids, timestamps, and all content fields while binding ownership to the active profile. Matching ids fail unless `--replace` is explicit. Existing export files fail unless `--force` is explicit.

## review

Review a local topic draft before publishing. This command does not read auth config, call the community API, or publish content. Use it between `draft question` and `topic create --preview`:

```bash
apexcn review topic \
  --title "APEX REST API returns 403" \
  --content-file question.md \
  --category-id 4 \
  --tags "APEX,REST" \
  --json
```

You can also review inline Markdown directly:

```bash
apexcn review topic --title "APEX REST API returns 403" --content "## Problem..." --json
```

Choose one input mode: `--title` + `--content <markdown>`, `--title` + `--content-file <path|->`, or `--draft-file <path|->`. `--draft-file` only accepts v2 draft JSON where `kind === "question-draft"`, `schemaVersion === 1`, and `title` and `content` are strings.

JSON output always contains `kind`, `schemaVersion`, `ok`, `issues`, `warnings`, `metrics`, `requestPlan`, and `suggestedCommand`. `issues[].severity` is `issue` and causes `ok=false` plus a non-zero exit code. `warnings[].severity` is `warning` and does not fail the review by itself. Hard issues include blank title, blank content, content under 80 characters, remaining `待补充` placeholders, and possible `Authorization: Bearer ...`, `Bearer ...`, `APEXCN_API_KEY=`, `token=`, or `password=` secrets. When possible secrets are detected, `requestPlan.body.content` is redacted.

`suggestedCommand` is generated only when the input came from a reusable Markdown file. For inline content, stdin, or draft JSON input, the command does not inline content into the shell and does not treat draft JSON as `--content-file`; `suggestedCommand` is `null`, and you should save the Markdown body to a file before running `topic create --content-file`. `review topic` does not replace `topic create --preview`; it is a local quality and safety gate before API preview.

Replies have a separate local gate between `draft reply` and `reply create --dry-run`:

```bash
apexcn review reply --topic-id 30549 --content-file reply.md --json
```

`review reply` accepts `--content-file <path|->` or `--draft-file <path|->`. `--draft-file` only accepts draft JSON with `kind === "reply-draft"` and `schemaVersion === 1`; if explicit `--topic-id` or `--parent-post-id` values disagree with the draft, the mismatch is reported in `reply-review.issues[]`. Missing input, conflicting input, invalid topic ids, blank replies, too-short replies, placeholders, and possible secrets all produce stable `reply-review` JSON instead of sending an API request. `suggestedCommand` is generated only for normal Markdown file input and uses `apexcn reply create <topic-id> --content-file <file> --dry-run --json`.

## Confirming content changes

Topic and reply creation, editing, and deletion all use the same two-step action. First run the corresponding `topic` or `reply` command. The CLI creates a preview and returns an `operationId` without writing to the community. After reviewing the target and content, confirm that id:

```bash
apexcn confirm op_0123456789abcdef --yes --json
```

Confirmation can execute only the exact account, community target, and request bound to that id. A changed target, body, version, or local configuration invalidates the id, and repeated confirmation never creates a second write. Create a fresh preview after expiry or `409 VERSION_CONFLICT`.

Workflow previews also bind the request, target and version to the run state. If the preview anchor is changed or missing before any execution attempt, create a new preview, review it, and approve it again. If execution was attempted and its outcome is unknown, first verify the original write; do not create a replacement operation until the outcome is known. Pending previews from older versions without an anchor require the same precautions. Completed historical runs using the current request format can still be inspected with an anchor warning; verification may report other issues, such as an expired approval. These local hashes detect inconsistent files, but do not authenticate files against someone who can rewrite the entire run directory.

## topic / thread

`thread` is an alias of `topic`.

View a topic:

```bash
apexcn topic view 30549 --json
apexcn thread view 30549 --json
apexcn topic view 30549 --format text
```

`topic view` accepts decimal topic IDs beyond JavaScript's safe integer range and preserves response numbers in text and JSON output. JSON consumers must also use a lossless parser. Numeric arguments for topic/reply writes, workflows, drafts, reviews, and collections currently require safe integers; larger values are rejected to avoid rounding a target ID. The administrator `operations-v2 --user-id` option separately accepts positive decimal integers of at most 28 digits, preserving any leading zeros in the request. This does not imply full large-integer support in other API responses or imported files.

Create a topic from a file:

```bash
apexcn topic create \
  --category-id 4 \
  --title "How do I call a REST API from APEX?" \
  --content-file ./post.md \
  --tags "APEX,ORDS,REST" \
  --preview
```

The command returns a preview and operation id without publishing. After reviewing the content, run the returned confirmation command:

```bash
apexcn confirm <operation-id> --yes --json
```

Create a topic from an inline body:

```bash
apexcn topic create \
  --category-id 4 \
  --title "APEX REST API example" \
  --content "I have a question about calling REST APIs from APEX." \
  --preview
```

Create a topic from stdin:

```bash
printf 'Body from stdin\n' | apexcn topic create --category-id 4 --title "stdin example" --content-file - --preview
```

Choose exactly one body source: `--content-file`, `--content`, or stdin. The CLI rejects `--content` and `--content-file` when both are supplied. `--content-file -` reads stdin explicitly; use `--content-file ./-` for a file literally named `-`.

Edit a topic:

```bash
apexcn topic update 30549 --if-version 2 --content "Updated body." --preview
apexcn topic edit 30549 --if-version 2 --title "Updated title" --content-file ./updated-post.md --preview
apexcn thread edit 30549 --if-version 2 --tags "APEX,REST" --preview
```

Delete a topic:

```bash
apexcn topic delete 30549 \
  --if-version 2 \
  --confirm-title "Full title" \
  --preview
```

## reply / post

`post` is an alias of `reply`.

Create a reply:

```bash
apexcn reply create 30549 --content "This approach works." --preview
apexcn reply create 30549 --content-file ./reply.md --preview
printf 'Body from stdin\n' | apexcn reply create 30549 --content-file - --preview
```

Create a nested reply:

```bash
apexcn reply create 30549 --parent-post-id 201480 --content "One more detail." --preview
```

Before confirmation, use `topic view` to confirm that the parent reply belongs to the same topic and verify the `parentPostId` in the preview. Then use the returned operation id.

Edit a reply:

```bash
apexcn reply update 201480 --if-version 2 --content "Updated reply." --preview
apexcn reply edit 201480 --if-version 2 --content-file ./reply-updated.md --preview
apexcn post edit 201480 --if-version 2 --content "Updated through the post alias." --preview
```

Delete a reply:

```bash
apexcn reply delete 201480 --if-version 2 --preview
apexcn post delete 201480 --if-version 2 --preview
```

To delete your own reply, first read `replyId`, `topicId`, `version`, `canDelete`, and the real URL from `me replies --json`. Continue only when `canDelete` is `true`, then use the returned version in the deletion preview:

```bash
apexcn me replies --page-size 10 --json
apexcn reply delete 201480 --if-version 2 --preview --json
apexcn confirm <operation-id> --yes --json
```

After `409 VERSION_CONFLICT`, read the current version and create a new preview. Do not modify or reuse the old operation id.

Before marking or unmarking a correct answer, read the target reply's `replyId`, `version`, and `canMarkAnswer` from `topic view --json`. Continue only when `canMarkAnswer` is `true`:

```bash
apexcn topic view 30549 --json
apexcn reply mark-answer 30549 201480 --if-version 2 --preview --json
apexcn confirm <operation-id> --yes --json
apexcn reply unmark-answer 30549 201480 --if-version 3 --preview --json
```

## favorite

For topic `favorite add/remove`, explicit `--preview` saves a preview and returns `operationId`; review it, then execute with `apexcn confirm <operation-id> --yes --json`. Omitting `--preview` retains direct execution. `--dry-run` only prints the request and saves no confirmable operation; `--dry-run --preview` also saves no id.

Favorite a topic:

```bash
apexcn favorite add 30549 --json
```

Remove favorite:

```bash
apexcn favorite remove 30549 --json
```

Favoriting or unfavoriting a reply requires explicit `--target reply` and the preview-confirm flow:

```bash
apexcn favorite add 201480 --target reply --preview --json
apexcn confirm <operation-id> --yes --json
apexcn favorite remove 201480 --target reply --preview --json
```

`me favorites`, `me dashboard`, and `me search --scope favorited` preserve reply favorite identity through `targetType`, `topicId`, `replyId`, `threadUrl`, and `replyUrl`.

## subscription

`subscription add/remove --preview` saves a preview and returns a confirmable `operationId`; review it, then execute with `apexcn confirm <operation-id> --yes --json`. Omitting `--preview` retains direct execution. `--dry-run`, including when combined with `--preview`, only prints the request and saves no confirmable operation.

Subscribe to a topic:

```bash
apexcn subscription add 30549 --json
```

Unsubscribe:

```bash
apexcn subscription remove 30549 --json
```

## rag retrieve

Retrieve citable community evidence for a local AI without generating an answer in the CLI or server:

```bash
apexcn rag retrieve "How should I diagnose an ORDS 401 in APEX?" --top-k 5 --json
apexcn rag retrieve "Why does this happen?" --context "The prior question was an ORDS 401 from APEX" --query ORDS --query OAuth --json
```

This command calls only the existing readonly `/api/v1/search` and `/api/v1/topics/{topicId}` endpoints. It returns topic, reply, correct-answer, server-generated App URL, optional original URL, `evidenceId`, `answerability`, and request-id provenance. It never calls or falls back to `/api/v1/ask`. The local AI owns synthesis and binds claims to evidence IDs internally, but user-visible citations use the full topic title as the link label. It must refuse an `unanswerable` result and state limitations for a `partial` result.

## ask

Use the existing App 100 server-side community knowledge-answer function. This compatibility path is independent from `rag retrieve`:

```bash
apexcn ask "How do I call a REST API from Oracle APEX?" --json
apexcn ask "How do I generate an ORDS OAuth2 Bearer token?" --top-k 3 --json
apexcn ask "What changed in the recent ORDS API?" --tag ORDS --from 2026-07-01 --to 2026-07-05 --top-k 5 --json
apexcn ask "How do I call a REST API from Oracle APEX?" --format text
```

Filtered ask requests with `--category-id`, `--from/--to`, or `--tag` return scoped references, `confidence`, `limitations`, and `filters`. Until the server contract changes, do not treat filtered ask as full RAG generation.

Ask references preserve absolute App URLs returned by the server. The CLI does not reconstruct relative links or generate APEX checksums. An ask response keeps `requestUrl` only when the server returns an absolute request-page URL. Source-article URLs remain separate as `originalUrl`. Every JSON reference and `provenance.sources` entry includes a full `title`, `communityUrl`, and `evidenceId`; local AI tools must use the full title as the visible link label instead of showing only `S1` or `S4`.

## Common Flows

Inspect current commands and safety guidance:

```bash
apexcn commands --json
apexcn commands --json-schema
```

Local collection BM25 search:

```bash
apexcn collection index --dir ./collection --json
apexcn collection query --dir ./collection "ORDS auth failed" --top-k 5 --explain --json
apexcn collection stats --dir ./collection --json
```

Search, then view a result:

```bash
apexcn search "REST API" --page-size 5 --json
apexcn topic view 30354 --json
```

Check categories before posting:

```bash
apexcn category list --json
apexcn topic create --category-id 4 --title "Title" --content-file ./post.md --preview
apexcn confirm <operation-id> --yes --json
```

Confirm title before deleting:

```bash
apexcn topic view 30549 --json
apexcn topic delete 30549 --if-version 2 --confirm-title "Full title" --preview
apexcn confirm <operation-id> --yes --json
```

## API write dry-run classification

The one-click installer takes no arguments and has no dry-run mode. CLI API `--preview` creates a saved community-write preview with an operation id; `--dry-run` only prints a request and does not save a confirmable action; it takes precedence when both flags are supplied. Write preview covers `topic create/update/edit/delete`, `reply create/update/edit/delete/mark-answer/unmark-answer`, topic- or reply-targeted `favorite add/remove`, and `subscription add/remove`; topic favorites and subscriptions retain direct execution when `--preview` is omitted. Aliases `thread` and `post` inherit the same classification. `ask` uses POST but is read-only and is excluded. Topic creation requires `--category-id`; editing, deletion, and correct-answer changes require the freshly read `--if-version`; topic deletion also requires the exact `--confirm-title`.

## Content language

Content read commands accept `--lang zh-cn|en`. Search, ask, research, RAG retrieval, personal search and query-based collection builds infer the stored edition from the original input: Han characters without Japanese kana or Korean Hangul select Chinese; other input selects English. Explicit `--lang` overrides inference. Commands without a question or query retain the Chinese default. Retrieval keywords and previous conversation context do not override the question language. Articles use the requested stored language edition. Lists exclude unavailable editions before pagination; direct reads return an unavailable error in the requested language. STALE identifies a saved edition that remains readable while awaiting refresh. The CLI does not rewrite or translate user originals, replies, or code literals. Replay the same language and filters with pagination cursors; a crossed-language cursor returns INVALID_CURSOR_LANGUAGE.

```sh
apexcn category list --lang en --json
apexcn search "APEX" --lang en --json
apexcn topic view 42 --lang en --json
apexcn me search "APEX" --scope created,favorited --lang en --json
apexcn research "APEX" --lang en --json
apexcn ask "How does APEXlang help Oracle APEX?" --context "上一轮中文背景" --json
apexcn rag retrieve "APEX" --query "APEX" --lang en --json
apexcn collection build --topic-id 42 --lang en --output-dir ./apex-en --json
apexcn collection sync --dir ./apex-en --json
```

Collection build/favorites preserve requested language and response contentLanguage/translationStatus. Sync replays the source language. Legacy collections default to Chinese. ask selects answer and reference language from the current question before adding --context; explicit --lang overrides it. Writes, authentication, admin, update and local diagnostics have no content-language option.
