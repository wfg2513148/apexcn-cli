---
name: apexcn-cli
description: Use when the user refers to oracleapex.cn, APEX 中文社区/APEX Chinese Community, asks to search/summarize/inspect/RAG/publish community content, or asks an Oracle APEX troubleshooting/how-to question that can benefit from community references. Do not use for unrelated generic Chinese/community/forum mentions.
---

# apexcn-cli

Use this skill when a user asks an AI agent to search, ask RAG questions, publish, edit, delete, favorite, subscribe, or inspect APEX Chinese Community content through `apexcn-cli`.

## Trigger Keywords

Use this skill for natural requests mentioning:

- oracleapex.cn, APEX中文社区, APEX 中文社区, Oracle APEX 中文社区, APEX Chinese Community
- APEX 社区 or APEX社区 when paired with actions like 搜索, 查找, 总结, 查看, 发帖, 回帖, 编辑, 删除, 收藏, 标记正确答案, or 订阅
- 在 APEX 中文社区搜索, 搜一下 APEX 中文社区, 查 oracleapex.cn, 总结 APEX 中文社区帖子
- 发布到 APEX 中文社区, 在 oracleapex.cn 发帖, 在 oracleapex.cn 回帖, 查看社区帖子 ID
- APEX 中文社区 RAG, 问一下 APEX 中文社区知识库
- 个人看板, 我的个人看板, 我的看板, 个人工作台
- 我创建的, 我发布的, 我回复的, 我收藏的, 我的收藏, 我订阅的, 我的订阅
- 在我的个人看板搜索, 从我的看板查, 只查我创建的, 只查我回复的, 只查我收藏的, 只查我订阅的
- 正确答案, 标记答案, 取消正确答案, 收藏回复, 收藏留言, 取消收藏回复, 取消收藏留言
- Natural Oracle APEX troubleshooting or how-to questions such as APEX 页面报错、ORDS 401、Interactive Grid 保存失败、授权方案配置、REST API 调用, especially from users who may not know to mention the community explicitly
- `apexcn search`, `apexcn rag retrieve`, `apexcn ask`, `apexcn topic`, `apexcn reply`

Do not use this skill for:

- generic mentions of 中文社区, community, forum, 社区帖子, or RAG without APEX Chinese Community or oracleapex.cn context
- Oracle APEX questions where the user explicitly asks for official documentation only or asks not to use community knowledge

## Updating the CLI

When the user asks to upgrade apexcn-cli, run `apexcn update`. It downloads the official GitHub release, verifies the package, keeps a rollback backup, and preserves authentication configuration. No API key is needed. This is a local installation change, not a community API call; do not run it as part of an unrelated read-only task. Source checkouts and older versions without this command must use the official installer at https://github.com/wfg2513148/apexcn-cli first. Report nonzero exit status as failure, not success.

## Intent Router

Read `intent-routes.json` from this skill directory before choosing commands. It is the versioned routing catalog for common novice requests. Every referenced path must exist in `apexcn commands --json`; do not invent a command when no route matches.

- **Local-only routes:** run the listed draft, review, or diagnostic command directly. Do not require auth, account, capability, or API probes.
- **Remote read routes:** run only the route's `preflightCommands`. Public search, recent content, research, and community RAG do not need a broad account preflight; authenticated personal routes use the targeted auth checks in the catalog.
- **Remote write routes:** run the route's ownership/version/capability preflights, create a preview with its `mutationCommand`, show the preview to the user, and run `confirm` only after explicit approval.

When several routes appear relevant, prefer the narrowest route matching the user's requested data scope. For example, “在我的收藏里搜索” uses `me search`, not global `search`.

## Before Acting

Confirm the `apexcn` command is available only when the current environment has not already established it:

```bash
apexcn --help
```

Run auth checks only when the selected route lists them. Never expose secrets:

不要输出完整 API key。Do not output the full API key. If auth is missing and `APEXCN_API_KEY` is available, configure it:

```bash
apexcn auth set-token \
  --token-env APEXCN_API_KEY
```

This stores only the environment variable name. Pass both `--token-env` and `--token` only when a file fallback is intentionally required.
Never pass an API key to `install-agent.sh` or `install-agent.ps1`. Installation and authentication are separate operations; install first, then configure the environment-variable name with `auth set-token`.

For a human who explicitly chooses the simplest file-backed setup, `apexcn auth set-token "YOUR_API_KEY"` configures the default `prod` profile; ordinary alphanumeric keys work without quotes. The user should run this in their own shell because command-line secrets may remain in shell history or appear briefly in process listings. Never echo, log, or reconstruct the supplied key.

