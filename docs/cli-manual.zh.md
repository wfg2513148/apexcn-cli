# apexcn-cli 命令行终端手册

本手册面向在终端中直接使用 apexcn-cli 的开发者。除安装和认证章节外，示例均假设已经完成安装与账号配置。示例中的帖子和回复编号只用于说明命令格式；执行前请通过搜索、列表或当前账号内容取得有效编号。

## 全局

```bash
apexcn --help
apexcn --version
apexcn help search
apexcn commands --json
apexcn --config /tmp/apexcn-config.json auth show --json
```

建议脚本和 AI Agent 使用 `--json`，以便稳定解析输出。自动化需要隔离配置文件时，可使用根选项 `--config <path>` 或环境变量 `APEXCN_CONFIG_PATH`。

AI Agent 需要判断命令、别名、用途、风险分类、安全示例和可用选项时，应优先使用 `apexcn commands --json`，不要解析 `--help` 文本。当前结构化 manifest 契约为 `schemaVersion === 1`；如果缺失或不支持，不要消费结构化的 `safety` 或 `examples` 字段，应升级 CLI 或请求用户确认。manifest 中的 `schema` 列出可用枚举值；`safety.effects` 描述命令影响，`safety.preview` 描述是否支持或要求预览，`safety.confirmation` 列出显式确认参数，`examples[].mode` 区分读取、预览和执行示例。

manifest 还包含 additive 的 `manifestVersion === 2` 字段：`capability`、`apiEffect`、`riskLevel`、`authRequired`、`supportsJson`、`supportsPreview`、`supportsDryRun` 和 `jsonContract`。旧字段保持兼容。`jsonContract` 指向成功 schema、统一错误 schema 和实际契约测试；不支持 JSON 的命令返回 `null`。

每个公开 JSON 命令都有独立、版本化的成功响应 Schema。可用 `apexcn schema list --json` 发现，`apexcn schema show <schema-id> --json` 查看，或用 `apexcn schema bundle --output schemas.json --json` 导出完整契约集。全部命令共享 `apexcn-error-v1` 错误 Schema；Schema ID 或版本发生变化时，调用方应重新生成或验证解析器。

网络不稳定时，可设置 `APEXCN_HTTP_TIMEOUT_MS` 为所有社区 API 请求提供默认超时；`doctor --timeout-ms` 会覆盖这个默认值。空值或非正整数会被忽略。

脚本需要解析失败原因时，优先在命令上加 `--json`；支持 JSON 的命令会把 Commander 参数解析、验证、配置、网络和 API 错误写成单行 JSON 到 stderr。也可设置 `APEXCN_ERROR_FORMAT=json` 强制结构化错误；默认仍输出人类可读文本。

## update

```bash
apexcn update
```

从官方 GitHub Release 下载最新版，校验归档后升级当前安装；保留认证配置和回滚备份，升级失败时恢复旧安装。无需 API Key，也无需额外参数。仅适用于官方安装器管理的目录；源码检出或其他安装方式需要先使用官方安装器。该命令会下载文件并修改本地安装，不支持 `--json` 或 `--preview`，退出码非零表示升级失败。

## guide

本地策展的入门任务路径，不读取认证配置、不调用 API、不执行部署或社区写操作：

```bash
apexcn guide learning --json
apexcn guide compatibility --apex-version 24.2 --ords-version 24.4 --json
apexcn guide deployment --format text
apexcn guide security --json
apexcn guide performance --json
```

兼容性和部署视图会明确要求核对官方 Oracle 文档与目标环境，不把社区经验描述成官方认证结论。

## auth

保存 API key：

```bash
# 最简单的默认 prod profile 配置；普通字母数字 key 无需引号
apexcn auth set-token "YOUR_API_KEY"
apexcn auth set-token xxxxxx

# 高安全需求：只保存环境变量名
export APEXCN_API_KEY="YOUR_API_KEY"
apexcn auth set-token \
  --token-env APEXCN_API_KEY

```

安装脚本不接收或配置 API key；以上认证命令只在安装成功后的独立步骤执行。

`apexcn auth set-token <token>` 把 key 保存到权限为 `0600` 的默认 `prod` profile，不回显 key，也不调用社区 API。兼容旧版的 `-apikey <token>` 仍可使用。引号只用于保护 shell 特殊字符；命令行参数可能进入 shell 历史和短暂出现在进程列表中。`--token-env <name>` 只保存环境变量名，适合更高安全要求。同时传 `--token-env` 和 token 参数或 `--token` 时，运行时优先使用环境凭据，缺失或无效时回退到文件凭据；两个 backend 都没有可用 token 时，API 命令会在发起请求前 fail closed。token 必须由可用于 HTTP header 的可见 ASCII 字符组成，不能包含空白，也不能是 `你的_API_KEY`、`YOUR_API_KEY` 等示例占位符。`--base-url` 必须是绝对 `http` 或 `https` URL。
查看当前 profile：

