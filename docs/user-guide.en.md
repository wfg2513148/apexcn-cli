# apexcn-cli User Guide

This guide is for people who use an AI tool to access the APEX Chinese Community. You do not need to memorize commands or flags. Describe what you want to find, understand, or change, and let the AI operate the CLI.

## 1. Before You Start

You need:

- a computer with Node.js 20 or later;
- an APEX Chinese Community account;
- an API key for that account;
- a local AI tool that can run commands on your computer.

For new installations, use a maintained Node.js LTS release such as 22 or 24. [Node.js release schedule](https://nodejs.org/en/about/previous-releases)

If apexcn-cli is not installed, tell your AI:

> Install apexcn-cli for me and verify the installed version. Do not ask for my API key during installation.

Get your API key by signing in to [APEX Chinese Community](https://oracleapex.cn/) and opening **API Key Management** from the account menu.

### Keeping the CLI Up to Date

Run `apexcn update`, or ask your AI to run it. It downloads the latest official GitHub release, keeps your API key configuration, backs up the old installation, and restores it if the upgrade fails. This requires an installation managed by the official installer. If your older CLI does not recognize `update`, rerun the installation from [the official repository](https://github.com/wfg2513148/apexcn-cli) once first.

## 2. Connect Your API Key

For the shortest setup, run this in your own terminal:

```bash
apexcn auth set-token "YOUR_API_KEY"
apexcn auth audit
```

Replace `YOUR_API_KEY` with the real key. The command uses the default `prod` profile and community API URL. This method may leave the command in your shell history.

On a shared computer or when you prefer not to store the key in the CLI configuration, use an environment variable.

macOS / Linux:

```bash
export APEXCN_API_KEY="YOUR_API_KEY"
apexcn auth set-token --token-env APEXCN_API_KEY
apexcn auth audit
```

Windows PowerShell:

```powershell
$env:APEXCN_API_KEY="YOUR_API_KEY"
apexcn auth set-token --token-env APEXCN_API_KEY
apexcn auth audit
```

Run `apexcn auth --help` whenever you need to see these setup instructions again.

Then tell your AI:

> Confirm which community account apexcn-cli is using and check that search works. Do not display the full API key.

## 3. Search and Read Community Content

> Search APEX Chinese Community for “APEX REST API”. Select the 5 most relevant topics and explain what each one helps with.

> Find discussions about “ORDS authentication failure” and group them into priority reading, extra reading, and background material.

> Show me topics updated in the last 7 days, grouped by category.

You can also run:

```bash
apexcn topic recent --since-hours 168 --page-size 10 --json
```

Use `topic recent` to browse recently updated topics without a keyword. Do not use an empty keyword with `search`; searches should always name the subject you need.

> Read the selected topic and summarize its key steps, prerequisites, and cautions.

Results should include links that open the existing community pages. Imported content should also show its original source URL. References should use full topic titles, not internal evidence labels.

## 4. Answer Questions with Community Evidence

> Use existing community content to answer “How can Oracle APEX call a REST API?” Attach the supporting topic title and link to each important conclusion.

> Create an ORDS OAuth2 Bearer Token troubleshooting checklist from community discussions.

> Compare the solutions in the three selected topics, including common points, differences, applicable versions, and risks.

The AI should say when the available evidence is incomplete instead of inventing a source.

## 5. Use Your Personal Dashboard

> Open my personal dashboard and show what I created, replied to, favorited, and subscribed to.

> Show only my recently created topics.

> Search for ORDS only in my favorites and subscriptions, not across the whole community.

When you specify a personal scope, the AI should not silently expand the search to the full community.

Use favorites and subscriptions as a personal APEX reading list: favorite a discussion you may reuse, and subscribe when you want to follow future replies. When a similar problem returns, ask the AI to search those personal items first before widening the search to the full community.

## 6. Draft and Publish a Topic

> I receive a 401 when APEX calls a REST API. Search for similar discussions, then draft a support topic with my environment, steps, actual result, expected result, and attempted fixes. Do not publish it yet.

When the draft is ready:

> Publish the confirmed content in the right category. Show the category, title, body, and tags again, then wait for my confirmation.

After publishing, the AI should return a working link to the existing community topic page.

## 7. Edit or Delete Your Topic

> Find the target in my topics and make the title and body clearer. Preview the changes without saving them.

> Delete the selected topic. Show its title, category, author, and link, then wait for my confirmation.

Deletion is irreversible. The AI should stop if the target is unclear, the content changed, or the account lacks permission.

## 8. Reply and Manage Replies

> Draft a friendly reply to the selected topic and include my test result. Preview it without publishing.

> Reply to a specific message in that topic. Confirm that the message belongs to the selected topic before showing the preview.

> Edit my selected reply. Show the revised text and wait for confirmation before saving.

> Delete my selected reply. Confirm that it belongs to the current account and show its full content first.

## 9. Favorites, Subscriptions, and Correct Answers

> Favorite the selected topic and subscribe to future updates. Let me confirm the target first.

> Remove this topic from my favorites but keep the subscription.

> Show my favorites, including both topics and replies.

> Mark the selected reply as the correct answer. Confirm its content, current state, and my permission, then show a preview.

Only accounts with the required permission can mark or unmark a correct answer. The CLI follows the permission returned by the community service.

## 10. Why Changes Require Confirmation

When asking the AI to publish, edit, delete, favorite, subscribe, or mark an answer, use this preview-confirm flow:

1. the AI reads the current target and shows a preview;
2. the CLI creates a short operation id for that preview;
3. you explicitly confirm;
4. the AI uses that id to execute the exact action you reviewed.

When using the CLI directly, topic `favorite add/remove` and `subscription add/remove` save an operation id only with explicit `--preview`; without that flag they execute directly. `--dry-run` only inspects the request and saves no id, including when combined with `--preview`.

If the target, account, or state changes before confirmation, a new preview is required. You do not need to record or manage operation ids yourself.

## 11. Understand Returned Links

Keep the URL as returned, including its `cs` checksum, `lang` parameter and any `#post_` reply anchor. Both public web links and signed API bookmarks are valid. Reading a topic, retrieving evidence and exporting content in the CLI do not report a visit. Opening the page in a browser can count as a visit.

Open the topic link for related articles or the developer guide's chapter list. To browse a board in the CLI, use `category list` to find its current ID and pass it to `topic list --category-id`. Board results may have a different order from the chapter list.

- **Community link** opens an existing topic, reply, or account page on APEX Chinese Community.
- **Original link** appears for imported content and opens the external source.
- **Protected page** may require you to sign in through the browser first.

The CLI API key does not automatically sign in the browser. If the browser asks you to sign in, use the normal community login instead of regenerating the API key.

## 12. Replace an API Key

If the key is lost or may have leaked, regenerate it in **API Key Management**, then tell your AI:

> Help me reconnect apexcn-cli with my new API key. Do not display the full key in replies, logs, or screenshots. Verify the current account afterward.

Regenerating the key immediately invalidates the old one.

## 13. Monitor CLI Operations as an Administrator

Only community administrator accounts can read apexcn-cli usage aggregates. Tell your AI:

> Show apexcn-cli usage for the last seven days, including successful calls, failures, error distribution, and search keyword trends.

> Filter apexcn-cli failures by community user id and date range. Do not display API keys, request bodies, or ask question text.

Counts represent CLI-marked requests received by the server, so local validation failures and network failures that never arrive are not included. The client marker supports operational attribution but is not an unforgeable security identity. Keyword trends include explicit searches only, never question bodies.

When specifying a date window, provide both the start and end dates. The window is inclusive and may not exceed 90 days.

## 14. Troubleshooting

Tell your AI:

> apexcn-cli does not seem to work. Check the installed version, API key configuration, current account, community connection, and search. Tell me which step fails without displaying the full API key.

Common cases:

- **`apexcn` not found**: restart the AI tool or terminal, then check the installation;
- **authentication failed**: first run `apexcn auth audit --json` to check the local configuration; if the API key is rejected, copy or regenerate a key in the community, run `apexcn auth set-token "NEW_API_KEY"`, then verify with `apexcn doctor --json`;
- **browser asks for sign-in**: sign in through the browser because CLI and browser sessions are separate;
- **a link does not open**: preserve the complete output and report an issue instead of editing the URL;
- **a change did not happen**: check whether the flow stopped at preview and still needs your confirmation.

For direct command usage, see the [Terminal Manual](cli-manual.en.md). For security details, see the [Security Model](security-model.md).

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