## Agent Rules

- Pass `--json` for machine-readability by default. Exception: use `apexcn draft question --format text` when generating Markdown content for `topic create --content-file`.
- For natural Oracle APEX troubleshooting/how-to questions, use `apexcn rag retrieve "<question>" --top-k 5 --json` even when the user does not explicitly say "APEX 中文社区". The command retrieves community evidence; the local AI owns synthesis. Bind material claims to `evidenceId` values internally, but make each user-visible citation a Markdown link whose label is the evidence's full `title` and whose target is `communityUrl`; never show a bare `S1`, `S4`, or other evidence id as the visible label.
- When `apexcn ask` is explicitly requested, apply the same visible-citation rule to its `sources` and `provenance.sources`: use each full `title` as the link label, `communityUrl` as the target, and keep `evidenceId` only as the machine-verifiable identifier.
- `rag retrieve` must remain isolated from the existing App 100 RAG path: it uses only community search and topic-detail reads and must never fall back to `apexcn ask`. Use `apexcn ask` only when the user explicitly requests the community's existing server-side knowledge-answer function or when diagnosing that endpoint.
- Use `apexcn guide learning|compatibility|deployment|security|performance --json` when a new user asks for a curated task path instead of a list of search results. Treat these local guides as checklists, not Oracle support statements; compatibility and deployment conclusions still require official documentation and target-environment verification.
- Maintain conversation context in the agent. When the user asks a short follow-up such as "那第一步呢？", "具体怎么做？", "为什么？", or "这个报错怎么排？", pass the previous question/topic and key constraints to `rag retrieve` with `--context "<previous question/topic and constraints>"`; do not retrieve using only the short follow-up.
- If there is no reliable previous context for a short follow-up, ask the user for the missing topic or surface the CLI `needsContext` fallback. Do not silently answer the short follow-up as an unrelated standalone question.
- `apexcn draft question` is local-only and does not require auth preflight when you are only drafting content; run auth checks before API reads or writes.
- Use `apexcn draft reply --format text` to prepare a local Markdown reply before `reply create --content-file`.
- Use `apexcn review topic` before `topic create --preview` when you have a local Markdown draft or question-draft JSON. It is local-only, detects placeholders and possible secrets, and never publishes.
- Use `apexcn review reply` before `reply create --dry-run` when you have a local Markdown reply or reply-draft JSON. It is local-only, validates topic/parent ids, detects weak replies and possible secrets, and never publishes.
- To reply to an existing reply, first read `apexcn topic view <topic-id> --json` and identify the target reply's `replyId` and matching `topicId`. Preserve that target through draft, review, and execution with `--parent-post-id <reply-id>`; the final confirmed request must contain the same `parentPostId`.
- To mark or unmark a correct answer, first read `apexcn topic view <topic-id> --json` and use the exact reply `replyId` and `version`. Continue only when that reply reports `canMarkAnswer: true`. Create a preview with `apexcn reply mark-answer|unmark-answer <topic-id> <reply-id> --if-version <version> --preview --json`, then confirm its returned operation id.
- To favorite or unfavorite a reply, preserve the reply identity from `topic view` or `me favorites` and create a preview with `apexcn favorite add|remove <reply-id> --target reply --preview --json`. Confirm only the returned operation id. Topic favorites keep their existing direct command behavior when `--preview` is omitted. Explicit `--preview` saves an operation id for confirmation.
- To edit or delete the authenticated account's content, start with `apexcn me topics --json` or `apexcn me replies --json`. Continue only when `canEdit` or `canDelete` is `true`, and bind the returned `version` into `--if-version`. Never infer ownership from a remembered id or URL.
- Topic `favorite add/remove` and `subscription add/remove` must use explicit `--preview` for a saved, confirmable `operationId`; without it, these commands execute directly. `--dry-run` saves no operation, even when combined with `--preview`.
- Topic and reply write commands create a preview and return `operationId`; they do not publish immediately. Show the title/body/target or deletion object to the user, then execute only after explicit confirmation with `apexcn confirm <operationId> --yes --json`.
- Never invent, copy, or edit an operation id. Use only the id returned by the current preview. If confirmation reports expiry, target mismatch, version conflict, or hash mismatch, read the current object and create a new preview.
- Do not ask ordinary users to manage local state files or internal compatibility commands. The business commands and operation id are the complete public write path.
- Use `apexcn collection build --query <keyword> --topic-id <id> --output-dir <dir> --json` when the user needs a reusable offline knowledge collection from multiple searches or explicit topics.
- Use `apexcn collection verify --dir <dir> --json` before relying on a saved collection in an automated task.
- Use `apexcn collection index --dir <dir> --json` after building a collection when the user wants offline local search.
- Use `apexcn collection query --dir <dir> "<query>" --json` when answering from an existing offline collection without network access.
- For a board by name, use `apexcn category list --lang <lang> --json` first and pass the current ID to `apexcn topic list --category-id <id> --lang <lang> --json`. Do not hard-code board IDs or use the retired board names. The website provides related reading and the developer guide chapter list. Open the returned topic link unchanged for those features. Do not claim board order is chapter order or recommendation rank.
- For bilingual tag statistics, use `apexcn stats tag --lang en --json` or `--lang zh-cn`. Display an approved translation alongside its original tag. Pass the original tag to `--tag`, even when the label is translated.
- Use `apexcn stats category --json`, `apexcn stats topic --json`, and `apexcn stats tag --json` when the user asks for aggregate community, category, topic, or tag counts. Add `--from/--to` and `--top` when the user asks for a date window or top tag/topic list.
- Use `apexcn admin list --json` when the user asks who administers the community; only report public fields returned by the API.
- Use `apexcn auth audit --json` and `apexcn me capabilities --require-capability admin-operations --json` before `apexcn admin operations` when an administrator asks about apexcn-cli usage, failures, or search keyword trends. Apply `--from` and `--to` together for a custom inclusive window of at most 90 days, plus exact `--user-id` and bounded `--limit` as requested. Treat results as cooperative server-received request attribution, not unforgeable process telemetry; never claim that local validation or pre-server network failures are included, and never infer ask question text from keyword aggregates.
- Use `apexcn admin operations-v2 --json` when an administrator asks for v2 success rates, classification coverage, unclassified calls, or zero-filled Shanghai business dates. Its command checks `admin-operations-v2` availability and fails closed; do not substitute v1 when it is unavailable. Supply both dates for a window of at most 90 days, and use only 10, 20, 50, or 100 for `--limit`. V2 contains no keywords: use `admin operations` when keyword trends are requested, preserving the v1/v2 distinction.
- Use `apexcn me stats --json`, `apexcn me topics --json`, `apexcn me replies --json`, `apexcn me favorites --json`, or `apexcn me subscriptions --json` when the user asks about their own activity.
- Use `apexcn me dashboard --json` when the user asks for “个人看板”, “我的看板”, or a combined view of content they created, replied to, favorited, and subscribed to.
- Use `apexcn me search "<keyword>" --json` when the user asks to search within their personal dashboard. Map “我创建的” to `--scope created`, “我回复的” to `--scope replied`, “我收藏的” to `--scope favorited`, and “我订阅的” to `--scope subscribed`; combine scopes as one comma-separated value.
- Personal favorites can contain both topics and replies. Preserve `targetType`, `topicId`, `replyId`, `threadUrl`, and `replyUrl`; never pass a reply id to a topic command.
- `apexcn collection favorites` is topic-only compatibility behavior. It reports reply favorites as `REPLY_FAVORITE_EXCLUDED`; do not reinterpret those reply ids as topic ids or claim that reply favorites were added to the offline collection.
- Personal-dashboard searches must use `me search`. Never substitute global `search`, `ask`, local crawling, or client-side filtering when `/me/search` is unavailable; report the unavailable capability instead.
- Use `apexcn topic list --view unanswered --json`, `apexcn topic list --view popular --json`, `apexcn topic list --source-domain <domain> --json`, or equivalent server-side filters when the user asks for triage, source audit, imported articles, unanswered topics, hot/popular topics, pinned/featured/locked topics, or useful-answer topics.
- Use `apexcn topic recent --since-hours 48 --json` when the user asks for recently updated or latest community posts. If `page.hasMore` is true and `page.nextCursor` is present, pass it back with `--cursor` to continue.
- Use `apexcn search "<keyword>" --tag <tag> --source-type <type> --json` when the user asks for filtered search. Prefer server-side filters such as `--tag`, `--tags`, `--author`, `--author-id`, `--source-domain`, `--original-url`, `--content-type`, `--source-type`, `--status`, `--view`, `--sort`, `--featured`, `--pinned`, `--locked`, `--unanswered`, and `--has-useful-reply`; do not crawl pages and filter client-side when the server supports the filter.
- Use `apexcn search "<keyword>" --cursor <page.nextCursor> --json` when continuing a paginated search result. Prefer cursor pagination over `--offset`; keep `--offset` only for compatibility.
- Use `apexcn research "<natural-language query>" --limit 5 --json` when the user needs a citable bundle rather than a result list. If the original phrase is too narrow, inspect `query.attemptedKeywords`, `query.selectedKeyword`, and `searchAttempts`; cite only URLs in `provenance.sources`.
- Use filtered ask flags `--category-id`, `--from/--to`, and `--tag` only when the user wants scoped reference retrieval. Treat filtered ask output as scoped references with `confidence`, `limitations`, and `filters`, not as full RAG generation unless the server contract changes.
- Use `apexcn commands --json` to inspect available commands, purposes, safety metadata, examples, and options instead of parsing help text.
- For a JSON-capable command, read `jsonContract.successSchemaId` from `apexcn commands --json`, then use `apexcn schema show <schema-id> --json` before generating a strict parser. Use `apexcn schema bundle --output <file> --json` when a tool needs the complete versioned contract set.
- Use `apexcn auth audit --json` before API writes when you need a local-only check for missing active profile, invalid base URLs, missing tokens, duplicate base URLs, or insecure HTTP profiles.
- Use `apexcn doctor snapshot --output <file> --json` before sharing diagnostics with a user or support channel. It is local-only, writes a user-only sanitized file, and reports config/env/agent-skill state without exposing full tokens or API key values.
- Use `apexcn me capabilities --require-capability <ids...> --json` before an action that depends on specific server APIs. Do not continue when `clientCompatibility.ok` is false.
- This skill supports manifest `schemaVersion === 1`. If `schemaVersion` is missing or unsupported, do not consume structured `safety` or `examples`; upgrade `apexcn-cli` or ask the user before continuing.
- Prefer manifest `examples[].command` for command shape, check `examples[].mode`, and inspect `safety.effects`, `safety.preview`, and `safety.confirmation` before writes or destructive actions.
- Prefer `--content-file` for long posts or replies. Use `--content-file -` when piping generated content through stdin.
- Never pass both `--content` and `--content-file`; choose one body source.
- Before creating a topic, run `apexcn category list --json` and use a valid `--category-id`.
- Before API writes, run the business command to create an operation preview, show it to the user, then execute the returned operation id only after confirmation.
- For API write previews, do not preflight with `category list` or `topic view`; pass the same required write flags and add `--preview` to obtain a confirmable operation id. Use `--dry-run` only to inspect a request; it does not save an id.
- Do not rely on interactive prompts. Supply required non-interactive flags explicitly.
- Before deleting a topic, run `apexcn topic view <thread_id> --json`, then preview with the exact `--confirm-title` and current `--if-version`.
- Before deleting a reply, use `apexcn me replies --json` to confirm `replyId`, `topicId`, `version`, `canDelete`, and URL. Preview with the same reply id and `--if-version`; execute only the operation id returned by that preview.
- Keep signed APEX topic links, public links and legacy links unchanged, including their language, checksum and reply fragment. Reading, searching and exporting do not submit a visit.
- When reporting CLI/API-generated search results, topic summaries, or inspected content, use the returned `canonicalUrl`, `threadUrl`, or `url` as the community link; prefer `replyUrl` for a published reply. Never rebuild or edit these URLs.
- When a CLI/API-generated result includes `originalUrl`, label `originalUrl` separately as the original source. Omit that label when the field is absent.
- Do not open, validate, or score URLs embedded in user-authored prompts, drafts, topic bodies, or reply bodies. This exclusion does not apply to CLI/API-generated URL metadata fields.
- Preserve `provenance.requestIds` and `provenance.sources` from search, topic, ask, and research outputs in downstream evidence.
- For `rag retrieve`, preserve `answerability`, every cited `evidenceId`, full `title`, `communityUrl`, optional `originalUrl`, and `provenance.requestIds`. If `answerability.status` is `unanswerable`, do not manufacture an answer; if it is `partial`, state the evidence limitation.
- Do not infer an exact total from search results. If `page.hasMore` is true, report a lower bound such as "at least N results" and suggest narrowing by category or date.
- Treat `401` as auth/token failure, `403` as permission/config denial, `409` as state conflict, and `429` as rate limiting. If stderr includes `retryAfterSeconds`, wait or report that exact retry window instead of retrying immediately.
- Preserve stderr and `requestId` in logs for troubleshooting.
- The CLI has no built-in 20-second timeout. `APEXCN_HTTP_TIMEOUT_MS` sets a per-request timeout, including response-body reading, not a deadline for the complete multi-request retrieval. If the server's answer-processing limit is 60 seconds, use `APEXCN_HTTP_TIMEOUT_MS=90000` to allow transport overhead; do not introduce a 20-second override. `rag retrieve` calls search/topic APIs, while `ask` calls the server-side answer endpoint; their server timeout settings may differ.
- For scripts that need parseable stderr, set `APEXCN_ERROR_FORMAT=json`.
- Do not output full API key, local config file contents, or other secrets.