```bash
apexcn auth show
apexcn auth show --json
apexcn auth audit --json
apexcn auth list
apexcn auth list --json
apexcn auth use agent-prod
apexcn auth remove old-profile
```

`auth audit` 是纯本地配置审计，不调用 API。它会输出 `auth-audit`，检查 active profile、profile 指向、base URL、token、HTTP profile 和重复 base URL。完整 token 不会出现在输出中。

如果 API 返回 401 且提示 token 被拒绝，请在社区复制或重新生成 Key 后运行：

```bash
apexcn auth set-token "NEW_API_KEY"
apexcn doctor --json
```

第一条命令更新默认 `prod` 配置；第二条命令会检查账号、板块和搜索 API。浏览器登录状态不会替代 CLI 的 API Key。

退出当前 profile：

```bash
apexcn auth logout
```

## me

查看当前账号：

```bash
apexcn me
apexcn me --json
apexcn me --json --redact
apexcn me --verbose --json
apexcn me --format text
```

`--redact` 会遮蔽账号邮箱，适合把 `me --json` 放进日志、审计或支持材料。

## doctor

检查安装、登录和 API 连通性：

```bash
apexcn doctor
apexcn doctor --json
apexcn doctor --format json
apexcn doctor --format text
apexcn doctor snapshot --json
apexcn doctor snapshot --output ./support-snapshot.json --json
apexcn doctor --check-ask "Oracle APEX 如何调用 REST API？" --json
apexcn doctor --timeout-ms 10000 --json
```

`doctor` 默认输出文本。`--format json` 输出压缩 JSON；`--json` 和 `--format pretty` 输出格式化 JSON。JSON 输出包含 CLI 版本、User-Agent、配置文件路径、Node.js 版本、平台和架构等诊断信息。默认只检查 profile、账号、板块和搜索；只有显式传 `--check-ask <question>` 时才会额外检查 RAG 问答接口。`--timeout-ms` 可为每个检查设置毫秒级请求超时。

`doctor snapshot` 是纯本地支持快照，不调用社区 API。它直读配置文件并输出 `kind: "doctor-snapshot"`、`schemaVersion: 1`、`diagnostics`、`environment`、`config`、`agentSkill` 和稳定 `checks[].code`。硬问题 code 包括 `config-unreadable`、`config-invalid-json`、`no-active-profile`、`missing-current-profile`、`invalid-base-url`、`invalid-timeout-env`；warning code 包括 `api-key-env-missing`、`missing-token`、`agent-skill-missing`。环境变量只输出是否存在或是否有效；token 只输出是否存在和脱敏长度，不输出完整值。`--output <file>` 会以仅当前用户可读写权限保存同一份脱敏快照。

`auth` 和 `doctor` 显示的配置 URL，以及连接错误中的 URL，会移除用户信息、查询参数和片段。快照中的诊断文本也会遮盖可识别的凭据格式；由于无法识别所有自定义敏感信息，分享支持文件前仍应检查内容。

## category

列出板块：

```bash
apexcn category list
apexcn category list --json
apexcn category list --format text
```

## stats

读取聚合统计接口，并按需设置日期窗口和结果数量：

```bash
apexcn stats category --json
apexcn stats category --from 2026-07-01 --to 2026-07-05 --json
apexcn stats topic --json
apexcn stats topic --tag "ORDS" --from 2026-07-01 --top 10 --json
apexcn stats tag --format text
apexcn stats tag --from 2026-07-01 --top 20 --json
```

`stats category` 返回每个板块的话题数、回复数和精选话题数。`stats topic` 返回全局或精确 tag 过滤的话题统计，并在未指定 `--tag` 时包含 `tagCounts`。`stats tag` 返回精确 tag 使用次数。

使用 `apexcn stats tag --lang en --format text` 时，已批准且不同于原词的译名显示为 `Performance Tuning (性能优化)`。缺译或未批准时显示原词。中文可用 `--lang zh-cn`，省略参数保持原请求。JSON 保留服务端字段，`--tag` 仍用原标签。

## admin

读取公开管理员列表：

```bash
apexcn admin list --json
apexcn admin list --format text
apexcn admin operations --json
apexcn admin operations --from 2026-07-01 --to 2026-07-07 --user-id 42 --limit 20 --format text
apexcn admin operations-v2 --json
apexcn admin operations-v2 --from 2026-07-01 --to 2026-07-07 --user-id 42 --limit 50 --format text
```