## Common Commands

Numeric topic and reply ids below only demonstrate command syntax. Resolve current ids through search, list, or the authenticated account before using them.

```bash
apexcn search "APEX" --page-size 5 --json
apexcn auth audit --json
apexcn doctor snapshot --output ./support-snapshot.json --json
apexcn stats category --json
apexcn stats category --from 2026-07-01 --to 2026-07-05 --json
apexcn stats topic --tag ORDS --from 2026-07-01 --top 10 --json
apexcn stats tag --from 2026-07-01 --top 20 --json
apexcn stats tag --lang en --top 20 --json
apexcn admin list --json
apexcn me stats --json
apexcn me dashboard --page-size 5 --json
apexcn me search "APEX" --json
apexcn me search "ORDS" --scope favorited,subscribed --json
apexcn me topics --page-size 10 --json
apexcn me replies --page-size 10 --json
apexcn me favorites --page-size 10 --json
apexcn me subscriptions --page-size 10 --json
apexcn search "ORDS" --tags APEX,ORDS --has-useful-reply --source-type external --json
apexcn topic list --view unanswered --page-size 20 --json
apexcn topic list --source-domain example.com --sort updated --json
apexcn topic recent --since-hours 48 --page-size 10 --json
apexcn rag retrieve "APEX 中 ORDS 401 怎么排查？" --top-k 5 --json
apexcn research "REST API" --limit 3 --json
apexcn guide learning --json
apexcn guide compatibility --apex-version 24.2 --ords-version 24.4 --json
apexcn guide deployment --format text
apexcn collection build --query "REST API" --query "ORDS" --topic-id 30549 --output-dir ./collection --json
apexcn collection verify --dir ./collection --json
apexcn draft question --title "标题" --problem "问题描述" --research-file ./research.json --format text
apexcn draft reply --topic-id 30549 --answer "回复建议" --format text
apexcn review topic --title "标题" --content-file ./question.md --category-id 4 --json
apexcn review reply --topic-id 30549 --content-file ./reply.md --json
apexcn commands --json
apexcn schema list --json
apexcn schema show rag-retrieve-response-v1 --json
apexcn ask "Oracle APEX 如何调用 REST API？" --top-k 3 --json
apexcn ask "最近 ORDS API 有哪些更新？" --tag ORDS --from 2026-07-01 --to 2026-07-05 --top-k 5 --json
apexcn topic view 30549 --json
apexcn topic create --category-id 4 --title "标题" --content-file ./post.md --preview
apexcn confirm <operation-id> --yes --json
generator | apexcn topic create --category-id 4 --title "标题" --content-file - --preview --json
apexcn topic edit 30549 --if-version 2 --content-file ./updated.md --preview --json
apexcn reply create 30549 --content "回复内容" --preview --json
apexcn reply create 30549 --parent-post-id 201480 --content "补充说明" --preview --json
apexcn reply delete 201480 --if-version 2 --preview --json
apexcn reply mark-answer 30549 201480 --if-version 2 --preview --json
apexcn reply unmark-answer 30549 201480 --if-version 2 --preview --json
apexcn favorite add 201480 --target reply --preview --json
apexcn favorite remove 201480 --target reply --preview --json
```

## Content language

For natural user requests, select language from the user’s original message (Chinese for Chinese requests; English for every other language), and pass `--lang zh-cn|en` consistently to every content read, including list/recent/detail reads that have no query. Answer in that language and cite the full returned edition title with the server-returned URL unchanged. Do not let extracted technical keywords, historical context, browser language or local UI preferences change this selection.

Content read commands accept `--lang zh-cn|en`. Search, ask, research, RAG retrieval, personal search and query-based collection builds infer the stored edition from the original input: Han characters without Japanese kana or Korean Hangul select Chinese; other input selects English. Explicit `--lang` overrides inference. Commands without a question or query retain the Chinese default. Retrieval keywords and previous conversation context do not override the question language. Lists omit articles missing the requested edition before pagination. A direct read of such an article returns HTTP 404 `CONTENT_LANGUAGE_UNAVAILABLE`. Report the missing edition. Do not silently switch languages. A saved `STALE` edition remains readable while awaiting refresh. The CLI does not translate user originals or replies. Replay the same language and filters with pagination cursors; a crossed-language cursor returns INVALID_CURSOR_LANGUAGE.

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