`admin list` 只返回服务端标记为公开的管理员信息和公开联系方式，不包含私有联系信息。

`admin operations` 仅供管理员读取服务端接收的 apexcn-cli 调用聚合。默认窗口为最近 7 天；自定义日期时必须同时传入 `--from` 和 `--to`，两者使用包含首尾的 `YYYY-MM-DD` 日期，单次最多 90 天；`--user-id` 按社区用户 ID 精确过滤；`--limit` 控制命令、异常和关键词各分区最多返回 1 到 100 行，默认 20。输出包含概览、按日趋势、命令/路由、HTTP 状态与稳定错误码、显式搜索关键词五个分区及 `requestId`。`--format json`、`--format pretty` 和 `--json` 的错误也使用结构化 JSON。JSON 契约为 `admin-operations-response-v1`。

`admin operations-v2` 使用独立的管理员统计口径，需服务端声明 `admin-operations-v2` 能力及对应端点可用。默认读取最近 7 个上海自然日；指定日期时需同时提供 `--from` 和 `--to`，范围包含首尾、最多 90 天，结束日期不能晚于上海当前日期。`--user-id` 按社区用户 ID 精确过滤；`--limit` 只能是 10、20、50 或 100，省略时由服务端使用 20。JSON 契约为 `admin-operations-response-v2`，响应包含 `schemaVersion: 2` 和 `semanticsId: AFA-CLI-OPS-1.0`。

v2 分别报告成功、失败及未分类调用，并保留成功率、分类覆盖率和没有请求的日期。未分类调用不应算入成功或失败；无法计算的比率为 null。v2 不返回关键词明细；需要搜索关键词时使用原有 `admin operations`。能力不可用、权限不足或服务端响应不符合合同会报错，不会自动切换到 v1。

该统计只覆盖到达服务端且带合法版本客户端标识的请求，不等同于本机进程启动次数；本地参数校验失败、认证配置失败和未到达服务端的网络错误不会计入。关键词只来自 `search` 与 `me search` 的显式搜索输入；`research` 和 `rag retrieve` 通过其实际 search 请求体现，`ask` 问题正文不进入关键词统计。服务端不会在此响应中返回 API Key、Authorization 或请求正文。

## me activity

读取当前登录账号的聚合统计和活动列表：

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

`me dashboard` 一次显示“我创建的、我回复的、我收藏的、我订阅的”四个分区。`me search` 只搜索这些个人关系内的话题标题或正文；`--scope` 可使用 `created`、`replied`、`favorited`、`subscribed`，不会回退到整个社区搜索。服务端未声明 `/me/search` 时命令会 fail closed。

`me` 默认递归脱敏 email、手机号、IP、地址和 secret-like 字段；只有显式 `me --include-private` 才显示服务端返回的私有账号字段。个人列表与 `me search` 优先使用服务端返回的 opaque `page.nextCursor` 继续分页；兼容旧服务端时，四个独立列表仍可使用 `offset/page.nextOffset`，但 `--cursor` 与 `--offset` 不能同时使用。

`me capabilities` 读取服务端 `contractVersion` 与能力矩阵，并增加 `clientCompatibility`。客户端只接受已声明的 0.9.1、0.9、0.8.3、0.8、0.7、0.6 candidate 契约窗口；格式错误、超出支持窗口或内容不完整的契约都会 fail closed。`--require-capability <ids...>` 会在任一必需能力不可用时以非零状态退出。`me notifications`、`me inbox`、`me rules` 和 `me privacy` 只转发权威只读契约；能力缺失时保留服务端的 `available: false`、`status: "UNAVAILABLE"`、`unavailableReason` 和 `requestId`，不会生成空消息、规则或政策冒充真实数据。

## search

基础搜索：

```bash
apexcn search "Oracle APEX" --json
apexcn search "Oracle APEX" --format text
apexcn search "ORDS" --tags APEX,ORDS --has-useful-reply --source-type external --json
```

限制数量：

```bash
apexcn search "REST API" --page-size 5 --json
```

按板块搜索：

```bash
apexcn search "性能优化" --category-id 4 --json
```

列出话题并使用服务端筛选：

```bash
apexcn topic list --view unanswered --page-size 20 --json
apexcn topic list --source-domain example.com --sort updated --json
```

`search` 和 `topic list` 支持服务端过滤：`--tag`、`--tags`、`--author`、`--author-id`、`--source-domain`、`--original-url`、`--content-type`、`--source-type`、`--status`、`--view`、`--sort`、`--featured`、`--pinned`、`--locked`、`--unanswered`、`--has-useful-reply`、`--from/--to`、`--from-date/--to-date`、`--category-id`、`--page-size`、`--cursor`、`--offset`。优先使用 `page.nextCursor` 继续分页，`--offset` 仅用于兼容。

```bash
apexcn search "ORDS" --category-id 4 --page-size 10 --json
```

按更新时间范围搜索：

```bash
apexcn search "JSON" --from-date 2026-01-01 --to-date 2026-12-31 --json
apexcn search "ApexLang" --page-size 5 --cursor "next-cursor" --json
```

`--page-size` 支持 1 到 50。常见写法 `ApexLang`、`APEXLang`、`APEX Lang` 会归一化为 `ApexLang` 发起搜索；JSON 输出会在发生归一化时包含 `query.normalizedKeyword`。`--cursor` 使用服务端 `page.nextCursor` 读取下一页，是推荐的分页方式；`--offset` 保留为兼容参数。后端返回 `createdDate` 表示话题创建时间，`updatedDate` 表示最近更新时间。需要缩小范围时，优先使用 `--category-id`、`--from-date` 和 `--to-date`。

如果搜索结果为空，JSON 输出会包含 `emptyResult`，文本输出会提示放宽关键词、移除过滤条件，并建议尝试 `search`、`research` 或 `topic recent`。

## topic recent

读取最近更新的话题：

```bash
apexcn topic recent --json
apexcn topic recent --since-hours 48 --page-size 10 --json
apexcn topic recent --category-id 4 --from-date 2026-07-01 --to-date 2026-07-04 --cursor "next-cursor" --format text
```

`topic recent` 是只读命令，默认读取最近 48 小时更新的话题。它优先调用 `GET /api/v1/topics`，返回项应包含 `createdDate` 和 `updatedDate`；如果运行时服务端尚未提供该接口，会自动降级为 search 通配查询，并通过 topic detail 尽量补齐 `createdDate`、`originalUrl`、`tags`、`viewCount` 等字段。JSON 输出包含 `kind: "topic-recent"`、`source`、`query`、`items`、`page`、`requestIds` 和 `errors`。如果 `page.hasMore` 为 `true`，继续使用 `page.nextCursor` 调用 `--cursor`。

## research

一次搜索并抓取前几条帖子，生成适合 AI agent 总结和引用的研究包：

```bash
apexcn research "REST API" --limit 3 --json
apexcn research "ORDS" --category-id 4 --from-date 2026-01-01 --format text
```

`--limit` 支持 1 到 10，默认 3。JSON 输出固定包含 `query`、`searchAttempts`、`items`、`topics`、`links`、`requestIds`、`provenance` 和 `errors`。原始自然语言短语无结果时，命令最多使用 3 个可解释的技术关键词做只读重试；`query.attemptedKeywords`、`query.selectedKeyword` 和 `searchAttempts` 保留每次查询及 requestId。`links` 会按 topic id 或 URL 去重，并在后端返回时保留 `createdDate`、`updatedDate` 和 `originalUrl`。单个帖子抓取失败时，命令仍输出已完成的研究包并把失败写入 `errors`，同时返回非零退出码。

## collection

构建可离线复用的多来源资料库：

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

`collection build` 与 `collection sync` 只发送 GET，不执行 API 写操作；当前 profile 的 base URL 与 collection 来源不一致时，sync 会在刷新前失败。collection manifest v2 为每个 topic 和整个 collection 保存 canonical content hash；requestId 与生成时间不影响这些 hash。`index --incremental` 会复用 canonical hash 未变化的索引记录。

可从当前认证用户的收藏只读导出直接构建资料库，并做确定性离线迁移：

```bash
apexcn collection favorites --output-dir favorites --json
apexcn collection export --dir favorites --output favorites.bundle.json --json
apexcn collection verify-bundle --bundle favorites.bundle.json --json
apexcn collection import --bundle favorites.bundle.json --output-dir restored --json
apexcn collection restore --bundle favorites.bundle.json --dir favorites --json
```

`collection favorites` 从认证话题导出接口获取完整正文、URL、topicId、收藏时间、更新时间和 provenance，从个人收藏列表读取回复收藏的 topicId 和 replyId。离线合集只包含话题。回复收藏以 `REPLY_FAVORITE_EXCLUDED` 报告并计入 `excludedReplyCount`，话题全部导出时正常退出。不可用话题计入 `unavailableCount` 并返回非零退出码。import 要求目标目录为空。restore 只覆盖 bundle 管理的文件。

离线自动化不访问网络，也不能发送社区写请求：

```bash
apexcn collection automation plan --dir favorites --query "ORDS auth" --output plan.json --json
apexcn collection automation run --plan plan.json --output result.json --json
```

plan/run 不绑定具体调度器，可由用户选择的本地 scheduler 调用 `automation run`；相同 plan 与 content hash 的重复执行会抑制重复输出。

结果明确记录 `networkRequests: 0` 和 `unattendedWriteRequests: 0`；同一计划与同一 collection 内容重复执行时会抑制重复输出。

## draft

本地生成可审阅的问题草稿，不读取认证配置，不调用社区 API，也不会发布内容：

```bash
apexcn draft question \
  --title "APEX 中调用 REST API 返回 403" \
  --problem "页面进程调用 REST API 时返回 403。" \
  --environment "APEX 24.1 / ORDS 24" \
  --tried "确认 URL 可以从浏览器访问。" \
  --expected "返回 JSON 数据。" \
  --actual "返回 403。" \
  --json
```

JSON 契约固定为 `kind`、`schemaVersion`、`title`、`content`、`sections` 和 `references`。`content` 是完整 Markdown 正文；`sections` 固定包含 `problem`、`environment`、`tried`、`expected` 和 `actual`；空字段在 JSON 中保留为空字符串，在 Markdown 中显示为 `待补充`。

接入 `research` 研究包：

```bash
apexcn research "REST API" --limit 3 --json > research.json
apexcn draft question \
  --title "APEX 中调用 REST API 返回 403" \
  --problem "页面进程调用 REST API 时返回 403。" \
  --research-file research.json \
  --format text > question.md
apexcn topic create --category-id 4 --title "APEX 中调用 REST API 返回 403" --content-file question.md --preview
```

`--research-file <path>` 接受 `research --json` 输出，也可用 `--research-file -` 从 stdin 读取。引用会按 `url`、`originalUrl`、`id` 去重，并按 `links`、`items`、`topics` 的顺序提取 `id`、`title`、`url` 和 `originalUrl`。只有 `--format text` 输出适合作为 `topic create --content-file` 的 Markdown 正文；JSON 输出用于审查和脚本处理。

本地起草回复：

```bash
apexcn draft reply \
  --topic-id 30549 \
  --answer "建议先确认 Web Credential，再检查 ORDS 日志。" \
  --topic-file topic.json \
  --research-file research.json \
  --format text > reply.md
apexcn reply create 30549 --content-file reply.md --preview
```

`draft reply` 默认输出 JSON，固定包含 `kind: "reply-draft"`、`schemaVersion: 1`、`topicId`、`parentPostId`、`content`、`references` 和 `metadata`。未提供 `--parent-post-id` 时 JSON 中固定为 `null`。`--topic-id` 必填；如果 `--topic-file` 中的 `topic.id`、根 `id`、`topicId` 或 `threadId` 与 `--topic-id` 不一致，命令会拒绝。Markdown 固定包含 `## 简短回应`、`## 建议步骤`、`## 参考链接`；无引用时输出 `无参考链接。`，不会输出 `待补充`。`--tone concise|friendly|technical` 会产生固定不同的开头语，JSON 的 `metadata.tone` 也会记录该值。

需要长期保存时，给 `draft question` 或 `draft reply` 增加 `--save --json`。保存动作要求存在 active profile；普通草稿生成仍不读取认证配置。草稿 inventory 位于本地配置目录，profile 名只用于计算 SHA-256 隔离目录，草稿文件权限为 `0600`：

```bash
apexcn draft question --title "标题" --problem "现象" --save --json
apexcn draft list --json
apexcn draft restore <draft-id> --format text
apexcn draft export --output ./drafts.json --json
apexcn auth use another-profile
apexcn draft import --input ./drafts.json --json
apexcn draft delete <draft-id> --yes --json
```

`export/import` 是 profile 间迁移路径；导入时保留草稿 id、时间和全部内容字段，只把 owner 绑定到当前 profile。遇到同 id 默认拒绝，只有显式 `--replace` 才覆盖。导出文件已存在时默认拒绝，只有 `--force` 才替换。

## review

本地审查待发布话题，不读取认证配置，不调用社区 API，也不会发布内容。它用于 `draft question` 和 `topic create --preview` 之间：

```bash
apexcn review topic \
  --title "APEX 中调用 REST API 返回 403" \
  --content-file question.md \
  --category-id 4 \
  --tags "APEX,REST" \
  --json
```

也可以直接审查 inline Markdown：

```bash
apexcn review topic --title "APEX 中调用 REST API 返回 403" --content "## 问题..." --json
```

输入模式三选一：`--title` + `--content <markdown>`、`--title` + `--content-file <path|->`，或 `--draft-file <path|->`。`--draft-file` 只接受 v2 草稿 JSON：`kind === "question-draft"`、`schemaVersion === 1`、并包含字符串 `title` 和 `content`。

JSON 输出固定包含 `kind`、`schemaVersion`、`ok`、`issues`、`warnings`、`metrics`、`requestPlan` 和 `suggestedCommand`。`issues[].severity` 为 `issue`，会导致 `ok=false` 和非零退出码；`warnings[].severity` 为 `warning`，只提醒。硬性问题包括空标题、空正文、正文少于 80 个字符、仍含 `待补充`、以及疑似 `Authorization: Bearer ...`、`Bearer ...`、`APEXCN_API_KEY=`、`token=`、`password=`。如果命中疑似密钥，`requestPlan.body.content` 会脱敏。

`suggestedCommand` 只在输入来自可复用 Markdown 文件时生成。inline 内容、stdin 或 draft JSON 输入不会把内容直接拼进 shell 命令，也不会把 draft JSON 当作 `--content-file`；此时 `suggestedCommand` 为 `null`，需要先把 Markdown 正文保存到文件再执行 `topic create --content-file`。`review topic` 不替代 `topic create --preview`，只是在 API 预览前做本地质量和安全闸门。

回复也有独立的本地审查门禁，用于 `draft reply` 和 `reply create --dry-run` 之间：

```bash
apexcn review reply --topic-id 30549 --content-file reply.md --json
```

`review reply` 支持 `--content-file <path|->` 或 `--draft-file <path|->`。`--draft-file` 只接受 `kind === "reply-draft"`、`schemaVersion === 1` 的草稿 JSON；如果同时传入 `--topic-id` 或 `--parent-post-id` 且与草稿不一致，会在 `reply-review.issues[]` 中报告。输入缺失、输入冲突、非法 topic id、空回复、过短回复、占位符和疑似密钥都会输出稳定的 `reply-review` JSON，而不是发送 API 请求。只有普通 Markdown 文件输入会生成 `apexcn reply create <topic-id> --content-file <file> --dry-run --json` 的 `suggestedCommand`。

## 内容写入确认

发帖、回帖、编辑和删除统一采用两步操作。第一步运行对应的 `topic` 或 `reply` 命令，CLI 只生成预览并返回 `operationId`，不会写入社区。第二步在核对目标和内容后确认该编号：

```bash
apexcn confirm op_0123456789abcdef --yes --json
```

确认命令只能执行该编号绑定的同一账号、社区地址和完整请求。内容、目标、版本或本地配置发生变化时，旧编号会被拒绝；重复确认不会再次写入。编号过期或返回 `409 VERSION_CONFLICT` 时，重新读取当前内容并创建新的预览。

工作流预览也会将请求、目标和版本绑定到运行状态。若尚未尝试执行且预览锚点缺失或已变化，请重新生成预览、核对后再次批准。若已尝试执行且结果不确定，应先核实原写入结果；在结果明确前不要创建替代操作。旧版本生成的无锚点预览也需遵循上述注意事项。使用当前请求格式的已完成历史记录仍可查看，并会提示锚点警告；验证也可能报告批准已过期等其他问题。这些本地摘要可发现文件不一致，不能抵御能够同时改写整个运行目录的操作者。

## topic / thread

`thread` 是 `topic` 的别名。

查看帖子：

```bash
apexcn topic view 30549 --json
apexcn thread view 30549 --json
apexcn topic view 30549 --format text
```

`topic view` 支持以十进制输入超过 JavaScript 安全整数范围的话题 ID，并在文本和 JSON 输出中保留响应数值的精度。JSON 消费端也需要使用无精度损失的解析器。话题／回复写操作以及工作流、草稿、审查和知识集中的数字参数目前只接受安全整数；超出范围会被拒绝，避免目标编号被舍入。管理员 `operations-v2 --user-id` 单独支持最多 28 位的十进制正整数，请求会保留输入的前导零。此限制不代表其他 API 响应或导入文件已全面支持大整数。

创建帖子，正文来自文件：

```bash
apexcn topic create \
  --category-id 4 \
  --title "APEX 中如何调用 REST API？" \
  --content-file ./post.md \
  --tags "APEX,ORDS,REST" \
  --preview
```

命令返回预览和操作编号，不会立即发布。确认内容后执行返回的确认命令：

```bash
apexcn confirm <operation-id> --yes --json
```

创建帖子，正文来自命令行参数：

```bash
apexcn topic create \
  --category-id 4 \
  --title "APEX REST API 示例" \
  --content "想请教一个 APEX 调用 REST API 的问题。" \
  --preview
```

创建帖子，正文来自 stdin：

```bash
printf '正文来自 stdin\n' | apexcn topic create --category-id 4 --title "stdin 示例" --content-file - --preview
```

正文来源三选一：`--content-file`、`--content` 或 stdin。不要同时传 `--content` 和 `--content-file`，CLI 会拒绝执行。`--content-file -` 会明确读取 stdin；如果文件名真的叫 `-`，请写成 `--content-file ./-`。

编辑帖子：

```bash
apexcn topic update 30549 --if-version 2 --content "更新后的正文。" --preview
apexcn topic edit 30549 --if-version 2 --title "更新后的标题" --content-file ./updated-post.md --preview
apexcn thread edit 30549 --if-version 2 --tags "APEX,REST" --preview
```

删除帖子：

```bash
apexcn topic delete 30549 \
  --if-version 2 \
  --confirm-title "完整标题" \
  --preview
```

## reply / post

`post` 是 `reply` 的别名。

创建回复：

```bash
apexcn reply create 30549 --content "这个方法可行。" --preview
apexcn reply create 30549 --content-file ./reply.md --preview
printf '正文来自 stdin\n' | apexcn reply create 30549 --content-file - --preview
```

创建楼中楼回复：

```bash
apexcn reply create 30549 --parent-post-id 201480 --content "补充说明。" --preview
```

执行前应通过 `topic view` 确认父回复属于同一主题，并检查预览中的 `parentPostId` 是否正确；确认后使用返回的操作编号。

编辑回复：

```bash
apexcn reply update 201480 --if-version 2 --content "更新后的回复。" --preview
apexcn reply edit 201480 --if-version 2 --content-file ./reply-updated.md --preview
apexcn post edit 201480 --if-version 2 --content "使用 post 别名更新。" --preview
```

删除回复：

```bash
apexcn reply delete 201480 --if-version 2 --preview
apexcn post delete 201480 --if-version 2 --preview
```

删除本人回复时，先从 `me replies --json` 读取 `replyId`、`topicId`、`version`、`canDelete` 和真实 URL。只有 `canDelete` 为 `true` 才继续，并用返回的版本创建删除预览：

```bash
apexcn me replies --page-size 10 --json
apexcn reply delete 201480 --if-version 2 --preview --json
apexcn confirm <operation-id> --yes --json
```

如果执行返回 `409 VERSION_CONFLICT`，重新读取当前版本并生成新的预览；不要修改或复用旧操作编号。

标记或取消正确答案前，从 `topic view --json` 读取目标回复的 `replyId`、`version` 和 `canMarkAnswer`。只有 `canMarkAnswer` 为 `true` 才继续：

```bash
apexcn topic view 30549 --json
apexcn reply mark-answer 30549 201480 --if-version 2 --preview --json
apexcn confirm <operation-id> --yes --json
apexcn reply unmark-answer 30549 201480 --if-version 3 --preview --json
```

## favorite

话题 `favorite add/remove` 显式传 `--preview` 时保存预览并返回 `operationId`，核对后用 `apexcn confirm <operation-id> --yes --json` 执行。不带 `--preview` 时保持直接执行。`--dry-run` 只打印请求、不保存待确认操作；同时传 `--dry-run --preview` 也不保存编号。

收藏帖子：

```bash
apexcn favorite add 30549 --json
```

取消收藏：

```bash
apexcn favorite remove 30549 --json
```

收藏或取消收藏回复必须显式传 `--target reply`，并通过预览和确认执行：

```bash
apexcn favorite add 201480 --target reply --preview --json
apexcn confirm <operation-id> --yes --json
apexcn favorite remove 201480 --target reply --preview --json
```

`me favorites`、`me dashboard` 和 `me search --scope favorited` 会保留回复收藏的 `targetType`、`topicId`、`replyId`、`threadUrl` 和 `replyUrl`。

## subscription

`subscription add/remove --preview` 保存预览并返回可确认的 `operationId`；核对后用 `apexcn confirm <operation-id> --yes --json` 执行。不带 `--preview` 时保持直接执行。`--dry-run`（包括同时传 `--preview`）只打印请求，不保存待确认操作。

订阅帖子：

```bash
apexcn subscription add 30549 --json
```

取消订阅：

```bash
apexcn subscription remove 30549 --json
```

## rag retrieve

为本地 AI 检索可引用的社区证据，不在 CLI 或服务端生成答案：

```bash
apexcn rag retrieve "APEX 中 ORDS 401 怎么排查？" --top-k 5 --json
apexcn rag retrieve "这个错误为什么发生？" --context "上一问是 APEX 调用 ORDS 返回 401" --query ORDS --query OAuth --json
```

命令只调用现有 `/api/v1/search` 与 `/api/v1/topics/{topicId}` 只读接口，输出主题、回复、正确答案、服务端生成的 App 链接、可选原文链接、`evidenceId`、`answerability` 和 requestId provenance。它不会调用或回退到 `/api/v1/ask`。本地 AI 应基于证据自行生成回答，在内部用 `evidenceId` 绑定结论，但用户可见引用必须以完整话题标题作为链接文字；`unanswerable` 时不得编造结论，`partial` 时必须说明证据局限。

## ask

使用 App 100 既有的服务端社区知识问答。该命令为兼容路径，与 `rag retrieve` 相互独立：

```bash
apexcn ask "Oracle APEX 如何调用 REST API？" --json
apexcn ask "ORDS OAuth2 Bearer token 怎么生成？" --top-k 3 --json
apexcn ask "最近 ORDS API 有哪些更新？" --tag ORDS --from 2026-07-01 --to 2026-07-05 --top-k 5 --json
apexcn ask "Oracle APEX 如何调用 REST API？" --format text
```

带 `--category-id`、`--from/--to` 或 `--tag` 的 filtered ask 会按范围返回 scoped references、`confidence`、`limitations` 和 `filters`。在服务端契约变更前，不要把 filtered ask 当作完整 RAG 生成回答。

问答引用只保留服务端返回的绝对 App 链接。CLI 不补全相对链接，也不生成 APEX checksum；仅当服务端返回绝对的请求页面地址时，问答响应才保留 `requestUrl`。原文链接始终单独保留为 `originalUrl`。JSON 中的每条引用及 `provenance.sources` 均包含完整 `title`、`communityUrl` 和 `evidenceId`；本地 AI 应以完整标题作为用户可见链接文字，不得只显示 `S1`、`S4`。

## 常用组合

查看当前命令和安全提示：

```bash
apexcn commands --json
apexcn commands --json-schema
```

本地资料包 BM25 检索：

```bash
apexcn collection index --dir ./collection --json
apexcn collection query --dir ./collection "ORDS 认证失败" --top-k 5 --explain --json
apexcn collection stats --dir ./collection --json
```

搜索后查看第一条：

```bash
apexcn search "REST API" --page-size 5 --json
apexcn topic view 30354 --json
```

发帖前确认板块：

```bash
apexcn category list --json
apexcn topic create --category-id 4 --title "标题" --content-file ./post.md --preview
apexcn confirm <operation-id> --yes --json
```

删除前确认标题：

```bash
apexcn topic view 30549 --json
apexcn topic delete 30549 --if-version 2 --confirm-title "完整标题" --preview
apexcn confirm <operation-id> --yes --json
```

## API 写操作 dry-run 分类

一键安装脚本不接收参数，也没有 dry-run。CLI API `--preview` 用于创建带操作编号的社区写入预览，`--dry-run` 只打印请求但不保存待确认操作，同时传两者时以 `--dry-run` 为准。预览覆盖 `topic create/update/edit/delete`、`reply create/update/edit/delete/mark-answer/unmark-answer`、话题或回复目标的 `favorite add/remove` 和 `subscription add/remove`；话题收藏与订阅在未传 `--preview` 时保持直接执行。别名 `thread` 和 `post` 继承同样分类。`ask` 虽然使用 POST，但属于只读问答，不纳入写操作预览。创建话题必须显式传 `--category-id`；编辑、删除和正确答案操作必须使用刚读取的 `--if-version`；删除话题还必须传精确的 `--confirm-title`。

## 内容语言

内容读取命令支持 `--lang zh-cn|en`。搜索、ask、research、RAG 检索、个人搜索及按查询构建知识集会按原始输入自动选择语言：含汉字且不含日文假名或韩文字母时返回中文，其余返回英文；显式 `--lang` 优先。没有问题或查询的命令保持中文默认。检索关键词和历史上下文不覆盖当前提问的语言。文章使用服务器保存的对应语言版本。缺少所请求语言版本的文章会在列表分页前排除，直接读取时返回对应语言的不可用错误；STALE 表示仍可读取已保存的对应语言版本，但需刷新。CLI 不改写或翻译用户原稿、回复及代码字面量。续页必须使用同一语言及过滤参数，跨语言游标返回 INVALID_CURSOR_LANGUAGE。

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

`collection build/favorites` 保存请求语言与服务器返回的contentLanguage及translationStatus；sync自动重放源语言。旧集合无语言元数据时保持中文默认。`ask` 在拼接 --context 前按当前问题选择回答和引用语言；显式 --lang 优先。写入、认证、管理员、升级和本地诊断命令没有内容语言选项。
