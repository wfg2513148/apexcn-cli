import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { Command } from "commander";
import { currentCliOperation } from "../src/core/request-context.js";
import { createProgram } from "../src/index.js";

const packageVersion = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;
const testConfigRoots = new Set<string>();

async function tempConfigPath() {
  const dir = await mkdtemp(join(tmpdir(), "apexcn-content-"));
  testConfigRoots.add(dir);
  return join(dir, ".apexcn", "config.json");
}

async function configuredProgram(fetchImpl: typeof fetch, inputOptions: { readStdin?: () => Promise<string>; isStdinTTY?: () => boolean } = {}) {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const configPath = await tempConfigPath();
  vi.stubGlobal("fetch", vi.fn(fetchImpl));
  const program = createProgram({
    configPath,
    stdout: (text) => stdout.push(text),
    stderr: (text) => stderr.push(text),
    ...inputOptions
  });
  await program.parseAsync([
    "node",
    "apexcn",
    "auth",
    "set-token",
    "--token",
    "abcdefghijklmnopqrstuvwxyz",
    "--base-url",
    "https://oracleapex.cn/ords/test",
    "--profile",
    "test@oci"
  ]);
  stdout.length = 0;
  return { program, stdout, stderr, fetch: vi.mocked(fetch), configPath };
}

function withOwnedTopic(fetchImpl: typeof fetch, topicId = 42, userId = 1, authorId = userId): typeof fetch {
  return async (input, init) => {
    const url = String(input);
    if (url.endsWith("/api/v1/me")) {
      return Response.json({ user: { id: userId }, requestId: "req-me" });
    }
    if (url.endsWith(`/api/v1/topics/${topicId}`) && !init?.method) {
      return Response.json({ topic: { id: topicId, createdBy: authorId }, requestId: "req-topic-owner" });
    }
    return fetchImpl(input, init);
  };
}

function exitOverrideTree(command: Command): void {
  command.exitOverride((error) => {
    throw error;
  });
  for (const child of command.commands) {
    exitOverrideTree(child);
  }
}

function leafCommandPaths(command: Command, prefix: string[] = [], includeCurrent = false): string[] {
  const aliases = command.aliases();
  const names = [command.name(), ...aliases];
  const nextPrefixes = includeCurrent ? names.map((name) => [...prefix, name]) : [prefix];
  const current = hasActionHandler(command) ? nextPrefixes.map((parts) => parts.join(" ")).filter(Boolean) : [];
  if (command.commands.length === 0) {
    return current.length > 0 ? current : nextPrefixes.map((parts) => parts.join(" ")).filter(Boolean);
  }
  return [
    ...current,
    ...nextPrefixes.flatMap((parts) => command.commands.flatMap((child) => leafCommandPaths(child, parts, true)))
  ];
}

function hasActionHandler(command: Command): boolean {
  return Boolean((command as unknown as { _actionHandler?: unknown })._actionHandler);
}

function leafCommand(program: Command, path: string): Command {
  let current = program;
  for (const part of path.split(" ")) {
    const next = current.commands.find((command) => command.name() === part || command.aliases().includes(part));
    if (!next) {
      throw new Error(`Command not found: ${path}`);
    }
    current = next;
  }
  return current;
}

const apiDryRunCommands = [
  "topic create",
  "topic update",
  "topic edit",
  "topic delete",
  "thread create",
  "thread update",
  "thread edit",
  "thread delete",
  "reply create",
  "reply update",
  "reply edit",
  "reply delete",
  "reply mark-answer",
  "reply unmark-answer",
  "post create",
  "post update",
  "post edit",
  "post delete",
  "post mark-answer",
  "post unmark-answer",
  "favorite add",
  "favorite remove",
  "subscription add",
  "subscription remove"
].sort();

const neverApiDryRunCommands = [
  "update",
  "auth set-token",
  "auth list",
  "auth use",
  "auth remove",
  "auth show",
  "auth logout",
  "auth audit",
  "admin list",
  "admin operations",
  "admin operations-v2",
  "collection build",
  "collection automation plan",
  "collection automation run",
  "collection export",
  "collection favorites",
  "collection import",
  "collection index",
  "collection query",
  "collection restore",
  "collection stats",
  "collection sync",
  "collection verify",
  "collection verify-bundle",
  "commands",
  "confirm",
  "doctor",
  "doctor snapshot",
  "draft delete",
  "draft export",
  "draft import",
  "draft list",
  "draft reply",
  "draft question",
  "draft restore",
  "guide",
  "me",
  "me capabilities",
  "me dashboard",
  "me favorites",
  "me inbox",
  "me notifications",
  "me privacy",
  "me replies",
  "me rules",
  "me search",
  "me stats",
  "me subscriptions",
  "me topics",
  "category list",
  "rag retrieve",
  "research",
  "review reply",
  "review topic",
  "schema bundle",
  "schema list",
  "schema show",
  "search",
  "stats category",
  "stats tag",
  "stats topic",
  "topic list",
  "topic recent",
  "topic view",
  "thread list",
  "thread recent",
  "thread view",
  "ask",
  "workflow approve",
  "workflow audit-log",
  "workflow diff",
  "workflow export",
  "workflow policy init",
  "workflow plan",
  "workflow run",
  "workflow verify",
  "workflow verify-bundle"
].sort();

describe("content commands", () => {
  afterEach(async () => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    process.exitCode = undefined;
    delete process.env.APEXCN_HTTP_TIMEOUT_MS;
    delete process.env.APEXCN_ERROR_FORMAT;
    await Promise.all([...testConfigRoots].map((root) => rm(root, { recursive: true, force: true })));
    testConfigRoots.clear();
  });

  test("category list prints categories as JSON", async () => {
    const { program, stdout, fetch } = await configuredProgram(async () =>
      Response.json({ items: [{ id: 2, name: "APEX 进阶技巧", canCreateTopic: true }], requestId: "req-cat" })
    );

    await program.parseAsync(["node", "apexcn", "category", "list", "--json"]);

    expect(fetch).toHaveBeenLastCalledWith(
      "https://oracleapex.cn/ords/test/api/v1/categories",
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: "Bearer abcdefghijklmnopqrstuvwxyz" }) })
    );
    expect(JSON.parse(stdout.join(""))).toEqual({
      items: [{ id: 2, name: "APEX 进阶技巧", canCreateTopic: true }],
      requestId: "req-cat"
    });
  });

  test("category list supports explicit output formats", async () => {
    const categoryPayload = { items: [{ id: 2, name: "APEX 进阶技巧", canCreateTopic: true }], requestId: "req-cat" };
    const cases = [
      { argv: ["node", "apexcn", "category", "list", "--format", "json"], expected: `${JSON.stringify(categoryPayload)}\n` },
      { argv: ["node", "apexcn", "category", "list", "--format", "pretty"], expected: `${JSON.stringify(categoryPayload, null, 2)}\n` },
      { argv: ["node", "apexcn", "category", "list", "--format", "text"], expected: "2\tAPEX 进阶技巧\n" },
      { argv: ["node", "apexcn", "category", "list", "--json", "--format", "pretty"], expected: `${JSON.stringify(categoryPayload, null, 2)}\n` }
    ];

    for (const item of cases) {
      const { program, stdout } = await configuredProgram(async () => Response.json(categoryPayload));

      await program.parseAsync(item.argv);

      expect(stdout.join("")).toBe(item.expected);
      vi.unstubAllGlobals();
    }
  });

  test("category list text output is empty for empty lists and sanitizes fields", async () => {
    const cases = [
      { payload: { items: [] }, expected: "" },
      { payload: { items: [{ id: 2, name: "APEX\t进阶\n技巧" }] }, expected: "2\tAPEX 进阶 技巧\n" }
    ];

    for (const item of cases) {
      const { program, stdout } = await configuredProgram(async () => Response.json(item.payload));

      await program.parseAsync(["node", "apexcn", "category", "list", "--format", "text"]);

      expect(stdout.join("")).toBe(item.expected);
      vi.unstubAllGlobals();
    }
  });

  test("stats commands call aggregate API endpoints", async () => {
    const responses: Record<string, unknown> = {
      "/api/v1/category-stats": { kind: "category-stats", items: [{ id: 4, name: "APEX", topicCount: 2, replyCount: 3, featuredCount: 1 }], requestId: "req-cat-stats" },
      "/api/v1/topic-stats": { kind: "topic-stats", topicCount: 10, featuredTopicCount: 2, tagCounts: [{ tag: "ORDS", topicCount: 3 }], requestId: "req-topic-stats" },
      "/api/v1/topic-stats?tag=ORDS&fromDate=2026-07-01&top=10": { kind: "topic-stats", tag: "ORDS", topicCount: 3, featuredTopicCount: 1, requestId: "req-topic-tag" },
      "/api/v1/tag-stats?fromDate=2026-07-01&toDate=2026-07-05&top=20": { kind: "tag-stats", items: [{ tag: "ORDS", topicCount: 3, matchMode: "exact" }], requestId: "req-tag-stats" }
    };
    const fetchImpl = vi.fn(async (url: string | URL | Request) => {
      const href = String(url);
      const key = href.replace("https://oracleapex.cn/ords/test", "");
      return Response.json(responses[key] ?? { error: { message: `unexpected ${key}` } }, { status: responses[key] ? 200 : 500 });
    });

    const category = await configuredProgram(fetchImpl as typeof fetch);
    await category.program.parseAsync(["node", "apexcn", "stats", "category", "--format", "text"]);
    expect(category.stdout.join("")).toBe("4\tAPEX\t2\t3\t1\n");

    const topic = await configuredProgram(fetchImpl as typeof fetch);
    await topic.program.parseAsync(["node", "apexcn", "stats", "topic", "--json"]);
    expect(JSON.parse(topic.stdout.join("")).topicCount).toBe(10);

    const topicTag = await configuredProgram(fetchImpl as typeof fetch);
    await topicTag.program.parseAsync(["node", "apexcn", "stats", "topic", "--tag", "ORDS", "--from", "2026-07-01", "--top", "10", "--json"]);
    expect(JSON.parse(topicTag.stdout.join("")).tag).toBe("ORDS");

    const tag = await configuredProgram(fetchImpl as typeof fetch);
    await tag.program.parseAsync(["node", "apexcn", "stats", "tag", "--from-date", "2026-07-01", "--to-date", "2026-07-05", "--top", "20", "--format", "text"]);
    expect(tag.stdout.join("")).toBe("ORDS\t3\texact\n");

    expect(fetchImpl).toHaveBeenCalledWith("https://oracleapex.cn/ords/test/api/v1/category-stats", expect.any(Object));
    expect(fetchImpl).toHaveBeenCalledWith("https://oracleapex.cn/ords/test/api/v1/topic-stats", expect.any(Object));
    expect(fetchImpl).toHaveBeenCalledWith("https://oracleapex.cn/ords/test/api/v1/topic-stats?tag=ORDS&fromDate=2026-07-01&top=10", expect.any(Object));
    expect(fetchImpl).toHaveBeenCalledWith("https://oracleapex.cn/ords/test/api/v1/tag-stats?fromDate=2026-07-01&toDate=2026-07-05&top=20", expect.any(Object));
  });

  test.each(["en", "zh-cn", undefined])("stats tag preserves exact statistics and filters with lang %s", async (lang) => {
    const rows = [
      { tag: "APEX Tips", topicCount: 278 },
      { tag: "性能优化", topicCount: 22, label: "Performance Tuning", translationStatus: "APPROVED" },
      { tag: "同名", topicCount: 5, label: "同名", translationStatus: "APPROVED" },
      { tag: "待审", topicCount: 4, label: "Draft", translationStatus: "PENDING" },
      { tag: "驳回", topicCount: 3, label: "Rejected", translationStatus: "REJECTED" },
      { tag: "回退", topicCount: 2, label: "Fallback", translationStatus: "FALLBACK" }
    ];
    const data = {
      items: rows.map(row => ({ ...row, matchMode: "exact" })),
      tagItems: [{ key: "性能优化", label: "Performance Tuning", language: "en", translationStatus: "APPROVED" }]
    };
    for (const format of ["text", "json"]) {
      const cli = await configuredProgram(async () => Response.json(data));
      await cli.program.parseAsync(["node", "apexcn", "stats", "tag", ...(lang ? ["--lang", lang] : []),
        "--from", "2026-07-01", "--to", "2026-07-05", "--limit", "10", "--format", format]);
      expect(cli.fetch).toHaveBeenCalledWith(
        `https://oracleapex.cn/ords/test/api/v1/tag-stats?${lang ? `lang=${lang}&` : ""}fromDate=2026-07-01&toDate=2026-07-05&limit=10`, expect.any(Object));
      const output = cli.stdout.join("");
      if (format === "json") expect(JSON.parse(output)).toEqual(data);
      else expect(output).toBe(rows.map((row, index) =>
        `${lang === "en" && index === 1 ? "Performance Tuning (性能优化)" : row.tag}\t${row.topicCount}\texact\n`).join(""));
    }
  });

  test("stats tag rejects unsupported languages before requesting data", async () => {
    const cli = await configuredProgram(async () => Response.json({}));
    cli.program.commands.find(c => c.name() === "stats")!.commands.find(c => c.name() === "tag")!.exitOverride();
    await expect(cli.program.parseAsync(["node", "apexcn", "stats", "tag", "--lang", "fr", "--json"]))
      .rejects.toMatchObject({ exitCode: 1 });
    expect(cli.fetch).not.toHaveBeenCalled();
  });

  test("English topic list filters by canonical tag and preserves the tags CSV", async () => {
    const data = { items: [{ id: 42, tags: "APEX Tips, 性能优化" }] };
    for (const tag of ["APEX Tips", "性能优化"]) {
      const cli = await configuredProgram(async () => Response.json(data));
      await cli.program.parseAsync(["node", "apexcn", "topic", "list", "--lang", "en", "--tag", tag, "--json"]);
      expect(new URL(String(cli.fetch.mock.calls[0][0])).searchParams.get("tag")).toBe(tag);
      expect(JSON.parse(cli.stdout.join("")).items).toEqual(data.items);
    }
  });

  test("admin list calls public admin directory endpoint", async () => {
    const { program, stdout, fetch } = await configuredProgram(async () =>
      Response.json({ kind: "admin-list", items: [{ id: 1, nickname: "Admin", roleName: "Administrator", roleLevel: 10, publicContacts: [{ type: "site", value: "https://example.com" }] }], requestId: "req-admin" })
    );

    await program.parseAsync(["node", "apexcn", "admin", "list", "--format", "text"]);

    expect(fetch).toHaveBeenLastCalledWith("https://oracleapex.cn/ords/test/api/v1/admin-list", expect.any(Object));
    expect(stdout.join("")).toBe("1\tAdmin\tAdministrator\t10\tsite:https://example.com\n");
  });

  test("admin operations forwards bounded filters and preserves the JSON contract", async () => {
    const payload = {
      kind: "admin-operations",
      schemaVersion: 1,
      requestId: "req_admin_ops",
      window: { from: "2026-07-01", to: "2026-07-07", days: 7 },
      filter: { client: "apexcn-cli", limit: 10, user: { id: 42, nickname: "Alice" } },
      totals: { calls: 7, successCount: 5, failureCount: 2 },
      daily: [{ date: "2026-07-01", calls: 7, successCount: 5, failureCount: 2 }],
      operations: [{ route: "/api/v1/search", operation: "search", calls: 7, successCount: 5, failureCount: 2 }],
      errors: [{ httpStatus: 400, errorCode: "VALIDATION_ERROR", route: "/api/v1/search", operation: "search", calls: 2 }],
      keywords: [{ date: "2026-07-01", route: "/api/v1/search", operation: "search", keyword: "apex", calls: 3 }]
    };
    const { program, stdout, fetch } = await configuredProgram(async () => Response.json(payload));

    await program.parseAsync([
      "node", "apexcn", "admin", "operations",
      "--from", "2026-07-01",
      "--to", "2026-07-07",
      "--user-id", "42",
      "--limit", "10",
      "--json"
    ]);

    expect(fetch).toHaveBeenLastCalledWith(
      "https://oracleapex.cn/ords/test/api/v1/admin/operations?from=2026-07-01&to=2026-07-07&userId=42&limit=10",
      expect.objectContaining({
        headers: expect.objectContaining({
          "X-APEXCN-Client": `apexcn-cli/${packageVersion}`,
          "X-APEXCN-CLI-Operation": "admin_operations"
        })
      })
    );
    expect(JSON.parse(stdout.join(""))).toEqual(payload);
  });

  test("admin operations prints all aggregate sections as stable text", async () => {
    const { program, stdout } = await configuredProgram(async () => Response.json({
      kind: "admin-operations",
      schemaVersion: 1,
      requestId: "req_admin_ops",
      window: { from: "2026-07-01", to: "2026-07-07", days: 7 },
      filter: { client: "apexcn-cli", limit: 20, user: { id: 42, nickname: "Alice" } },
      totals: { calls: 7, successCount: 5, failureCount: 2 },
      daily: [{ date: "2026-07-01", calls: 7, successCount: 5, failureCount: 2 }],
      operations: [{ route: "/api/v1/search", operation: "search", calls: 7, successCount: 5, failureCount: 2 }],
      errors: [{ httpStatus: 400, errorCode: "VALIDATION_ERROR", route: "/api/v1/search", operation: "search", calls: 2 }],
      keywords: [{ date: "2026-07-01", route: "/api/v1/search", operation: "search", keyword: "apex", calls: 3 }]
    }));

    await program.parseAsync(["node", "apexcn", "admin", "operations", "--format", "text"]);

    expect(stdout.join("")).toBe([
      "Summary:",
      "window: 2026-07-01 to 2026-07-07 (7 days)",
      "client: apexcn-cli",
      "user: 42 Alice",
      "calls: 7",
      "success: 5",
      "failures: 2",
      "Daily:",
      "2026-07-01\t7\t5\t2",
      "Operations:",
      "search\t/api/v1/search\t7\t5\t2",
      "Errors:",
      "400\tVALIDATION_ERROR\tsearch\t/api/v1/search\t2",
      "Keywords:",
      "2026-07-01\tapex\tsearch\t/api/v1/search\t3",
      "requestId: req_admin_ops",
      ""
    ].join("\n"));
  });

  test("admin operations prints explicit empty aggregate sections", async () => {
    const { program, stdout } = await configuredProgram(async () => Response.json({
      kind: "admin-operations",
      schemaVersion: 1,
      requestId: "req_admin_empty",
      window: { from: "2026-07-01", to: "2026-07-07", days: 7 },
      filter: { client: "apexcn-cli", limit: 20 },
      totals: { calls: 0, successCount: 0, failureCount: 0 },
      daily: [],
      operations: [],
      errors: [],
      keywords: []
    }));

    await program.parseAsync(["node", "apexcn", "admin", "operations", "--format", "text"]);

    expect(stdout.join("")).toContain("user: all\n");
    expect(stdout.join("")).toContain("Daily:\n(none)\nOperations:\n(none)\nErrors:\n(none)\nKeywords:\n(none)\n");
    expect(stdout.join("")).toContain("requestId: req_admin_empty\n");
  });

  test("admin operations rejects invalid limits before making API requests", async () => {
    for (const limit of ["0", "101"]) {
      const { program, stdout, stderr, fetch } = await configuredProgram(async () => Response.json({}));
      exitOverrideTree(program);

      await expect(program.parseAsync(["node", "apexcn", "admin", "operations", "--limit", limit])).rejects.toMatchObject({
        code: "commander.invalidArgument"
      });

      expect(fetch).not.toHaveBeenCalled();
      expect(stdout.join("")).toBe("");
      expect(stderr.join("")).toContain("Expected --limit to be between 1 and 100");
      vi.unstubAllGlobals();
    }
  });

  test("admin operations accepts limit boundary values", async () => {
    for (const limit of [1, 100]) {
      const { program, fetch } = await configuredProgram(async () => Response.json({
        kind: "admin-operations",
        schemaVersion: 1,
        requestId: `req_admin_limit_${limit}`,
        window: { from: "2026-07-01", to: "2026-07-07", days: 7 },
        filter: { client: "apexcn-cli", limit },
        totals: { calls: 0, successCount: 0, failureCount: 0 },
        daily: [],
        operations: [],
        errors: [],
        keywords: []
      }));

      await program.parseAsync(["node", "apexcn", "admin", "operations", "--limit", String(limit), "--json"]);

      expect(fetch).toHaveBeenCalledWith(
        `https://oracleapex.cn/ords/test/api/v1/admin/operations?limit=${limit}`,
        expect.any(Object)
      );
      vi.unstubAllGlobals();
    }
  });

  test("admin operations rejects reversed and over-90-day windows before loading a profile", async () => {
    const cases = [
      { from: "2026-07-02", to: "2026-07-01", message: "--from must be earlier than or equal to --to" },
      { from: "2026-01-01", to: "2026-04-01", message: "Admin operations date range must not exceed 90 days" }
    ];

    for (const item of cases) {
      const stdout: string[] = [];
      const stderr: string[] = [];
      vi.stubGlobal("fetch", vi.fn());
      const program = createProgram({
        configPath: await tempConfigPath(),
        stdout: (text) => stdout.push(text),
        stderr: (text) => stderr.push(text)
      });

      await program.parseAsync([
        "node", "apexcn", "admin", "operations",
        "--from", item.from,
        "--to", item.to
      ]);

      expect(fetch).not.toHaveBeenCalled();
      expect(stdout.join("")).toBe("");
      expect(stderr.join("")).toBe(`${item.message}\n`);
      expect(stderr.join("")).not.toContain("No active profile");
      expect(process.exitCode).toBe(1);
      process.exitCode = undefined;
      vi.unstubAllGlobals();
    }
  });

  test("admin operations accepts an inclusive 90-day window", async () => {
    const { program, fetch } = await configuredProgram(async () => Response.json({
      kind: "admin-operations",
      schemaVersion: 1,
      requestId: "req_admin_90_days",
      window: { from: "2026-01-01", to: "2026-03-31", days: 90 },
      filter: { client: "apexcn-cli", limit: 20 },
      totals: { calls: 0, successCount: 0, failureCount: 0 },
      daily: [],
      operations: [],
      errors: [],
      keywords: []
    }));

    await program.parseAsync([
      "node", "apexcn", "admin", "operations",
      "--from", "2026-01-01",
      "--to", "2026-03-31",
      "--json"
    ]);

    expect(fetch).toHaveBeenCalledWith(
      "https://oracleapex.cn/ords/test/api/v1/admin/operations?from=2026-01-01&to=2026-03-31",
      expect.any(Object)
    );
  });

  test("admin operations requires --from and --to together before loading a profile", async () => {
    for (const argv of [
      ["--from", "2026-07-01"],
      ["--to", "2026-07-07"]
    ]) {
      const stdout: string[] = [];
      const stderr: string[] = [];
      vi.stubGlobal("fetch", vi.fn());
      const program = createProgram({
        configPath: await tempConfigPath(),
        stdout: (text) => stdout.push(text),
        stderr: (text) => stderr.push(text)
      });

      await program.parseAsync(["node", "apexcn", "admin", "operations", ...argv]);

      expect(fetch).not.toHaveBeenCalled();
      expect(stdout.join("")).toBe("");
      expect(stderr.join("")).toBe("--from and --to must be provided together\n");
      expect(stderr.join("")).not.toContain("No active profile");
      expect(process.exitCode).toBe(1);
      process.exitCode = undefined;
      vi.unstubAllGlobals();
    }
  });

  test("API requests use canonical command operations for direct and aliased command paths", async () => {
    const { program, stdout, fetch, configPath } = await configuredProgram(async (input) => {
      const url = String(input);
      if (url.includes("/api/v1/search")) {
        return Response.json({ items: [], requestId: "req-search" });
      }
      return Response.json({ topic: { id: 42, title: "Topic" }, requestId: "req-topic" });
    });

    await program.parseAsync(["node", "apexcn", "--config", configPath, "search", "APEX", "--json"]);
    expect(fetch).toHaveBeenLastCalledWith(
      expect.stringContaining("/api/v1/search"),
      expect.objectContaining({ headers: expect.objectContaining({ "X-APEXCN-CLI-Operation": "search" }) })
    );
    expect(currentCliOperation()).toBeUndefined();

    stdout.length = 0;
    await program.parseAsync(["thread", "view", "42", "--json"], { from: "user" });
    expect(fetch).toHaveBeenLastCalledWith(
      expect.stringContaining("/api/v1/topics/42"),
      expect.objectContaining({ headers: expect.objectContaining({ "X-APEXCN-CLI-Operation": "topic_view" }) })
    );
    expect(currentCliOperation()).toBeUndefined();
  });

  test("API requests use the leaf operation when parent options precede a subcommand", async () => {
    const { program, fetch } = await configuredProgram(async () => Response.json({
      kind: "me-stats",
      topicCount: 1,
      replyCount: 2,
      requestId: "req_me_stats"
    }));

    await program.parseAsync(["node", "apexcn", "me", "--json", "stats"]);

    expect(fetch).toHaveBeenLastCalledWith(
      expect.stringContaining("/api/v1/me/stats"),
      expect.objectContaining({ headers: expect.objectContaining({ "X-APEXCN-CLI-Operation": "me_stats" }) })
    );
    expect(currentCliOperation()).toBeUndefined();
  });

  test("admin operations emits structured errors for --format json", async () => {
    for (const status of [401, 403, 429, 500]) {
      const requestId = `req_admin_${status}`;
      const { program, stdout, stderr } = await configuredProgram(async () => Response.json({
        error: {
          code: status === 403 ? "FORBIDDEN" : "ADMIN_OPERATIONS_ERROR",
          message: `admin operations failed with ${status}`,
          requestId,
          retryAfterSeconds: status === 429 ? 5 : undefined
        }
      }, { status }));

      await program.parseAsync(["node", "apexcn", "admin", "operations", "--format", "json"]);

      expect(stdout.join("")).toBe("");
      expect(JSON.parse(stderr.join(""))).toEqual(expect.objectContaining({
        ok: false,
        error: expect.objectContaining({ type: "http", status, requestId, exitCode: 1 })
      }));
      expect(stderr.join("").trim().split("\n")).toHaveLength(1);
      expect(process.exitCode).toBe(1);
      process.exitCode = undefined;
      vi.unstubAllGlobals();
    }
  });

  test("admin operations emits structured local and profile errors for --format json", async () => {
    for (const argv of [
      ["--from", "2026-07-01"],
      []
    ]) {
      const stdout: string[] = [];
      const stderr: string[] = [];
      const program = createProgram({
        configPath: await tempConfigPath(),
        stdout: (text) => stdout.push(text),
        stderr: (text) => stderr.push(text)
      });

      await program.parseAsync(["node", "apexcn", "admin", "operations", ...argv, "--format", "json"]);

      expect(stdout.join("")).toBe("");
      expect(JSON.parse(stderr.join(""))).toEqual(expect.objectContaining({
        ok: false,
        error: expect.objectContaining({ type: argv.length > 0 ? "validation" : "no-profile", exitCode: 1 })
      }));
      expect(process.exitCode).toBe(1);
      process.exitCode = undefined;
    }
  });

  test("category list prints clean errors for non-JSON API failures", async () => {
    const { program, stdout, stderr, fetch } = await configuredProgram(async () =>
      new Response("<html>outage</html>", {
        status: 502,
        statusText: "Bad Gateway",
        headers: { "x-request-id": "req-html" }
      })
    );

    await program.parseAsync(["node", "apexcn", "category", "list"]);

    expect(fetch).toHaveBeenCalledOnce();
    expect(stdout.join("")).toBe("");
    expect(stderr.join("")).toContain("HTTP 502: Bad Gateway requestId=req-html\n");
    expect(stderr.join("")).toContain("server failed to complete");
    expect(stderr.join("")).toContain("apexcn doctor --json");
    expect(stderr.join("")).not.toContain("SyntaxError");
    expect(stderr.join("")).not.toContain("<html>");
    expect(process.exitCode).toBe(1);
  });

  test("category list redacts the active token from API error messages", async () => {
    const { program, stdout, stderr, fetch } = await configuredProgram(async () =>
      Response.json(
        { error: { message: "token abcdefghijklmnopqrstuvwxyz is not allowed", requestId: "req-token" } },
        { status: 403 }
      )
    );

    await program.parseAsync(["node", "apexcn", "category", "list"]);

    expect(fetch).toHaveBeenCalledOnce();
    expect(stdout.join("")).toBe("");
    expect(stderr.join("")).toContain("HTTP 403: token [redacted] is not allowed requestId=req-token\n");
    expect(stderr.join("")).toContain("apexcn auth audit --json");
    expect(stderr.join("")).not.toContain("abcdefghijklmnopqrstuvwxyz");
    expect(process.exitCode).toBe(1);
  });

  test("rate-limit errors include retry timing in text and JSON stderr", async () => {
    const textCase = await configuredProgram(async () =>
      Response.json({ error: { message: "Too many requests", requestId: "req-rate", retryAfterSeconds: 12, windowSeconds: 60 } }, { status: 429 })
    );

    await textCase.program.parseAsync(["node", "apexcn", "search", "APEX"]);

    expect(textCase.stdout.join("")).toBe("");
    expect(textCase.stderr.join("")).toContain("HTTP 429: Too many requests requestId=req-rate retryAfterSeconds=12 windowSeconds=60 Retry after 12s.\n");
    expect(textCase.stderr.join("")).toContain("Wait at least 12 seconds");
    expect(process.exitCode).toBe(1);

    process.exitCode = undefined;
    vi.unstubAllGlobals();

    const jsonCase = await configuredProgram(async () =>
      Response.json({ error: { message: "Too many requests", requestId: "req-rate", retryAfterSeconds: "9", windowSeconds: "30" } }, { status: 429 })
    );

    await jsonCase.program.parseAsync(["node", "apexcn", "search", "APEX", "--json"]);

    expect(JSON.parse(jsonCase.stderr.join(""))).toEqual({
      ok: false,
      error: expect.objectContaining({
        type: "http",
        message: "Too many requests",
        status: 429,
        requestId: "req-rate",
        retryAfterSeconds: 9,
        windowSeconds: 30,
        exitCode: 1
      })
    });
    expect(JSON.parse(jsonCase.stderr.join("")).error.remediation.code).toBe("RATE_LIMIT_BACKOFF");
  });

  test("category list can print API errors as JSON", async () => {
    process.env.APEXCN_ERROR_FORMAT = "json";
    const { program, stdout, stderr, fetch } = await configuredProgram(async () =>
      Response.json(
        { error: { message: "token abcdefghijklmnopqrstuvwxyz is not allowed", requestId: "req-token" } },
        { status: 403 }
      )
    );

    await program.parseAsync(["node", "apexcn", "category", "list"]);

    expect(fetch).toHaveBeenCalledOnce();
    expect(stdout.join("")).toBe("");
    expect(JSON.parse(stderr.join(""))).toEqual({
      ok: false,
      error: expect.objectContaining({
        type: "http",
        message: "token [redacted] is not allowed",
        status: 403,
        requestId: "req-token",
        exitCode: 1
      })
    });
    expect(JSON.parse(stderr.join("")).error.remediation.code).toBe("PERMISSION_DENIED");
    expect(stderr.join("")).not.toContain("abcdefghijklmnopqrstuvwxyz");
    expect(process.exitCode).toBe(1);
  });

  test("category list can print missing profile errors as JSON", async () => {
    process.env.APEXCN_ERROR_FORMAT = "json";
    const stdout: string[] = [];
    const stderr: string[] = [];
    vi.stubGlobal("fetch", vi.fn());
    const program = createProgram({
      configPath: await tempConfigPath(),
      stdout: (text) => stdout.push(text),
      stderr: (text) => stderr.push(text)
    });

    await program.parseAsync(["node", "apexcn", "category", "list"]);

    expect(fetch).not.toHaveBeenCalled();
    expect(stdout.join("")).toBe("");
    expect(JSON.parse(stderr.join(""))).toEqual({
      ok: false,
      error: {
        type: "no-profile",
        message: "No active profile",
        exitCode: 1
      }
    });
    expect(process.exitCode).toBe(1);
  });

  test("category list can print config errors as JSON", async () => {
    process.env.APEXCN_ERROR_FORMAT = "json";
    const configPath = await tempConfigPath();
    await mkdir(dirname(configPath), { recursive: true });
    await writeFile(configPath, "{not-json", "utf8");
    const stdout: string[] = [];
    const stderr: string[] = [];
    vi.stubGlobal("fetch", vi.fn());
    const program = createProgram({
      configPath,
      stdout: (text) => stdout.push(text),
      stderr: (text) => stderr.push(text)
    });

    await program.parseAsync(["node", "apexcn", "category", "list"]);

    expect(fetch).not.toHaveBeenCalled();
    expect(stdout.join("")).toBe("");
    expect(JSON.parse(stderr.join(""))).toEqual({
      ok: false,
      error: {
        type: "config",
        message: `Invalid config file: ${configPath}. Run apexcn auth set-token to reconfigure.`,
        exitCode: 1
      }
    });
    expect(stderr.join("")).not.toContain("SyntaxError");
    expect(process.exitCode).toBe(1);
  });

  test("category list prints clean errors for network failures", async () => {
    const { program, stdout, stderr, fetch } = await configuredProgram(async () => {
      throw new TypeError("fetch failed");
    });

    await program.parseAsync(["node", "apexcn", "category", "list"]);

    expect(fetch).toHaveBeenCalledOnce();
    expect(stdout.join("")).toBe("");
    expect(stderr.join("")).toContain("Network error: failed to reach https://oracleapex.cn/ords/test/api/v1/categories\n");
    expect(stderr.join("")).toContain("apexcn doctor --json");
    expect(stderr.join("")).not.toContain("TypeError");
    expect(stderr.join("")).not.toContain("fetch failed");
    expect(stderr.join("")).not.toContain("src/");
    expect(process.exitCode).toBe(1);
  });

  test("category list can print network errors as JSON", async () => {
    process.env.APEXCN_ERROR_FORMAT = "json";
    const { program, stdout, stderr, fetch } = await configuredProgram(async () => {
      throw new TypeError("fetch failed");
    });

    await program.parseAsync(["node", "apexcn", "category", "list"]);

    expect(fetch).toHaveBeenCalledOnce();
    expect(stdout.join("")).toBe("");
    expect(JSON.parse(stderr.join(""))).toEqual({
      ok: false,
      error: expect.objectContaining({
        type: "network",
        message: "Network error: failed to reach https://oracleapex.cn/ords/test/api/v1/categories",
        exitCode: 1
      })
    });
    expect(JSON.parse(stderr.join("")).error.remediation.code).toBe("NETWORK_UNREACHABLE");
    expect(stderr.join("")).not.toContain("TypeError");
    expect(stderr.join("")).not.toContain("fetch failed");
    expect(process.exitCode).toBe(1);
  });

  test("category list reports timeout failures from the default HTTP timeout", async () => {
    process.env.APEXCN_HTTP_TIMEOUT_MS = "5";
    const timeout = new Error("timed out");
    timeout.name = "TimeoutError";
    const { program, stdout, stderr, fetch } = await configuredProgram(async () => {
      throw timeout;
    });

    await program.parseAsync(["node", "apexcn", "category", "list"]);

    expect(fetch).toHaveBeenCalledOnce();
    expect(stdout.join("")).toBe("");
    expect(stderr.join("")).toContain("Request timed out after 5ms: https://oracleapex.cn/ords/test/api/v1/categories\n");
    expect(stderr.join("")).toContain("APEXCN_HTTP_TIMEOUT_MS");
    expect(stderr.join("")).not.toContain("abcdefghijklmnopqrstuvwxyz");
    expect(process.exitCode).toBe(1);
  });

  test("category list can print timeout errors as JSON", async () => {
    process.env.APEXCN_ERROR_FORMAT = "json";
    process.env.APEXCN_HTTP_TIMEOUT_MS = "5";
    const timeout = new Error("timed out");
    timeout.name = "TimeoutError";
    const { program, stdout, stderr, fetch } = await configuredProgram(async () => {
      throw timeout;
    });

    await program.parseAsync(["node", "apexcn", "category", "list"]);

    expect(fetch).toHaveBeenCalledOnce();
    expect(stdout.join("")).toBe("");
    expect(JSON.parse(stderr.join(""))).toEqual({
      ok: false,
      error: expect.objectContaining({
        type: "timeout",
        message: "Request timed out after 5ms: https://oracleapex.cn/ords/test/api/v1/categories",
        exitCode: 1
      })
    });
    expect(JSON.parse(stderr.join("")).error.remediation.code).toBe("REQUEST_TIMEOUT");
    expect(stderr.join("")).not.toContain("abcdefghijklmnopqrstuvwxyz");
    expect(process.exitCode).toBe(1);
  });

  test("search calls the keyword API with pageSize and date filters", async () => {
    const { program, stdout, fetch } = await configuredProgram(async () =>
      Response.json({ items: [{ id: 42, title: "APEX topic" }], page: { limit: 2 }, requestId: "req-search" })
    );

    await program.parseAsync(["node", "apexcn", "search", "APEX", "--page-size", "2", "--from-date", "2026-01-01", "--to-date", "2026-12-31", "--json"]);

    expect(fetch).toHaveBeenLastCalledWith(
      "https://oracleapex.cn/ords/test/api/v1/search?lang=en&keyword=APEX&pageSize=2&fromDate=2026-01-01&toDate=2026-12-31",
      expect.any(Object)
    );
    expect(JSON.parse(stdout.join("")).items[0].id).toBe(42);
  });

  test("search normalizes common ApexLang keyword variants", async () => {
    const { program, stdout, fetch } = await configuredProgram(async () =>
      Response.json({ items: [{ id: 42, title: "ApexLang topic" }], requestId: "req-search" })
    );

    await program.parseAsync(["node", "apexcn", "search", "APEX Lang", "--json"]);

    expect(fetch).toHaveBeenLastCalledWith(
      "https://oracleapex.cn/ords/test/api/v1/search?lang=en&keyword=ApexLang",
      expect.any(Object)
    );
    expect(JSON.parse(stdout.join("")).query).toEqual({
      keyword: "APEX Lang",
      normalizedKeyword: "ApexLang"
    });
  });

  test("search supports explicit output formats", async () => {
    const payload = {
      items: [
        { id: 42, title: "APEX topic", url: "https://oracleapex.cn/ords/f?p=100:14:::::P14_THREAD_ID:42&cs=checksum-42", originalUrl: "https://example.com/apex-topic" },
        { id: 43, title: "ORDS topic" }
      ],
      page: { limit: 2 },
      requestId: "req-search"
    };
    const enrichedPayload = {
      ...payload,
      kind: "search-results",
      schemaVersion: 1,
      provenance: {
        requestIds: ["req-search"],
        sources: [
          { id: 42, title: "APEX topic", url: "https://oracleapex.cn/ords/f?p=100:14:::::P14_THREAD_ID:42&cs=checksum-42", originalUrl: "https://example.com/apex-topic" },
          { id: 43, title: "ORDS topic" }
        ]
      }
    };
    const cases = [
      { argv: ["node", "apexcn", "search", "APEX", "--format", "json"], expected: `${JSON.stringify(enrichedPayload)}\n` },
      { argv: ["node", "apexcn", "search", "APEX", "--format", "pretty"], expected: `${JSON.stringify(enrichedPayload, null, 2)}\n` },
      {
        argv: ["node", "apexcn", "search", "APEX", "--format", "text"],
        expected: [
          ["42", "APEX topic", "", "", "", "", "", "", "", "", "", "https://oracleapex.cn/ords/f?p=100:14:::::P14_THREAD_ID:42&cs=checksum-42", "https://example.com/apex-topic"].join("\t"),
          ["43", "ORDS topic", "", "", "", "", "", "", "", "", "", "", ""].join("\t"),
          ""
        ].join("\n")
      },
      { argv: ["node", "apexcn", "search", "APEX", "--json", "--format", "pretty"], expected: `${JSON.stringify(enrichedPayload, null, 2)}\n` }
    ];

    for (const item of cases) {
      const { program, stdout } = await configuredProgram(async () => Response.json(payload));

      await program.parseAsync(item.argv);

      expect(stdout.join("")).toBe(item.expected);
      vi.unstubAllGlobals();
    }
  });

  test("search text output suggests fallbacks for empty lists and sanitizes fields", async () => {
    const cases = [
      {
        payload: { items: [], requestId: "req-empty" },
        expected: [
          "No results for \"APEX\".",
          "Try:",
          "- Try fewer or broader keywords.",
          "- Try related Chinese and English terms.",
          "- Remove category, tag, author, or date filters if you used them.",
          "Related commands:",
          "- apexcn search \"APEX\" --page-size 10 --json",
          "- apexcn research \"APEX\" --limit 5 --json",
          "- apexcn topic recent --page-size 10 --json",
          "requestId: req-empty",
          ""
        ].join("\n")
      },
      {
        payload: { items: [{ id: 42, title: "APEX\ttopic\none", url: "https://oracleapex.cn/t/42\nref" }] },
        expected: `${["42", "APEX topic one", "", "", "", "", "", "", "", "", "", "https://oracleapex.cn/t/42 ref", ""].join("\t")}\n`
      }
    ];

    for (const item of cases) {
      const { program, stdout } = await configuredProgram(async () => Response.json(item.payload));

      await program.parseAsync(["node", "apexcn", "search", "APEX", "--format", "text"]);

      expect(stdout.join("")).toBe(item.expected);
      vi.unstubAllGlobals();
    }
  });

  test("search JSON includes empty result guidance", async () => {
    const { program, stdout } = await configuredProgram(async () => Response.json({ items: [], requestId: "req-empty-json" }));

    await program.parseAsync(["node", "apexcn", "search", "APEX", "--json"]);

    const output = JSON.parse(stdout.join(""));
    expect(output).toEqual(expect.objectContaining({
      items: [],
      requestId: "req-empty-json",
      query: { keyword: "APEX" },
      emptyResult: expect.objectContaining({
        message: "No results for \"APEX\".",
        suggestions: expect.arrayContaining(["Try fewer or broader keywords."]),
        commands: expect.arrayContaining([
          "apexcn research \"APEX\" --limit 5 --json"
        ])
      })
    }));
  });

  test("search accepts the maximum page size", async () => {
    const { program, fetch } = await configuredProgram(async () =>
      Response.json({ items: [], page: { limit: 50 }, requestId: "req-search" })
    );

    await program.parseAsync(["node", "apexcn", "search", "APEX", "--page-size", "50"]);

    expect(fetch).toHaveBeenLastCalledWith(
      "https://oracleapex.cn/ords/test/api/v1/search?lang=en&keyword=APEX&pageSize=50",
      expect.any(Object)
    );
  });

  test("search allows single-sided date filters", async () => {
    const cases = [
      {
        argv: ["node", "apexcn", "search", "APEX", "--from-date", "2026-01-01"],
        url: "https://oracleapex.cn/ords/test/api/v1/search?lang=en&keyword=APEX&fromDate=2026-01-01"
      },
      {
        argv: ["node", "apexcn", "search", "APEX", "--to-date", "2026-12-31"],
        url: "https://oracleapex.cn/ords/test/api/v1/search?lang=en&keyword=APEX&toDate=2026-12-31"
      }
    ];

    for (const item of cases) {
      const { program, fetch } = await configuredProgram(async () =>
        Response.json({ items: [], page: { limit: 2 }, requestId: "req-search" })
      );

      await program.parseAsync(item.argv);

      expect(fetch).toHaveBeenLastCalledWith(item.url, expect.any(Object));
      vi.unstubAllGlobals();
    }
  });

  test("topic recent uses the topics list API when available", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-04T08:27:20Z"));
    const { program, stdout, fetch } = await configuredProgram(async (url: string | URL | Request) => {
      const href = String(url);
      if (href.includes("/api/v1/topics")) {
        return Response.json({
          items: [
            { id: 42, title: "Recent topic", createdDate: "2026-07-03T00:00:00", updatedDate: "2026-07-04T08:00:00", originalUrl: "https://example.com/original", url: "https://oracleapex.cn/t/42" },
            { id: 43, title: "Old topic", createdDate: "2026-07-01T00:00:00", updatedDate: "2026-07-01T08:00:00", url: "https://oracleapex.cn/t/43" }
          ],
          page: { limit: 5, count: 2, hasMore: true, nextCursor: "cursor-2" },
          requestId: "req-topics"
        });
      }
      return Response.json({ error: { message: `unexpected url ${href}` } }, { status: 500 });
    });

    await program.parseAsync(["node", "apexcn", "topic", "recent", "--page-size", "5", "--json"]);

    expect(fetch).toHaveBeenNthCalledWith(
      1,
      "https://oracleapex.cn/ords/test/api/v1/topics?pageSize=5&fromDate=2026-07-02",
      expect.any(Object)
    );
    expect(fetch).toHaveBeenCalledOnce();
    const data = JSON.parse(stdout.join(""));
    expect(data).toEqual(expect.objectContaining({
      kind: "topic-recent",
      source: "topics",
      query: expect.objectContaining({
        pageSize: 5,
        sinceHours: 48,
        fromDate: "2026-07-02"
      }),
      page: { limit: 5, count: 2, hasMore: true, nextCursor: "cursor-2" },
      requestIds: { topics: ["req-topics"] },
      errors: []
    }));
    expect(data.items).toEqual([
      expect.objectContaining({
        id: 42,
        title: "Recent topic",
        createdDate: "2026-07-03T00:00:00",
        updatedDate: "2026-07-04T08:00:00",
        originalUrl: "https://example.com/original"
      })
    ]);
  });

  test("topic recent falls back to search and detail fetches on old servers", async () => {
    const { program, stdout, fetch } = await configuredProgram(async (url: string | URL | Request) => {
      const href = String(url);
      if (href.includes("/api/v1/topics?")) {
        return Response.json({ error: { message: "method not allowed" } }, { status: 405 });
      }
      if (href.includes("/api/v1/search")) {
        return Response.json({
          items: [{ id: 42, title: "Recent topic", updatedDate: "2026-07-03T08:00:00", url: "https://oracleapex.cn/t/42" }],
          requestId: "req-search"
        });
      }
      return Response.json({
        topic: {
          id: 42,
          title: "Recent topic",
          createdDate: "2026-07-03T00:00:00",
          updatedDate: "2026-07-03T08:00:00",
          url: "https://oracleapex.cn/t/42"
        },
        requestId: "req-topic"
      });
    });

    await program.parseAsync([
      "node",
      "apexcn",
      "topic",
      "recent",
      "--category-id",
      "4",
      "--cursor",
      "cursor-1",
      "--from-date",
      "2026-07-01",
      "--to-date",
      "2026-07-04",
      "--format",
      "text"
    ]);

    expect(fetch).toHaveBeenNthCalledWith(
      1,
      "https://oracleapex.cn/ords/test/api/v1/topics?pageSize=20&categoryId=4&cursor=cursor-1&fromDate=2026-07-01&toDate=2026-07-04",
      expect.any(Object)
    );
    expect(fetch).toHaveBeenNthCalledWith(
      2,
      "https://oracleapex.cn/ords/test/api/v1/search?keyword=%25&pageSize=20&categoryId=4&cursor=cursor-1&fromDate=2026-07-01&toDate=2026-07-04",
      expect.any(Object)
    );
    expect(stdout.join("")).toBe(`${["42", "Recent topic", "", "", "2026-07-03T08:00:00", "", "", "", "", "", "", "https://oracleapex.cn/t/42", ""].join("\t")}\n`);
  });

  test("research searches and fetches topic details as a bundle", async () => {
    const fetchImpl = vi.fn(async (url: string | URL | Request) => {
      const href = String(url);
      if (href.includes("/api/v1/search")) {
        return Response.json({
          items: [
            { id: 42, title: "REST API", url: "https://oracleapex.cn/t/42", updatedDate: "2026-06-02" },
            { topicId: 43, title: "ORDS", threadUrl: "https://oracleapex.cn/t/43", createdDate: "2026-06-03" },
            { id: 44, title: "Ignored" }
          ],
          requestId: "req-search"
        });
      }
      if (href.endsWith("/api/v1/topics/42?lang=en")) {
        return Response.json({
          topic: {
            id: 42,
            title: "REST API",
            url: "https://oracleapex.cn/t/42",
            originalUrl: "https://oracleapex.cn/original/42",
            createdDate: "2026-06-01",
            content: "Use REST Source modules."
          },
          requestId: "req-topic-42"
        });
      }
      if (href.endsWith("/api/v1/topics/43?lang=en")) {
        return Response.json({
          topic: {
            id: 43,
            title: "ORDS",
            threadUrl: "https://oracleapex.cn/t/43",
            body: "Configure ORDS credentials."
          },
          requestId: "req-topic-43"
        });
      }
      return Response.json({ error: { message: "unexpected url" } }, { status: 500 });
    });
    const { program, stdout, fetch } = await configuredProgram(fetchImpl as typeof fetch);

    await program.parseAsync([
      "node",
      "apexcn",
      "research",
      "REST API",
      "--limit",
      "2",
      "--category-id",
      "4",
      "--from-date",
      "2026-01-01",
      "--to-date",
      "2026-12-31",
      "--json"
    ]);

    expect(fetch).toHaveBeenNthCalledWith(
      1,
      "https://oracleapex.cn/ords/test/api/v1/search?lang=en&keyword=REST+API&pageSize=2&categoryId=4&fromDate=2026-01-01&toDate=2026-12-31",
      expect.any(Object)
    );
    expect(fetch).toHaveBeenNthCalledWith(2, "https://oracleapex.cn/ords/test/api/v1/topics/42?lang=en", expect.any(Object));
    expect(fetch).toHaveBeenNthCalledWith(3, "https://oracleapex.cn/ords/test/api/v1/topics/43?lang=en", expect.any(Object));
    const data = JSON.parse(stdout.join(""));
    expect(data.query).toEqual({
      keyword: "REST API",
      limit: 2,
      categoryId: 4,
      fromDate: "2026-01-01",
      toDate: "2026-12-31"
    });
    expect(data.items).toHaveLength(2);
    expect(data).toEqual(expect.objectContaining({
      kind: "research-bundle",
      schemaVersion: 1,
      answerable: true,
      sources: expect.any(Array),
      provenance: {
        requestIds: ["req-search", "req-topic-42", "req-topic-43"],
        sources: expect.any(Array)
      }
    }));
    expect(data.topics.map((topic: { id: number }) => topic.id)).toEqual([42, 43]);
    expect(data.links).toHaveLength(2);
    expect(data.links).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: 42,
        url: "https://oracleapex.cn/t/42",
        originalUrl: "https://oracleapex.cn/original/42",
        createdDate: "2026-06-01",
        updatedDate: "2026-06-02"
      }),
      expect.objectContaining({ id: 43, url: "https://oracleapex.cn/t/43", createdDate: "2026-06-03" })
    ]));
    expect(data.requestIds).toEqual({ search: "req-search", topics: ["req-topic-42", "req-topic-43"] });
  });

  test("research supports text output and empty results", async () => {
    const textProgram = await configuredProgram(async (url: string | URL | Request) => {
      const href = String(url);
      if (href.includes("/api/v1/search")) {
        return Response.json({ items: [{ id: 42, title: "REST API" }] });
      }
      return Response.json({ topic: { id: 42, title: "REST API", url: "https://oracleapex.cn/t/42", content: "Line 1\nLine 2" } });
    });

    await textProgram.program.parseAsync(["node", "apexcn", "research", "REST", "--format", "text"]);

    expect(textProgram.stdout.join("")).toContain("Research: REST");
    expect(textProgram.stdout.join("")).toContain("Topics: 1");
    expect(textProgram.stdout.join("")).toContain("URL: https://oracleapex.cn/t/42");
    expect(textProgram.stdout.join("")).toContain("Excerpt:\nLine 1\nLine 2");

    const emptyProgram = await configuredProgram(async () => Response.json({ items: [], requestId: "req-empty" }));

    await emptyProgram.program.parseAsync(["node", "apexcn", "research", "REST", "--format", "text"]);

    expect(emptyProgram.stdout.join("")).toContain("Research: REST\nTopics: 0\n");
    expect(emptyProgram.stdout.join("")).toContain("Limitations:\nNo citable community sources were found.");
    expect(emptyProgram.stdout.join("")).toContain("apexcn search \"REST\" --json");
  });

  test("research rejects a blank keyword before making a request", async () => {
    const { program, stdout, stderr, fetch } = await configuredProgram();
    process.exitCode = undefined;

    await program.parseAsync(["node", "apexcn", "research", "   ", "--json"]);

    expect(stdout.join("")).toBe("");
    expect(JSON.parse(stderr.join(""))).toEqual({
      ok: false,
      error: {
        type: "validation",
        code: "INVALID_ARGUMENT",
        message: "Research keyword must not be blank.",
        exitCode: 1
      }
    });
    expect(fetch).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  test("research retries an empty natural-language query with bounded technical keywords", async () => {
    const { program, stdout, fetch } = await configuredProgram(async (url: string | URL | Request) => {
      const href = String(url);
      if (href.includes("keyword=APEX+%E8%B0%83%E7%94%A8+REST+API")) {
        return Response.json({ items: [], requestId: "req-original" });
      }
      if (href.includes("keyword=REST+API")) {
        return Response.json({
          items: [{ id: 42, title: "APEX REST API", url: "https://oracleapex.cn/t/42" }],
          requestId: "req-expanded"
        });
      }
      return Response.json({
        topic: {
          id: 42,
          title: "APEX REST API",
          url: "https://oracleapex.cn/t/42",
          content: "Use APEX_WEB_SERVICE."
        },
        requestId: "req-topic"
      });
    });

    await program.parseAsync(["node", "apexcn", "research", "APEX 调用 REST API", "--limit", "5", "--json"]);

    expect(fetch).toHaveBeenCalledTimes(3);
    const data = JSON.parse(stdout.join(""));
    expect(data.query).toEqual({
      keyword: "APEX 调用 REST API",
      selectedKeyword: "REST API",
      attemptedKeywords: ["APEX 调用 REST API", "REST API"],
      limit: 5
    });
    expect(data.searchAttempts).toEqual([
      { keyword: "APEX 调用 REST API", resultCount: 0, requestId: "req-original" },
      { keyword: "REST API", resultCount: 1, requestId: "req-expanded" }
    ]);
    expect(data.provenance.requestIds).toEqual(["req-original", "req-expanded", "req-topic"]);
    expect(data.answerable).toBe(true);
  });

  test("research does not broaden a specific empty query to generic APEX or SQL results", async () => {
    const { program, stdout, fetch } = await configuredProgram(async (url: string | URL | Request) => {
      const href = String(url);
      const keyword = new URL(href).searchParams.get("keyword");
      if (keyword === "APEX" || keyword === "SQL") {
        return Response.json({
          items: [{ id: 99, title: "Unrelated APEX installation topic", url: "https://oracleapex.cn/t/99" }],
          requestId: "req-too-broad"
        });
      }
      return Response.json({ items: [], requestId: keyword === "REST API" ? "req-rest" : "req-original" });
    });

    await program.parseAsync(["node", "apexcn", "research", "APEX 调用 REST API", "--limit", "5", "--json"]);

    expect(fetch).toHaveBeenCalledTimes(2);
    const data = JSON.parse(stdout.join(""));
    expect(data.query.attemptedKeywords).toEqual(["APEX 调用 REST API", "REST API"]);
    expect(data.answerable).toBe(false);
    expect(data.fallback.reason).toBe("no-trusted-references");
    expect(data.provenance.sources).toEqual([]);
  });

  test("research accepts --top-k as a --limit alias", async () => {
    const { program, stdout, fetch } = await configuredProgram(async (url: string | URL | Request) => {
      const href = String(url);
      if (href.includes("/api/v1/search")) {
        return Response.json({ items: [{ id: 42, title: "REST API" }], requestId: "req-search" });
      }
      return Response.json({ topic: { id: 42, title: "REST API", content: "ok" }, requestId: "req-topic-42" });
    });

    await program.parseAsync(["node", "apexcn", "research", "REST", "--top-k", "1", "--json"]);

    expect(fetch).toHaveBeenNthCalledWith(
      1,
      "https://oracleapex.cn/ords/test/api/v1/search?lang=en&keyword=REST&pageSize=1",
      expect.any(Object)
    );
    const data = JSON.parse(stdout.join(""));
    expect(data.query).toEqual({ keyword: "REST", limit: 1 });
    expect(data.topics).toHaveLength(1);
  });

  test("research keeps partial bundles when one topic fetch fails", async () => {
    const { program, stdout, fetch } = await configuredProgram(async (url: string | URL | Request) => {
      const href = String(url);
      if (href.includes("/api/v1/search")) {
        return Response.json({
          items: [
            { id: 42, title: "REST API" },
            { id: 43, title: "Missing topic" }
          ],
          requestId: "req-search"
        });
      }
      if (href.endsWith("/api/v1/topics/42?lang=en")) {
        return Response.json({ topic: { id: 42, title: "REST API", content: "ok" }, requestId: "req-topic-42" });
      }
      return Response.json({ error: { message: "not found", requestId: "req-topic-43" } }, { status: 404 });
    });

    await program.parseAsync(["node", "apexcn", "research", "REST", "--limit", "2", "--format", "json"]);

    expect(fetch).toHaveBeenCalledTimes(3);
    const data = JSON.parse(stdout.join(""));
    expect(data.items).toHaveLength(2);
    expect(data.topics).toEqual([
      expect.objectContaining({ id: 42, title: "REST API", sourceItemIndex: 0, requestId: "req-topic-42" })
    ]);
    expect(data.errors).toEqual([
      expect.objectContaining({ id: 43, sourceItemIndex: 1, type: "http", status: 404, requestId: "req-topic-43" })
    ]);
    expect(process.exitCode).toBe(1);
  });

  test("research rejects invalid limits before making API requests", async () => {
    const { program, stdout, stderr, fetch } = await configuredProgram(async () => Response.json({ items: [] }));
    exitOverrideTree(program);

    await expect(program.parseAsync(["node", "apexcn", "research", "APEX", "--limit", "11"])).rejects.toMatchObject({
      code: "commander.invalidArgument"
    });

    expect(fetch).not.toHaveBeenCalled();
    expect(stdout.join("")).toBe("");
    expect(stderr.join("")).toContain("Expected --limit to be between 1 and 10");
  });

  test("search rejects invalid date filters before making API requests", async () => {
    const cases = [
      ["node", "apexcn", "search", "APEX", "--from-date", "20260101"],
      ["node", "apexcn", "search", "APEX", "--from-date", "2026-02-30"],
      ["node", "apexcn", "search", "APEX", "--to-date", "2026-13-01"],
      ["node", "apexcn", "search", "APEX", "--to-date", "2026-1-1"]
    ];

    for (const argv of cases) {
      const { program, stdout, stderr, fetch } = await configuredProgram(async () => Response.json({ items: [] }));
      exitOverrideTree(program);

      await expect(program.parseAsync(argv)).rejects.toMatchObject({
        code: "commander.invalidArgument"
      });

      expect(fetch).not.toHaveBeenCalled();
      expect(stdout.join("")).toBe("");
      expect(stderr.join("")).toContain("Expected YYYY-MM-DD date");
      expect(stderr.join("")).not.toContain("src/commands/content");
      vi.unstubAllGlobals();
    }
  });

  test("search rejects reversed date ranges before making API requests", async () => {
    const { program, stdout, stderr, fetch } = await configuredProgram(async () => Response.json({ items: [] }));

    await program.parseAsync([
      "node",
      "apexcn",
      "search",
      "APEX",
      "--from-date",
      "2026-12-31",
      "--to-date",
      "2026-01-01"
    ]);

    expect(fetch).not.toHaveBeenCalled();
    expect(stdout.join("")).toBe("");
    expect(stderr.join("")).toBe("--from-date must be earlier than or equal to --to-date\n");
    expect(process.exitCode).toBe(1);
  });

  test("search rejects reversed date ranges before loading a profile", async () => {
    const stdout: string[] = [];
    const stderr: string[] = [];
    vi.stubGlobal("fetch", vi.fn());
    const program = createProgram({
      configPath: await tempConfigPath(),
      stdout: (text) => stdout.push(text),
      stderr: (text) => stderr.push(text)
    });

    await program.parseAsync([
      "node",
      "apexcn",
      "search",
      "APEX",
      "--from-date",
      "2026-12-31",
      "--to-date",
      "2026-01-01"
    ]);

    expect(fetch).not.toHaveBeenCalled();
    expect(stdout.join("")).toBe("");
    expect(stderr.join("")).toBe("--from-date must be earlier than or equal to --to-date\n");
    expect(stderr.join("")).not.toContain("No active profile");
    expect(process.exitCode).toBe(1);
  });

  test("search can print reversed date range errors as JSON", async () => {
    process.env.APEXCN_ERROR_FORMAT = "json";
    const stdout: string[] = [];
    const stderr: string[] = [];
    vi.stubGlobal("fetch", vi.fn());
    const program = createProgram({
      configPath: await tempConfigPath(),
      stdout: (text) => stdout.push(text),
      stderr: (text) => stderr.push(text)
    });

    await program.parseAsync([
      "node",
      "apexcn",
      "search",
      "APEX",
      "--from-date",
      "2026-12-31",
      "--to-date",
      "2026-01-01"
    ]);

    expect(fetch).not.toHaveBeenCalled();
    expect(stdout.join("")).toBe("");
    expect(JSON.parse(stderr.join(""))).toEqual({
      ok: false,
      error: {
        type: "validation",
        message: "--from-date must be earlier than or equal to --to-date",
        exitCode: 1
      }
    });
    expect(process.exitCode).toBe(1);
  });

  test("search passes cursor and offset pagination parameters", async () => {
    const { program, stdout, stderr, fetch } = await configuredProgram(async () =>
      Response.json({ items: [{ id: 42, title: "Paged topic" }], page: { limit: 5, count: 1, hasMore: false }, requestId: "req-search" })
    );

    await program.parseAsync(["node", "apexcn", "search", "APEX", "--page-size", "5", "--cursor", "cursor-1", "--offset", "5", "--json"]);

    expect(fetch).toHaveBeenLastCalledWith(
      "https://oracleapex.cn/ords/test/api/v1/search?lang=en&keyword=APEX&pageSize=5&cursor=cursor-1&offset=5",
      expect.any(Object)
    );
    expect(stderr.join("")).toBe("");
    expect(JSON.parse(stdout.join("")).items[0].id).toBe(42);
    expect(process.exitCode).toBeUndefined();
  });

  test("search passes v0.4 server-side filters without renaming", async () => {
    const { program, stdout, stderr, fetch } = await configuredProgram(async () =>
      Response.json({
        items: [{
          id: 42,
          title: "Filtered topic",
          categoryName: "APEX",
          createdByName: "Author",
          updatedDate: "2026-07-05",
          sourceDomain: "example.com",
          tags: "APEX,ORDS",
          replyCount: 3,
          usefulReplyCount: 1,
          viewCount: 99,
          isFeatured: true,
          isPinned: true,
          isLocked: true,
          canonicalUrl: "https://oracleapex.cn/t/42"
        }],
        requestId: "req-search"
      })
    );

    await program.parseAsync([
      "node",
      "apexcn",
      "search",
      "ORDS",
      "--tag",
      "APEX",
      "--tags",
      "APEX,ORDS",
      "--author",
      "Wang",
      "--author-id",
      "1",
      "--source-domain",
      "example.com",
      "--original-url",
      "docs",
      "--content-type",
      "article",
      "--source-type",
      "external",
      "--status",
      "useful",
      "--view",
      "popular",
      "--sort",
      "viewCount",
      "--featured",
      "--pinned",
      "--locked",
      "--unanswered",
      "--has-useful-reply",
      "--from",
      "2026-07-01",
      "--to",
      "2026-07-05",
      "--page-size",
      "20",
      "--cursor",
      "cursor-1",
      "--format",
      "text"
    ]);

    expect(fetch).toHaveBeenLastCalledWith(
      "https://oracleapex.cn/ords/test/api/v1/search?lang=en&keyword=ORDS&pageSize=20&cursor=cursor-1&fromDate=2026-07-01&toDate=2026-07-05&tag=APEX&tags=APEX%2CORDS&author=Wang&authorId=1&sourceDomain=example.com&originalUrl=docs&contentType=article&sourceType=external&status=useful&view=popular&sort=viewCount&featured=true&pinned=true&locked=true&unanswered=true&hasUsefulReply=true",
      expect.any(Object)
    );
    expect(stderr.join("")).toBe("");
    expect(stdout.join("")).toContain("42\tFiltered topic\tAPEX\tAuthor\t2026-07-05\texample.com\tAPEX,ORDS\t3\t1\t99\tfeatured,pinned,locked\thttps://oracleapex.cn/t/42\t\n");
  });

  test("topic list calls topics endpoint with v0.4 filters", async () => {
    const { program, stdout, fetch } = await configuredProgram(async () =>
      Response.json({
        items: [{ id: 51, title: "Unanswered", threadUrl: "https://oracleapex.cn/t/51" }],
        page: { hasMore: true, nextCursor: "next-1" },
        requestId: "req-topics"
      })
    );

    await program.parseAsync(["node", "apexcn", "thread", "list", "--view", "unanswered", "--source-domain", "example.com", "--sort", "updated", "--page-size", "20", "--json"]);

    expect(fetch).toHaveBeenLastCalledWith(
      "https://oracleapex.cn/ords/test/api/v1/topics?pageSize=20&sourceDomain=example.com&view=unanswered&sort=updated",
      expect.any(Object)
    );
    expect(JSON.parse(stdout.join("")).page.nextCursor).toBe("next-1");
  });

  test("search rejects empty cursors before making API requests", async () => {
    const { program, stdout, stderr, fetch } = await configuredProgram(async () => Response.json({ items: [] }));
    exitOverrideTree(program);

    await expect(program.parseAsync(["node", "apexcn", "search", "APEX", "--cursor", " "])).rejects.toMatchObject({
      code: "commander.invalidArgument"
    });

    expect(fetch).not.toHaveBeenCalled();
    expect(stdout.join("")).toBe("");
    expect(stderr.join("")).toContain("Expected a non-empty cursor");
  });

  test("search help exposes pagination and describes json as pretty-print", () => {
    const program = createProgram();
    const search = program.commands.find((command) => command.name() === "search");

    expect(search).toBeDefined();
    expect(search?.helpInformation()).toContain("--cursor");
    expect(search?.helpInformation()).toContain("--offset");
    expect(search?.helpInformation()).toContain("--json");
    expect(search?.helpInformation()).toContain("--format");
    expect(search?.helpInformation()).toContain("page size, 1-50");
    expect(search?.helpInformation()).toContain("pretty-print JSON");
  });

  test("format option is exposed only on read commands with text output", () => {
    const program = createProgram();
    const formatCommands = ["doctor", "doctor snapshot", "draft list", "draft reply", "draft question", "draft restore", "guide", "review reply", "review topic", "workflow audit-log", "workflow plan", "admin list", "admin operations", "admin operations-v2", "me", "me capabilities", "me dashboard", "me favorites", "me inbox", "me notifications", "me privacy", "me replies", "me rules", "me search", "me stats", "me subscriptions", "me topics", "category list", "search", "stats category", "stats tag", "stats topic", "rag retrieve", "research", "topic list", "topic recent", "topic view", "thread list", "thread recent", "thread view", "ask"];

    for (const path of leafCommandPaths(program)) {
      if (formatCommands.includes(path)) {
        expect(leafCommand(program, path).helpInformation()).toContain("--format");
      } else {
        expect(leafCommand(program, path).helpInformation()).not.toContain("--format");
      }
    }
  });

  test("format options reject ambiguous or invalid output selections", async () => {
    const invalidCases = [
      ["node", "apexcn", "category", "list", "--format", "xml"],
      ["node", "apexcn", "search", "APEX", "--format", "yaml"],
      ["node", "apexcn", "topic", "list", "--format", "yaml"],
      ["node", "apexcn", "topic", "recent", "--format", "yaml"],
      ["node", "apexcn", "topic", "view", "42", "--format", "xml"],
      ["node", "apexcn", "me", "--format", "yaml"],
      ["node", "apexcn", "me", "stats", "--format", "yaml"],
      ["node", "apexcn", "stats", "topic", "--format", "yaml"],
      ["node", "apexcn", "admin", "list", "--format", "yaml"],
      ["node", "apexcn", "ask", "Q", "--format", "yaml"]
    ];

    for (const argv of invalidCases) {
      const { program, stdout, stderr, fetch } = await configuredProgram(async () => Response.json({ items: [] }));
      exitOverrideTree(program);

      await expect(program.parseAsync(argv)).rejects.toMatchObject({
        code: "commander.invalidArgument"
      });

      expect(fetch).not.toHaveBeenCalled();
      expect(stdout.join("")).toBe("");
      expect(stderr.join("")).not.toContain("src/commands/content");
      vi.unstubAllGlobals();
    }

    const ambiguousCases = [
      ["node", "apexcn", "category", "list", "--json", "--format", "text"],
      ["node", "apexcn", "search", "APEX", "--json", "--format", "json"],
      ["node", "apexcn", "topic", "list", "--json", "--format", "text"],
      ["node", "apexcn", "topic", "view", "42", "--json", "--format", "text"],
      ["node", "apexcn", "me", "--json", "--format", "json"],
      ["node", "apexcn", "me", "topics", "--json", "--format", "json"],
      ["node", "apexcn", "stats", "category", "--json", "--format", "text"],
      ["node", "apexcn", "ask", "Q", "--json", "--format", "json"]
    ];

    for (const argv of ambiguousCases) {
      const { program, stdout, stderr, fetch } = await configuredProgram(async () => Response.json({ items: [] }));

      await program.parseAsync(argv);

      expect(fetch).not.toHaveBeenCalled();
      expect(stdout.join("")).toBe("");
      expect(JSON.parse(stderr.join(""))).toEqual({
        ok: false,
        error: {
          type: "validation",
          message: "--json can only be combined with --format pretty",
          exitCode: 1
        }
      });
      expect(process.exitCode).toBe(1);
      process.exitCode = undefined;
      vi.unstubAllGlobals();
    }
  });

  test("format ambiguity can print validation errors as JSON", async () => {
    process.env.APEXCN_ERROR_FORMAT = "json";
    const stdout: string[] = [];
    const stderr: string[] = [];
    vi.stubGlobal("fetch", vi.fn());
    const program = createProgram({
      configPath: await tempConfigPath(),
      stdout: (text) => stdout.push(text),
      stderr: (text) => stderr.push(text)
    });

    await program.parseAsync(["node", "apexcn", "category", "list", "--json", "--format", "text"]);

    expect(fetch).not.toHaveBeenCalled();
    expect(stdout.join("")).toBe("");
    expect(JSON.parse(stderr.join(""))).toEqual({
      ok: false,
      error: {
        type: "validation",
        message: "--json can only be combined with --format pretty",
        exitCode: 1
      }
    });
    expect(process.exitCode).toBe(1);
  });

  test("all leaf commands have an API dry-run classification", () => {
    const program = createProgram();
    const actual = leafCommandPaths(program).sort();
    const classified = [...apiDryRunCommands, ...neverApiDryRunCommands].sort();

    expect(classified).toEqual(actual);
  });

  test("API dry-run is exposed only for community API write commands", () => {
    const program = createProgram();

    for (const path of apiDryRunCommands) {
      expect(leafCommand(program, path).helpInformation()).toContain("--dry-run");
      expect(leafCommand(program, path).helpInformation()).toContain("--preview");
    }
    for (const path of neverApiDryRunCommands) {
      expect(leafCommand(program, path).helpInformation()).not.toContain("--dry-run");
      expect(leafCommand(program, path).helpInformation()).not.toContain("--preview");
    }
  });

  test("commands that never support API dry-run remain excluded", () => {
    const program = createProgram();

    for (const path of neverApiDryRunCommands) {
      expect(leafCommand(program, path).helpInformation()).not.toContain("--dry-run");
      expect(leafCommand(program, path).helpInformation()).not.toContain("--preview");
    }
  });

  test("numeric options print a CLI error instead of a stack trace", async () => {
    const stdout: string[] = [];
    const stderr: string[] = [];
    const program = createProgram({
      configPath: await tempConfigPath(),
      stdout: (text) => stdout.push(text),
      stderr: (text) => stderr.push(text)
    });
    exitOverrideTree(program);

    await expect(program.parseAsync(["node", "apexcn", "search", "APEX", "--page-size", "nope"])).rejects.toMatchObject({
      code: "commander.invalidArgument"
    });

    expect(stdout.join("")).toBe("");
    expect(stderr.join("")).toContain("Invalid number: nope");
    expect(stderr.join("")).not.toContain("src/commands/content");
  });

  test("numeric options reject zero or negative values where they do not make sense", async () => {
    const cases = [
      {
        argv: ["node", "apexcn", "search", "APEX", "--page-size", "0"],
        message: "Expected a positive integer"
      },
      {
        argv: ["node", "apexcn", "search", "APEX", "--category-id", "-1"],
        message: "Expected a positive integer"
      },
      {
        argv: ["node", "apexcn", "topic", "create", "--category-id", "0", "--title", "CLI title", "--content", "CLI body"],
        message: "Expected a positive integer"
      },
      {
        argv: ["node", "apexcn", "reply", "create", "42", "--parent-post-id", "0", "--content", "CLI body"],
        message: "Expected a positive integer"
      },
      {
        argv: ["node", "apexcn", "ask", "Q", "--top-k", "0"],
        message: "Expected a positive integer"
      },
      {
        argv: ["node", "apexcn", "search", "APEX", "--page-size", "51"],
        message: "Expected --page-size to be between 1 and 50"
      }
    ];

    for (const item of cases) {
      const stdout: string[] = [];
      const stderr: string[] = [];
      const program = createProgram({
        configPath: await tempConfigPath(),
        stdout: (text) => stdout.push(text),
        stderr: (text) => stderr.push(text)
      });
      exitOverrideTree(program);

      await expect(program.parseAsync(item.argv)).rejects.toMatchObject({
        code: "commander.invalidArgument"
      });

      expect(stdout.join("")).toBe("");
      expect(stderr.join("")).toContain(item.message);
    }
  });

  test("id arguments reject non-positive or non-numeric values", async () => {
    const cases = [
      ["node", "apexcn", "topic", "view", "abc"],
      ["node", "apexcn", "thread", "view", "0"],
      ["node", "apexcn", "topic", "update", "0", "--content", "CLI body"],
      ["node", "apexcn", "topic", "delete", "abc"],
      ["node", "apexcn", "reply", "create", "0", "--content", "CLI body"],
      ["node", "apexcn", "reply", "update", "abc", "--content", "CLI body"],
      ["node", "apexcn", "reply", "delete", "0"],
      ["node", "apexcn", "reply", "mark-answer", "42", "0"],
      ["node", "apexcn", "reply", "unmark-answer", "abc", "100"],
      ["node", "apexcn", "favorite", "add", "abc"],
      ["node", "apexcn", "subscription", "remove", "0"]
    ];

    for (const argv of cases) {
      const stdout: string[] = [];
      const stderr: string[] = [];
      const program = createProgram({
        configPath: await tempConfigPath(),
        stdout: (text) => stdout.push(text),
        stderr: (text) => stderr.push(text)
      });
      exitOverrideTree(program);

      await expect(program.parseAsync(argv)).rejects.toMatchObject({
        code: "commander.invalidArgument"
      });

      expect(stdout.join("")).toBe("");
      expect(stderr.join("")).toMatch(/Invalid number|Expected a positive integer/);
    }
  });

  test("topic and reply writes create a confirmation operation without calling a write API", async () => {
    const cases = [
      ["topic", "create", "--category-id", "2", "--title", "CLI title", "--content", "CLI body"],
      ["topic", "update", "42", "--if-version", "1", "--content", "Updated body"],
      ["topic", "delete", "42", "--if-version", "1", "--confirm-title", "CLI title"],
      ["reply", "create", "42", "--content", "Reply body"],
      ["reply", "update", "100", "--if-version", "1", "--content", "Reply updated"],
      ["reply", "delete", "100", "--if-version", "1"],
      ["reply", "mark-answer", "42", "100", "--if-version", "1"],
      ["reply", "unmark-answer", "42", "100", "--if-version", "1"],
      ["favorite", "add", "100", "--target", "reply"]
    ];

    for (const args of cases) {
      const { program, stdout, stderr, fetch } = await configuredProgram(withOwnedTopic(async () => Response.json({ ok: true })));

      await program.parseAsync(["node", "apexcn", ...args]);

      if (args[0] === "topic" && (args[1] === "update" || args[1] === "delete")) {
        expect(fetch).toHaveBeenCalledTimes(2);
        expect(fetch.mock.calls.every(([, request]) => !request?.method)).toBe(true);
      } else {
        expect(fetch).not.toHaveBeenCalled();
      }
      expect(stdout.join("")).toMatch(/Operation: op_[a-f0-9]{16}/);
      expect(stdout.join("")).toContain("Confirm: apexcn confirm");
      expect(stderr.join("")).toBe("");
      expect(process.exitCode).toBeUndefined();
      process.exitCode = undefined;
      vi.unstubAllGlobals();
    }
  });

  test.each(["0", "9007199254740991"])("topic list accepts exact safe offset %s", async (offset) => {
    const { program, fetch } = await configuredProgram(async () => Response.json({ items: [] }));

    await program.parseAsync(["node", "apexcn", "topic", "list", "--offset", offset, "--json"]);

    expect(process.exitCode).toBeUndefined();
    expect(new URL(String(fetch.mock.calls[0][0])).searchParams.get("offset")).toBe(offset);
  });

  test.each([["1.0", "1"], ["1e2", "100"], ["0x2", "2"], ["+1", "1"]])("topic view preserves exact safe input %s", async (inputId, expectedId) => {
    const { program, fetch } = await configuredProgram(async () => Response.json({ topic: { id: Number(expectedId) } }));

    await program.parseAsync(["node", "apexcn", "topic", "view", inputId, "--json"]);

    expect(process.exitCode).toBeUndefined();
    expect(fetch).toHaveBeenLastCalledWith(`https://oracleapex.cn/ords/test/api/v1/topics/${expectedId}`, expect.any(Object));
  });

  test("research refuses an unsafe search ID before fetching a topic", async () => {
    const { program, stderr, fetch } = await configuredProgram(async () =>
      new Response('{"items":[{"id":9007199254740993,"title":"unsafe"}]}', { headers: { "content-type": "application/json" } })
    );

    await program.parseAsync(["node", "apexcn", "research", "synthetic", "--limit", "1", "--json"]);

    expect(process.exitCode).toBe(1);
    expect(stderr.join("")).toMatch(/unsafe|imprecise/i);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  test("research rejects a selected imprecise ID after ignoring a numeric placeholder", async () => {
    const { program, stderr, fetch } = await configuredProgram(async () =>
      new Response('{"items":[9007199254740993,{"id":1},{"id":2},{"id":9007199254740991.1}]}', { headers: { "content-type": "application/json" } })
    );

    await program.parseAsync(["node", "apexcn", "research", "synthetic", "--limit", "3", "--json"]);

    expect(process.exitCode).toBe(1);
    expect(stderr.join("")).toMatch(/unsafe|imprecise/i);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  test("topic view preserves a large topic ID and response integers exactly", async () => {
    const topicId = "1234567890123456789012345678";
    const accountId = "9007199254740993";
    const viewCount = "9007199254740993123456789012";
    const { program, stdout, fetch } = await configuredProgram(async (input) => {
      const body = String(input).endsWith("/api/v1/me")
        ? `{"user":{"id":${accountId}},"requestId":"req-me"}`
        : `{"topic":{"id":${topicId},"createdBy":${accountId},"viewCount":${viewCount},"title":"Precision"},"requestId":"req-topic"}`;
      return new Response(body, { headers: { "content-type": "application/json" } });
    });

    await program.parseAsync(["node", "apexcn", "topic", "view", topicId, "--json"]);

    expect(fetch).toHaveBeenLastCalledWith(`https://oracleapex.cn/ords/test/api/v1/topics/${topicId}`, expect.any(Object));
    expect(stdout.join("")).toContain(`"id": ${topicId}`);
    expect(stdout.join("")).toContain(`"createdBy": ${accountId}`);
    expect(stdout.join("")).toContain(`"viewCount": ${viewCount}`);
    expect(stdout.join("")).toContain('"canEdit": true');
    expect(stdout.join("")).toContain('"canDelete": true');
  });

  test("topic view does not grant ownership to adjacent large account IDs", async () => {
    const { program, stdout } = await configuredProgram(async (input) => {
      const body = String(input).endsWith("/api/v1/me")
        ? '{"user":{"id":9007199254740992},"requestId":"req-me"}'
        : '{"topic":{"id":42,"createdBy":9007199254740993,"canEdit":true,"canDelete":true},"requestId":"req-topic"}';
      return new Response(body, { headers: { "content-type": "application/json" } });
    });

    await program.parseAsync(["node", "apexcn", "topic", "view", "42", "--json"]);

    expect(stdout.join("")).toContain('"canEdit": false');
    expect(stdout.join("")).toContain('"canDelete": false');
    expect(stdout.join("")).toContain('"createdBy": 9007199254740993');
  });

  test("topic view recognizes equal large account IDs in decimal and exponential JSON", async () => {
    const { program, stdout } = await configuredProgram(async (input) => {
      const body = String(input).endsWith("/api/v1/me")
        ? '{"user":{"id":9007199254740993}}'
        : '{"topic":{"id":42,"createdBy":9.007199254740993e15}}';
      return new Response(body, { headers: { "content-type": "application/json" } });
    });

    await program.parseAsync(["node", "apexcn", "topic", "view", "42", "--json"]);

    expect(stdout.join("")).toContain('"canEdit": true');
    expect(stdout.join("")).toContain('"canDelete": true');
  });

  test("topic view recognizes equivalent decimal and exponential account ID strings", async () => {
    const { program, stdout } = await configuredProgram(async (input) => {
      const body = String(input).endsWith("/api/v1/me")
        ? '{"user":{"id":"9007199254740993"}}'
        : '{"topic":{"id":42,"createdBy":"9.007199254740993e15"}}';
      return new Response(body, { headers: { "content-type": "application/json" } });
    });

    await program.parseAsync(["node", "apexcn", "topic", "view", "42", "--json"]);

    expect(stdout.join("")).toContain('"canEdit": true');
    expect(stdout.join("")).toContain('"canDelete": true');
  });

  test("topic view refuses ownership for account IDs with imprecise exponents", async () => {
    const { program, stdout } = await configuredProgram(async (input) => {
      const body = String(input).endsWith("/api/v1/me")
        ? '{"user":{"id":"1e9007199254740992"}}'
        : '{"topic":{"id":42,"createdBy":"1e9007199254740993"}}';
      return new Response(body, { headers: { "content-type": "application/json" } });
    });

    await program.parseAsync(["node", "apexcn", "topic", "view", "42", "--json"]);

    expect(stdout.join("")).toContain('"canEdit": false');
    expect(stdout.join("")).toContain('"canDelete": false');
  });

  test("topic view rejects exponent rounding before normalizing account IDs", async () => {
    const { program, stdout } = await configuredProgram(async (input) => {
      const body = String(input).endsWith("/api/v1/me")
        ? '{"user":{"id":"0.1e9007199254740993"}}'
        : '{"topic":{"id":42,"createdBy":"1e9007199254740991"}}';
      return new Response(body, { headers: { "content-type": "application/json" } });
    });

    await program.parseAsync(["node", "apexcn", "topic", "view", "42", "--json"]);

    expect(stdout.join("")).toContain('"canEdit": false');
    expect(stdout.join("")).toContain('"canDelete": false');
  });

  test("topic view does not collide large exponents after leading-zero normalization", async () => {
    const { program, stdout } = await configuredProgram(async (input) => {
      const body = String(input).endsWith("/api/v1/me")
        ? '{"user":{"id":"001e9007199254740991"}}'
        : '{"topic":{"id":42,"createdBy":"1e9007199254740990"}}';
      return new Response(body, { headers: { "content-type": "application/json" } });
    });

    await program.parseAsync(["node", "apexcn", "topic", "view", "42", "--json"]);

    expect(stdout.join("")).toContain('"canEdit": false');
    expect(stdout.join("")).toContain('"canDelete": false');
  });

  test("topic view preserves a large ID recovered from a source URL", async () => {
    const id = "1234567890123456789012345678";
    const { program, stdout } = await configuredProgram(async (input) => {
      const body = String(input).endsWith("/api/v1/me")
        ? '{"user":{"id":1}}'
        : `{"topic":{"threadUrl":"https://example.invalid/t/${id}","title":"Precision"}}`;
      return new Response(body, { headers: { "content-type": "application/json" } });
    });

    await program.parseAsync(["node", "apexcn", "topic", "view", "42", "--json"]);

    expect(stdout.join("")).toContain(`"id": ${id}`);
  });

  test("topic view does not replace a large numeric schemaVersion", async () => {
    const { program, stdout } = await configuredProgram(async (input) => {
      const body = String(input).endsWith("/api/v1/me")
        ? '{"user":{"id":1}}'
        : '{"schemaVersion":9007199254740993,"topic":{"id":42}}';
      return new Response(body, { headers: { "content-type": "application/json" } });
    });

    await program.parseAsync(["node", "apexcn", "topic", "view", "42", "--json"]);

    expect(stdout.join("")).toContain('"schemaVersion": 9007199254740993');
  });

  test("topic view text preserves large numeric fields", async () => {
    const topicId = "1234567890123456789012345678";
    const { program, stdout } = await configuredProgram(async (input) => {
      const body = String(input).endsWith("/api/v1/me")
        ? '{"user":{"id":1}}'
        : `{"topic":{"id":${topicId},"viewCount":9007199254740993,"title":"Precision"}}`;
      return new Response(body, { headers: { "content-type": "application/json" } });
    });

    await program.parseAsync(["node", "apexcn", "topic", "view", topicId, "--format", "text"]);

    expect(stdout.join("")).toContain(`id: ${topicId}\n`);
    expect(stdout.join("")).toContain("Views: 9007199254740993\n");
  });

  test("topic delete rejects an unsafe integer ID before making a request", async () => {
    const { program, fetch } = await configuredProgram(async () => Response.json({ ok: true }));
    exitOverrideTree(program);

    await expect(program.parseAsync([
      "node", "apexcn", "topic", "delete", "9007199254740993",
      "--if-version", "1", "--confirm-title", "Example", "--preview", "--json"
    ])).rejects.toMatchObject({ code: "commander.invalidArgument" });
    expect(fetch).not.toHaveBeenCalled();
  });

  test("topic deletion preview refuses adjacent large account IDs", async () => {
    const { program, stdout, stderr, fetch } = await configuredProgram(async (input) => {
      const body = String(input).endsWith("/api/v1/me")
        ? '{"user":{"id":9007199254740992},"requestId":"req-me"}'
        : '{"topic":{"id":42,"createdBy":9007199254740993},"requestId":"req-topic"}';
      return new Response(body, { headers: { "content-type": "application/json" } });
    });

    await program.parseAsync([
      "node", "apexcn", "topic", "delete", "42", "--if-version", "1", "--confirm-title", "Example", "--preview", "--json"
    ]);

    expect(process.exitCode).toBe(1);
    expect(stdout.join("")).toBe("");
    expect(JSON.parse(stderr.join(""))).toMatchObject({ error: { type: "safety" } });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  test("topic view supports text format", async () => {
    const { program, stdout, fetch } = await configuredProgram(async () =>
      Response.json({
        topic: {
          id: 42,
          title: "APEX\tTopic",
          createdByName: "王方钢",
          categoryName: "APEX\n进阶",
          threadUrl: "https://oracleapex.cn/t/42",
          content: "第一行\n第二行"
        },
        requestId: "req-topic"
      })
    );

    await program.parseAsync(["node", "apexcn", "thread", "view", "42", "--format", "text"]);

    expect(fetch).toHaveBeenLastCalledWith("https://oracleapex.cn/ords/test/api/v1/topics/42", expect.any(Object));
    expect(stdout.join("")).toBe([
      "id: 42",
      "Title: APEX Topic",
      "Author: 王方钢",
      "Category: APEX 进阶",
      "URL: https://oracleapex.cn/t/42",
      "Thread URL: https://oracleapex.cn/t/42",
      "Content:",
      "第一行",
      "第二行",
      "requestId: req-topic",
      ""
    ].join("\n"));
  });

  test("topic view text includes reply answer, favorite, permission, version, and stable URL metadata", async () => {
    const { program, stdout } = await configuredProgram(async () =>
      Response.json({
        topic: {
          id: 42,
          title: "Answerable topic",
          threadUrl: "https://oracleapex.cn/ords/f?p=100:14:::::P14_THREAD_ID:42&cs=checksum-42"
        },
        replies: [{
          replyId: 90,
          parentPostId: 80,
          version: 3,
          createdByName: "回复者",
          content: "答案正文",
          isUseful: true,
          isFavorited: true,
          canMarkAnswer: false,
          markedByName: "话题作者",
          markedDate: "2026-07-23T10:00:00Z",
          replyUrl: "https://oracleapex.cn/ords/f?p=100:14:::::P14_THREAD_ID:42&cs=checksum-42#post_90"
        }],
        requestId: "req-topic-replies"
      })
    );

    await program.parseAsync(["node", "apexcn", "topic", "view", "42", "--format", "text"]);

    expect(stdout.join("")).toContain("Replies:\n");
    expect(stdout.join("")).toContain("- replyId: 90\n");
    expect(stdout.join("")).toContain("  version: 3\n");
    expect(stdout.join("")).toContain("  correctAnswer: true\n");
    expect(stdout.join("")).toContain("  favorited: true\n");
    expect(stdout.join("")).toContain("  canMarkAnswer: false\n");
    expect(stdout.join("")).toContain("  markedBy: 话题作者\n");
    expect(stdout.join("")).toContain("  replyUrl: https://oracleapex.cn/ords/f?p=100:14:::::P14_THREAD_ID:42&cs=checksum-42#post_90\n");
    expect(stdout.join("")).toContain("  content: 答案正文\n");
  });

  test("topic ownership is bound to the authenticated account before update or delete preview", async () => {
    for (const args of [
      ["topic", "update", "42", "--if-version", "1", "--title", "Blocked", "--preview", "--json"],
      ["topic", "delete", "42", "--if-version", "1", "--confirm-title", "Other topic", "--preview", "--json"]
    ]) {
      const { program, stdout, stderr, fetch } = await configuredProgram(
        withOwnedTopic(async () => Response.json({ ok: true }), 42, 1, 50)
      );

      await program.parseAsync(["node", "apexcn", ...args]);

      expect(stdout.join("")).toBe("");
      expect(JSON.parse(stderr.join(""))).toEqual({
        ok: false,
        error: {
          type: "safety",
          message: "Topic 42 belongs to another account; update and delete previews are refused.",
          exitCode: 1
        }
      });
      expect(fetch).toHaveBeenCalledTimes(2);
      expect(process.exitCode).toBe(1);
      process.exitCode = undefined;
      vi.unstubAllGlobals();
    }
  });

  test("topic view fails closed on server edit flags for a different author", async () => {
    const { program, stdout } = await configuredProgram(async (input) => {
      if (String(input).endsWith("/api/v1/me")) {
        return Response.json({ user: { id: 1 }, requestId: "req-me" });
      }
      return Response.json({
        topic: { id: 42, createdBy: 50, canEdit: true, canDelete: true, title: "Other topic" },
        requestId: "req-topic"
      });
    });

    await program.parseAsync(["node", "apexcn", "topic", "view", "42", "--json"]);

    expect(JSON.parse(stdout.join("")).topic).toEqual(expect.objectContaining({
      createdBy: 50,
      canEdit: false,
      canDelete: false
    }));
  });

  test("topic write commands can print dry-run plans without calling the API", async () => {
    const { program, stdout, fetch } = await configuredProgram(async () => Response.json({ ok: true }));

    await program.parseAsync([
      "node",
      "apexcn",
      "thread",
      "create",
      "--category-id",
      "2",
      "--title",
      "CLI title",
      "--content",
      "CLI body",
      "--tags",
      "cli,e2e",
      "--dry-run"
    ]);
    await program.parseAsync([
      "node",
      "apexcn",
      "topic",
      "edit",
      "42",
      "--title",
      "CLI updated",
      "--content",
      "Updated body",
      "--dry-run"
    ]);
    await program.parseAsync([
      "node",
      "apexcn",
      "topic",
      "delete",
      "42",
      "--yes",
      "--force",
      "--confirm-title",
      "CLI updated",
      "--dry-run"
    ]);

    expect(fetch).not.toHaveBeenCalled();
    expect(stdout.join("")).not.toContain("abcdefghijklmnopqrstuvwxyz");
    expect(stdout.join("")).not.toContain("Bearer");
    expect(stdout.join("")).not.toContain("Authorization");
    expect(stdout.join("")).not.toContain("X-APEXCN-API-Key");
    const plans = stdout.join("").trim().split("\n").map((line) => JSON.parse(line));
    expect(plans).toEqual([
      {
        dryRun: true,
        preview: false,
        mode: "dry-run",
        profile: "test@oci",
        baseUrl: "https://oracleapex.cn/ords/test",
        method: "POST",
        path: "/api/v1/topics",
        body: { categoryId: 2, title: "CLI title", content: "CLI body", tags: "cli,e2e" }
      },
      {
        dryRun: true,
        preview: false,
        mode: "dry-run",
        profile: "test@oci",
        baseUrl: "https://oracleapex.cn/ords/test",
        method: "POST",
        path: "/api/v1/topics/42",
        body: { title: "CLI updated", content: "Updated body" }
      },
      {
        dryRun: true,
        preview: false,
        mode: "dry-run",
        profile: "test@oci",
        baseUrl: "https://oracleapex.cn/ords/test",
        method: "DELETE",
        path: "/api/v1/topics/42",
        body: { confirmTitle: "CLI updated" }
      }
    ]);
  });

  test("write commands can print preview plans without calling the API", async () => {
    const { program, stdout, fetch } = await configuredProgram(async () => Response.json({ ok: true }));

    await program.parseAsync([
      "node",
      "apexcn",
      "reply",
      "create",
      "42",
      "--content",
      "Preview body",
      "--preview"
    ]);
    await program.parseAsync(["node", "apexcn", "favorite", "add", "42", "--preview"]);

    expect(fetch).not.toHaveBeenCalled();
    expect(stdout.join("")).not.toContain("abcdefghijklmnopqrstuvwxyz");
    const plans = stdout.join("").trim().split("\n").map((line) => JSON.parse(line));
    expect(plans[0]).toEqual(expect.objectContaining({
      kind: "write-preview",
      dryRun: true,
      preview: true,
      mode: "preview",
      profile: "test@oci",
      baseUrl: "https://oracleapex.cn/ords/test",
      method: "POST",
      path: "/api/v1/topics/42/replies",
      operationId: expect.stringMatching(/^op_[a-f0-9]{16}$/),
      body: expect.objectContaining({ content: "Preview body", operationKey: expect.any(String), payloadHash: expect.any(String) })
    }));
    expect(plans[1]).toEqual(expect.objectContaining({
        kind: "write-preview",
        action: "favorite.add",
        operationId: expect.stringMatching(/^op_[a-f0-9]{16}$/),
        willExecute: false,
        dryRun: true,
        preview: true,
        mode: "preview",
        profile: "test@oci",
        baseUrl: "https://oracleapex.cn/ords/test",
        method: "POST",
        path: "/api/v1/topics/42/favorite",
        request: {
          method: "POST",
          path: "/api/v1/topics/42/favorite",
          body: {
            operationKey: expect.stringMatching(/^op:[a-f0-9]{48}$/),
            payloadHash: expect.stringMatching(/^[a-f0-9]{64}$/)
          }
        }
      }));
  });

  test("favorite and subscription previews preserve the direct request method and path", async () => {
    for (const [relation, action, method] of [
      ["favorite", "add", "POST"],
      ["favorite", "remove", "DELETE"],
      ["subscription", "add", "POST"],
      ["subscription", "remove", "DELETE"]
    ] as const) {
      const previewRun = await configuredProgram(async () => Response.json({ ok: true, requestId: "req-relation" }));

      await previewRun.program.parseAsync(["node", "apexcn", relation, action, "42", "--preview", "--json"]);
      const preview = JSON.parse(previewRun.stdout.join(""));
      expect(previewRun.fetch).not.toHaveBeenCalled();
      vi.unstubAllGlobals();

      const executeRun = await configuredProgram(async () => Response.json({ ok: true, requestId: "req-relation" }));
      await executeRun.program.parseAsync(["node", "apexcn", relation, action, "42", "--json"]);
      expect(executeRun.fetch).toHaveBeenCalledTimes(1);
      const [url, request] = executeRun.fetch.mock.calls[0] ?? [];
      expect({
        method: request?.method,
        path: String(url).replace("https://oracleapex.cn/ords/test", "")
      }).toEqual({
        method: preview.method,
        path: preview.path
      });
      expect(preview).toEqual(expect.objectContaining({
        kind: "write-preview",
        action: `${relation}.${action}`,
        operationId: expect.stringMatching(/^op_[a-f0-9]{16}$/),
        willExecute: false,
        dryRun: true,
        preview: true,
        mode: "preview",
        profile: "test@oci",
        baseUrl: "https://oracleapex.cn/ords/test",
        method,
        path: `/api/v1/topics/42/${relation}`,
        request: {
          method,
          path: `/api/v1/topics/42/${relation}`,
          body: {
            operationKey: expect.stringMatching(/^op:[a-f0-9]{48}$/),
            payloadHash: expect.stringMatching(/^[a-f0-9]{64}$/)
          }
        }
      }));
      expect(request?.body).toBeUndefined();
      expect(executeRun.stdout.join("")).not.toContain("abcdefghijklmnopqrstuvwxyz");
      vi.unstubAllGlobals();
    }
  });

  test("delete commands require explicit confirmation", async () => {
    const { program, stderr } = await configuredProgram(async () => Response.json({ ok: true }));

    await program.parseAsync(["node", "apexcn", "topic", "delete", "42"]);

    expect(stderr.join("")).toBe("Missing --confirm-title for topic deletion\n");
    expect(process.exitCode).toBe(1);
  });

  test("topic create fails without category id in non-interactive mode", async () => {
    const { program, stderr } = await configuredProgram(async () => Response.json({ ok: true }));

    await program.parseAsync(["node", "apexcn", "topic", "create", "--title", "CLI title", "--content", "CLI body"]);

    expect(stderr.join("")).toBe("Missing --category-id in non-interactive mode\n");
    expect(process.exitCode).toBe(1);
  });

  test("topic dry-run and preview create still require category id without loading categories", async () => {
    const cases = [
      {
        argv: ["node", "apexcn", "topic", "create", "--title", "CLI title", "--content", "CLI body", "--dry-run"],
        message: "Missing --category-id in dry-run mode\n"
      },
      {
        argv: ["node", "apexcn", "topic", "create", "--title", "CLI title", "--content", "CLI body", "--preview"],
        message: "Missing --category-id in preview mode\n"
      }
    ];

    for (const item of cases) {
    const { program, stdout, stderr, fetch } = await configuredProgram(
      async () => Response.json({ ok: true }),
      { isStdinTTY: () => true }
    );

      await program.parseAsync(item.argv);

      expect(fetch).not.toHaveBeenCalled();
      expect(stdout.join("")).toBe("");
      expect(stderr.join("")).toBe(item.message);
      expect(process.exitCode).toBe(1);
      process.exitCode = undefined;
      vi.unstubAllGlobals();
    }
  });

  test("topic create fails without content", async () => {
    const { program, stderr } = await configuredProgram(async () => Response.json({ ok: true }));

    await program.parseAsync(["node", "apexcn", "topic", "create", "--category-id", "2", "--title", "CLI title", "--content", ""]);

    expect(stderr.join("")).toBe("content is required\n");
    expect(process.exitCode).toBe(1);
  });

  test("content-file submits file content", async () => {
    const dir = await mkdtemp(join(tmpdir(), "apexcn-content-file-"));
    const file = join(dir, "body.md");
    await writeFile(file, "file body", "utf8");
    const { program, stdout, fetch } = await configuredProgram(async () => Response.json({ ok: true, id: 42 }));

    await program.parseAsync([
      "node",
      "apexcn",
      "topic",
      "create",
      "--category-id",
      "2",
      "--title",
      "CLI title",
      "--content-file",
      file,
      "--preview"
    ]);

    expect(fetch).not.toHaveBeenCalled();
    expect(JSON.parse(stdout.join(""))).toEqual(expect.objectContaining({
      path: "/api/v1/topics",
      body: expect.objectContaining({ categoryId: 2, title: "CLI title", content: "file body" })
    }));
  });

  test("content-file dash reads explicit stdin for write commands", async () => {
    const responses = [
      { ok: true, id: 42 },
      { ok: true, id: 100 },
      { ok: true, id: 42 },
      { ok: true, id: 100 }
    ];
    const readStdin = vi.fn()
      .mockResolvedValueOnce("topic stdin body")
      .mockResolvedValueOnce("reply stdin body")
      .mockResolvedValueOnce("topic update stdin body")
      .mockResolvedValueOnce("reply update stdin body");
    const { program, stdout, fetch } = await configuredProgram(
      withOwnedTopic(async () => Response.json(responses.shift())),
      { readStdin, isStdinTTY: () => true }
    );

    await program.parseAsync(["node", "apexcn", "topic", "create", "--category-id", "2", "--title", "CLI title", "--content-file", "-", "--preview"]);
    await program.parseAsync(["node", "apexcn", "reply", "create", "42", "--content-file", "-", "--preview"]);
    await program.parseAsync(["node", "apexcn", "topic", "update", "42", "--if-version", "1", "--content-file", "-", "--preview"]);
    await program.parseAsync(["node", "apexcn", "post", "edit", "100", "--if-version", "1", "--content-file", "-", "--preview"]);

    expect(readStdin).toHaveBeenCalledTimes(4);
    expect(fetch).toHaveBeenCalledTimes(2);
    const bodies = stdout.join("").trim().split("\n").map((line) => JSON.parse(line).body);
    expect(bodies[0]).toEqual(expect.objectContaining({ categoryId: 2, title: "CLI title", content: "topic stdin body" }));
    expect(bodies[1]).toEqual(expect.objectContaining({ content: "reply stdin body" }));
    expect(bodies[2]).toEqual(expect.objectContaining({ content: "topic update stdin body", ifVersion: 1 }));
    expect(bodies[3]).toEqual(expect.objectContaining({ content: "reply update stdin body", ifVersion: 1 }));
  });

  test("required content-file dash rejects zero-length stdin without calling the API", async () => {
    const cases = [
      ["node", "apexcn", "topic", "create", "--category-id", "2", "--title", "CLI title", "--content-file", "-"],
      ["node", "apexcn", "reply", "create", "42", "--content-file", "-"],
      ["node", "apexcn", "reply", "update", "100", "--if-version", "1", "--content-file", "-"]
    ];

    for (const argv of cases) {
      const { program, stdout, stderr, fetch } = await configuredProgram(
        async () => Response.json({ ok: true }),
        { readStdin: async () => "", isStdinTTY: () => true }
      );

      await program.parseAsync(argv);

      expect(fetch).not.toHaveBeenCalled();
      expect(stdout.join("")).toBe("");
      expect(stderr.join("")).toBe("content is required\n");
      expect(process.exitCode).toBe(1);
      process.exitCode = undefined;
      vi.unstubAllGlobals();
    }
  });

  test("topic update content-file dash can send zero-length content", async () => {
    const { program, stdout, fetch } = await configuredProgram(
      withOwnedTopic(async () => Response.json({ ok: true })),
      { readStdin: async () => "", isStdinTTY: () => true }
    );

    await program.parseAsync(["node", "apexcn", "topic", "update", "42", "--if-version", "1", "--content-file", "-", "--preview"]);

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(JSON.parse(stdout.join(""))).toEqual(expect.objectContaining({
      method: "POST",
      path: "/api/v1/topics/42",
      body: expect.objectContaining({ content: "", ifVersion: 1 })
    }));
  });

  test("topic update preview without content does not read implicit stdin", async () => {
    const readStdin = vi.fn(async () => {
      throw new Error("unexpected stdin read");
    });
    const { program, stdout, fetch } = await configuredProgram(
      withOwnedTopic(async () => Response.json({ ok: true })),
      { readStdin, isStdinTTY: () => false }
    );

    await program.parseAsync(["node", "apexcn", "thread", "edit", "42", "--if-version", "1", "--title", "Updated title", "--preview", "--json"]);

    expect(readStdin).not.toHaveBeenCalled();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(JSON.parse(stdout.join(""))).toEqual(expect.objectContaining({
      kind: "write-preview",
      path: "/api/v1/topics/42",
      body: expect.objectContaining({ title: "Updated title", ifVersion: 1 })
    }));
  });

  test("content-file can still read a literal dash filename via relative path", async () => {
    const dir = await mkdtemp(join(tmpdir(), "apexcn-dash-content-file-"));
    const file = join(dir, "-");
    await writeFile(file, "dash file body", "utf8");
    const readStdin = vi.fn(async () => "stdin body");
    const { program, stdout, fetch } = await configuredProgram(
      async () => Response.json({ ok: true, id: 42 }),
      { readStdin, isStdinTTY: () => true }
    );

    await program.parseAsync(["node", "apexcn", "topic", "create", "--category-id", "2", "--title", "CLI title", "--content-file", file, "--preview"]);

    expect(readStdin).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(JSON.parse(stdout.join(""))).toEqual(expect.objectContaining({
      body: expect.objectContaining({ categoryId: 2, title: "CLI title", content: "dash file body" })
    }));
  });

  test("write commands reject both content and content-file", async () => {
    const dir = await mkdtemp(join(tmpdir(), "apexcn-content-conflict-"));
    const file = join(dir, "body.md");
    await writeFile(file, "file body", "utf8");
    const cases = [
      ["node", "apexcn", "topic", "create", "--category-id", "2", "--title", "CLI title", "--content", "inline", "--content-file", file],
      ["node", "apexcn", "topic", "update", "42", "--content", "inline", "--content-file", file],
      ["node", "apexcn", "reply", "create", "42", "--content", "inline", "--content-file", file],
      ["node", "apexcn", "reply", "update", "100", "--content", "inline", "--content-file", file]
    ];

    for (const argv of cases) {
      const { program, stdout, stderr, fetch } = await configuredProgram(async () => Response.json({ ok: true }));
      exitOverrideTree(program);

      await expect(program.parseAsync(argv)).rejects.toMatchObject({
        code: "commander.conflictingOption"
      });

      expect(fetch).not.toHaveBeenCalled();
      expect(stdout.join("")).toBe("");
      expect(stderr.join("")).toContain("error: option '--content <text>' cannot be used with option '--content-file <path>'");
      vi.unstubAllGlobals();
    }
  });

  test("missing content-file reports a CLI error instead of a stack trace", async () => {
    const dir = await mkdtemp(join(tmpdir(), "apexcn-missing-content-"));
    const topicFile = join(dir, "topic.md");
    const replyFile = join(dir, "reply.md");
    const cases = [
      { argv: ["node", "apexcn", "topic", "create", "--category-id", "2", "--title", "CLI title", "--content-file", topicFile], path: topicFile },
      { argv: ["node", "apexcn", "reply", "create", "42", "--content-file", replyFile], path: replyFile }
    ];

    for (const item of cases) {
      const { program, stdout, stderr, fetch } = await configuredProgram(async () => Response.json({ ok: true }));

      await program.parseAsync(item.argv);

      expect(fetch).not.toHaveBeenCalled();
      expect(stdout.join("")).toBe("");
      expect(stderr.join("")).toBe(`Content file not found: ${item.path}\n`);
      expect(stderr.join("")).not.toContain("ENOENT");
      expect(stderr.join("")).not.toContain("src/commands/content");
      expect(process.exitCode).toBe(1);
      process.exitCode = undefined;
      vi.unstubAllGlobals();
    }
  });

  test("favorite, subscription, and ask commands call their endpoints", async () => {
    const responses = [
      { ok: true, id: 42, changed: true, requestId: "req-fav" },
      { ok: true, id: 42, changed: true, requestId: "req-sub" },
      { answer: "APEX answer", requestId: "req-ask" }
    ];
    const { program, fetch } = await configuredProgram(async () => Response.json(responses.shift()));

    await program.parseAsync(["node", "apexcn", "favorite", "add", "42", "--json"]);
    await program.parseAsync(["node", "apexcn", "subscription", "add", "42", "--json"]);
    await program.parseAsync(["node", "apexcn", "ask", "How to use APEX?", "--top-k", "3", "--json"]);

    expect(fetch).toHaveBeenNthCalledWith(
      1,
      "https://oracleapex.cn/ords/test/api/v1/topics/42/favorite",
      expect.objectContaining({ method: "POST" })
    );
    expect(fetch).toHaveBeenNthCalledWith(
      2,
      "https://oracleapex.cn/ords/test/api/v1/topics/42/subscription",
      expect.objectContaining({ method: "POST" })
    );
    expect(fetch).toHaveBeenNthCalledWith(
      3,
      "https://oracleapex.cn/ords/test/api/v1/ask",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ question: "How to use APEX?", lang: "en", topK: 3 }) })
    );
  });

  test("ask supports text format with sources", async () => {
    const { program, stdout, fetch } = await configuredProgram(async () =>
      Response.json({
        answer: "APEX 可以用 REST Data Source。",
        sources: [
          {
            title: "REST\tData",
            url: "https://oracleapex.cn/ords/f?p=102:14:::::P14_THREAD_ID:42&cs=topic-42-checksum",
            originalUrl: "https://example.com/rest-data",
            score: 0.88,
            snippet: "第一行\n第二行"
          },
          { topicId: 43 }
        ],
        requestId: "req-ask"
      })
    );

    await program.parseAsync(["node", "apexcn", "ask", "How?", "--top-k", "2", "--format", "text"]);

    expect(fetch).toHaveBeenLastCalledWith(
      "https://oracleapex.cn/ords/test/api/v1/ask",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ question: "How?", lang: "en", topK: 2 }) })
    );
    expect(stdout.join("")).toBe([
      "Answer:",
      "APEX 可以用 REST Data Source。",
      "Sources:",
      "1. REST Data - https://oracleapex.cn/ords/f?p=102:14:::::P14_THREAD_ID:42&cs=topic-42-checksum | original https://example.com/rest-data | score 0.88 | 第一行 第二行",
      "2. 43",
      "requestId: req-ask",
      ""
    ].join("\n"));
  });

  test("ask sends scoped filters and renders filtered reference metadata", async () => {
    const { program, stdout, fetch } = await configuredProgram(async () =>
      Response.json({
        answer: "找到 2 条范围内参考。",
        confidence: "medium",
        limitations: ["filtered ask returns scoped references"],
        filters: { categoryId: 4, fromDate: "2026-07-01", toDate: "2026-07-05", tag: "ORDS" },
        references: [{ title: "ORDS update", topicId: 42, confidence: 0.7 }],
        requestId: "req-filtered-ask"
      })
    );

    await program.parseAsync([
      "node",
      "apexcn",
      "ask",
      "最近 ORDS API 有哪些更新?",
      "--top-k",
      "5",
      "--category-id",
      "4",
      "--from",
      "2026-07-01",
      "--to",
      "2026-07-05",
      "--tag",
      "ORDS",
      "--format",
      "text"
    ]);

    expect(fetch).toHaveBeenLastCalledWith(
      "https://oracleapex.cn/ords/test/api/v1/ask",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          question: "最近 ORDS API 有哪些更新?",
          lang: "zh-cn",
          topK: 5,
          categoryId: 4,
          fromDate: "2026-07-01",
          toDate: "2026-07-05",
          tag: "ORDS"
        })
      })
    );
    expect(stdout.join("")).toContain("Scoped Answer:\n找到 2 条范围内参考。\n");
    expect(stdout.join("")).toContain("confidence: medium\n");
    expect(stdout.join("")).toContain("limitations:\nfiltered ask returns scoped references\n");
    expect(stdout.join("")).toContain("filters: categoryId=4 fromDate=2026-07-01 toDate=2026-07-05 tag=ORDS\n");
  });

  test("ask preserves server-generated absolute App URLs and original links", async () => {
    const { program, stdout } = await configuredProgram(async () =>
      Response.json({
        answer: "APEXLang supports single page imports.",
        sources: [
          {
            card_title: "APEXLang import",
            card_link: "https://oracleapex.cn/ords/f?p=100:14:::::P14_THREAD_ID:29667&cs=checksum",
            source_url: "https://blog.example/apexlang-import"
          }
        ],
        requestId: "req-ask"
      })
    );

    await program.parseAsync(["node", "apexcn", "ask", "APEXLang supports single page imports?", "--json"]);

    expect(JSON.parse(stdout.join(""))).toEqual({
      answer: "APEXLang supports single page imports.",
      kind: "ask-response",
      schemaVersion: 1,
      provenance: {
        requestIds: ["req-ask"],
        sources: [
          {
            id: 29667,
            evidenceId: "S1",
            title: "APEXLang import",
            communityUrl: "https://oracleapex.cn/ords/f?p=100:14:::::P14_THREAD_ID:29667&cs=checksum",
            url: "https://oracleapex.cn/ords/f?p=100:14:::::P14_THREAD_ID:29667&cs=checksum",
            originalUrl: "https://blog.example/apexlang-import"
          }
        ]
      },
      sources: [
        {
          card_title: "APEXLang import",
          card_link: "https://oracleapex.cn/ords/f?p=100:14:::::P14_THREAD_ID:29667&cs=checksum",
          source_url: "https://blog.example/apexlang-import",
          evidenceId: "S1",
          title: "APEXLang import",
          communityUrl: "https://oracleapex.cn/ords/f?p=100:14:::::P14_THREAD_ID:29667&cs=checksum",
          url: "https://oracleapex.cn/ords/f?p=100:14:::::P14_THREAD_ID:29667&cs=checksum",
          threadUrl: "https://oracleapex.cn/ords/f?p=100:14:::::P14_THREAD_ID:29667&cs=checksum",
          originalUrl: "https://blog.example/apexlang-import"
        }
      ],
      synthesisPolicy: {
        visibleCitationLabel: "title",
        forbidBareEvidenceIdLabels: true,
        refuseUnsupportedClaims: true
      },
      requestId: "req-ask"
    });
  });

  test("ask preserves server-generated reply URLs without reconstructing anchors", async () => {
    const { program, stdout } = await configuredProgram(async () =>
      Response.json({
        answer: "Use the accepted reply.",
        sources: [
          {
            topicId: 29667,
            replyId: 91,
            threadUrl: "https://oracleapex.cn/ords/f?p=100:14:::::P14_THREAD_ID:29667&cs=checksum",
            replyUrl: "https://oracleapex.cn/ords/f?p=100:14:::::P14_THREAD_ID:29667&cs=checksum#post_91"
          }
        ]
      })
    );

    await program.parseAsync(["node", "apexcn", "ask", "Which reply?", "--json"]);

    expect(JSON.parse(stdout.join("")).sources[0]).toEqual(expect.objectContaining({
      url: "https://oracleapex.cn/ords/f?p=100:14:::::P14_THREAD_ID:29667&cs=checksum#post_91",
      threadUrl: "https://oracleapex.cn/ords/f?p=100:14:::::P14_THREAD_ID:29667&cs=checksum",
      replyUrl: "https://oracleapex.cn/ords/f?p=100:14:::::P14_THREAD_ID:29667&cs=checksum#post_91"
    }));
  });

  test("ask does not reconstruct a community URL from a relative backend link", async () => {
    const { program, stdout } = await configuredProgram(async () =>
      Response.json({
        answer: "ORDS 403 should be checked against the granted roles.",
        answerable: true,
        sources: [
          {
            id: 23142,
            title: "APEX、ORDS 与 REST Enabled SQL",
            url: "https://blog.example/apex-ords",
            threadUrl: "f?p=100:14:::::P14_THREAD_ID:23142",
            source_url: "https://blog.example/apex-ords"
          }
        ],
        requestId: "req-relative-thread"
      })
    );

    await program.parseAsync(["node", "apexcn", "ask", "ORDS 403?", "--json"]);

    const output = JSON.parse(stdout.join(""));
    expect(output).toEqual(expect.objectContaining({
      sources: [
        expect.objectContaining({
          originalUrl: "https://blog.example/apex-ords"
        })
      ],
      provenance: {
        requestIds: ["req-relative-thread"],
        sources: [
          expect.objectContaining({
            id: 23142,
            originalUrl: "https://blog.example/apex-ords"
          })
        ]
      }
    }));
    expect(output.sources[0]).not.toHaveProperty("url");
    expect(output.sources[0]).not.toHaveProperty("threadUrl");
    expect(output.provenance.sources[0]).not.toHaveProperty("url");
    expect(stdout.join("")).not.toContain("https://oracleapex.cn/t/23142");
  });

  test.each([
    ["card_link", "/ords/r/api/apexcn-forums/topic?p14_thread_id=23771&cs=signed&lang=zh-cn", 23771],
    ["threadUrl", "/ords/r/dev/community/thread-detail?lang=en&P14_THREAD_ID=0042&cs=signed", 42],
    ["replyUrl", "/ords/r/api/apexcn-forums/topic?cs=signed&p14_thread_id=42&lang=en#post_91", 42],
    ["canonicalUrl", "/ords/r/api/apexcn-forums/topic?P14_THREAD_ID=9007199254740993", "9007199254740993"],
    ["url", "/ords/api/community/t/42?lang=en#post_91", 42],
    ["url", "/ords/f?p=100:14:::::P14_THREAD_ID:42&cs=signed", 42],
    ["url", "/ords/r/api/apexcn-forums/topic?p14_thread_id=42&P14_THREAD_ID=43", undefined],
    ["url", "/ords/r/api/apexcn-forums/topic?p14_thread_id=42x", undefined],
    ["url", "/ords/r/api/apexcn-forums/topic?p14_thread_id=0", undefined],
    ["url", "/ords/r/api/apexcn-forums/board?p14_thread_id=42", undefined],
    ["url", "/ords/r/api/apexcn-forums/topic?redirect=/t/42#p14_thread_id=43", undefined]
  ])("ask keeps %s unchanged and identifies only unambiguous topics in %s", async (key, path, id) => {
    const link = "https://oracleapex.cn" + path;
    const { program, stdout } = await configuredProgram(async () => Response.json({
      data: { answer: "APEX", references: [{ card_title: "APEX", [key]: link }] }
    }));
    await program.parseAsync(["node", "apexcn", "ask", "APEX", "--json"]);
    const output = JSON.parse(stdout.join(""));
    expect(output.references[0].communityUrl).toBe(link);
    expect(output.provenance.sources[0].communityUrl).toBe(link);
    expect(output.provenance.sources[0].id).toBe(id);
  });

  test.each(["url", "threadUrl", "replyUrl", "card_link"])("ask reads a relative %s without manufacturing an absolute citation", async (key) => {
    const relative = "/ords/r/api/apexcn-forums/topic?p14_thread_id=23771&cs=sample&lang=en#post_42";
    const { program, stdout } = await configuredProgram(async () => Response.json({
      data: { answer: "APEX", references: [{ title: "APEX", [key]: relative }] }
    }));
    await program.parseAsync(["node", "apexcn", "ask", "APEX", "--json"]);
    const output = JSON.parse(stdout.join(""));
    expect(output.provenance.sources[0].id).toBe(23771);
    expect(output.provenance.sources[0]).not.toHaveProperty("communityUrl");
    expect(stdout.join("")).not.toContain("https://oracleapex.cn/ords/r/");
  });

  test("ask takes server IDs before URL hints and ignores external source URLs", async () => {
    const link = "https://oracleapex.cn/ords/r/api/apexcn-forums/topic?p14_thread_id=42&cs=signed";
    const external = "https://example.org/ords/r/api/apexcn-forums/topic?p14_thread_id=88";
    const { program, stdout } = await configuredProgram(async () => Response.json({
      answer: "APEX", references: [
        { title: "A", id: 9, card_link: link },
        { title: "B", doc_id: 10, card_link: link },
        { title: "C", originalUrl: "https://example.org/t/99", card_link: external },
        { title: "D", card_link: external },
        { title: "E", topicId: 12, replyUrl: link + "#post_90" }
      ]
    }));
    await program.parseAsync(["node", "apexcn", "ask", "APEX", "--lang", "zh-cn", "--json"]);
    const { provenance } = JSON.parse(stdout.join(""));
    expect(provenance.sources.map((source: { id?: number }) => source.id)).toEqual([9, 10, undefined, undefined, 12]);
  });

  test("ask normalizes wrapped backend data responses", async () => {
    const { program, stdout } = await configuredProgram(async () =>
      Response.json({
        status: "OK",
        message: "LIMITED_TRUSTED_REFERENCES",
        data: {
          request_id: "req-wrapped",
          request_url: "f?p=:120:::::P20_REQUEST_ID:req-wrapped",
          answer: "401 通常先检查 token 和授权。",
          references: [
            {
              card_title: "ORDS OAuth",
              card_link: "https://oracleapex.cn/ords/f?p=100:14:::::P14_THREAD_ID:23722&cs=checksum",
              source_url: "https://oracleapex.cn/ords/r/apex-cn/website/thread"
            }
          ]
        }
      })
    );

    await program.parseAsync(["node", "apexcn", "ask", "APEX 调 ORDS REST API 返回 401，新手应该怎么排查？", "--json"]);

    expect(JSON.parse(stdout.join(""))).toEqual(expect.objectContaining({
      status: "OK",
      message: "LIMITED_TRUSTED_REFERENCES",
      answer: "401 通常先检查 token 和授权。",
      requestId: "req-wrapped",
      references: [
        expect.objectContaining({
          card_title: "ORDS OAuth",
          evidenceId: "S1",
          title: "ORDS OAuth",
          communityUrl: "https://oracleapex.cn/ords/f?p=100:14:::::P14_THREAD_ID:23722&cs=checksum",
          url: "https://oracleapex.cn/ords/f?p=100:14:::::P14_THREAD_ID:23722&cs=checksum",
          threadUrl: "https://oracleapex.cn/ords/f?p=100:14:::::P14_THREAD_ID:23722&cs=checksum"
        })
      ],
      synthesisPolicy: {
        visibleCitationLabel: "title",
        forbidBareEvidenceIdLabels: true,
        refuseUnsupportedClaims: true
      },
      provenance: {
        requestIds: ["req-wrapped"],
        sources: [
          expect.objectContaining({
            evidenceId: "S1",
            title: "ORDS OAuth",
            communityUrl: "https://oracleapex.cn/ords/f?p=100:14:::::P14_THREAD_ID:23722&cs=checksum",
            originalUrl: "https://oracleapex.cn/ords/r/apex-cn/website/thread"
          })
        ]
      }
    }));
    expect(JSON.parse(stdout.join(""))).not.toHaveProperty("request_url");
    expect(JSON.parse(stdout.join(""))).not.toHaveProperty("requestUrl");
  });

  test("ask preserves an absolute server-generated request page URL", async () => {
    const requestUrl = "https://oracleapex.cn/ords/f?p=100:120:::::P20_REQUEST_ID:req-absolute&cs=checksum";
    const { program, stdout } = await configuredProgram(async () =>
      Response.json({
        status: "OK",
        request_id: "req-absolute",
        request_url: requestUrl,
        answer: "请先检查 token。",
        references: []
      })
    );

    await program.parseAsync(["node", "apexcn", "ask", "ORDS 401?", "--json"]);

    expect(JSON.parse(stdout.join(""))).toEqual(expect.objectContaining({
      requestId: "req-absolute",
      requestUrl
    }));
    expect(JSON.parse(stdout.join(""))).not.toHaveProperty("request_url");
  });

  test("ask preserves additive top-level RAG fields when legacy data is present", async () => {
    const { program, stdout } = await configuredProgram(async () =>
      Response.json({
        status: "OK",
        message: "LIMITED_TRUSTED_REFERENCES",
        data: {
          request_id: "req-legacy",
          answer: "legacy answer",
          references: [{ id: 23722, title: "legacy source", url: "https://oracleapex.cn/t/23722" }]
        },
        requestId: "req-top-level",
        answer: "top-level answer",
        answerable: true,
        fallback: false,
        confidence: { level: "medium", score: 0.5 },
        limitations: ["The answer is based on fewer than 10 trusted references."],
        sources: [{ id: 23722, title: "ORDS OAuth", url: "https://oracleapex.cn/t/23722" }],
        citations: [{ id: 23722, title: "ORDS OAuth", url: "https://oracleapex.cn/t/23722" }]
      })
    );

    await program.parseAsync(["node", "apexcn", "ask", "ORDS 401 怎么排查？", "--json"]);

    expect(JSON.parse(stdout.join(""))).toEqual(expect.objectContaining({
      answer: "top-level answer",
      answerable: true,
      fallback: false,
      confidence: { level: "medium", score: 0.5 },
      requestId: "req-top-level",
      sources: [expect.objectContaining({ id: 23722, title: "ORDS OAuth" })],
      citations: [expect.objectContaining({ id: 23722, title: "ORDS OAuth" })],
      provenance: {
        requestIds: ["req-top-level"],
        sources: [expect.objectContaining({ id: 23722, title: "ORDS OAuth" })]
      }
    }));
  });

  test("ask returns a context-needed fallback for short follow-up questions", async () => {
    const { program, stdout, stderr, fetch } = await configuredProgram(async () => Response.json({ answer: "unexpected" }));

    await program.parseAsync(["node", "apexcn", "ask", "那第一步怎么确认？", "--top-k", "3", "--json"]);

    expect(fetch).not.toHaveBeenCalled();
    expect(stderr.join("")).toBe("");
    expect(process.exitCode).toBeUndefined();
    expect(JSON.parse(stdout.join(""))).toEqual({
      answerable: false,
      needsContext: true,
      kind: "ask-response",
      schemaVersion: 1,
      provenance: {
        requestIds: [],
        sources: []
      },
      fallback: {
        reason: "needs-context",
        message: "这个追问缺少上一轮问题或引用上下文。请把完整背景写进问题，或使用 --context 提供上一轮主题后再问。",
        suggestedQueries: ["那第一步怎么确认"],
        suggestedCommands: [
          "apexcn search \"那第一步怎么确认\" --json",
          "apexcn research \"那第一步怎么确认\" --json"
        ]
      }
    });
  });

  test("ask sends explicit context with short follow-up questions", async () => {
    const { program, fetch } = await configuredProgram(async () =>
      Response.json({ answer: "先确认 token URL。", references: [{ topicId: 23722 }], requestId: "req-context" })
    );

    await program.parseAsync([
      "node",
      "apexcn",
      "ask",
      "那第一步怎么确认？",
      "--context",
      "APEX 调 ORDS REST API 返回 401",
      "--top-k",
      "3",
      "--json"
    ]);

    expect(fetch).toHaveBeenLastCalledWith(
      "https://oracleapex.cn/ords/test/api/v1/ask",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          question: "上下文：APEX 调 ORDS REST API 返回 401\n追问：那第一步怎么确认？",
          lang: "zh-cn",
          topK: 3
        })
      })
    );
  });

  test("ask marks no-reference answers as not answerable in JSON", async () => {
    const { program, stdout } = await configuredProgram(async () =>
      Response.json({
        answer: "这是一段没有引用支撑的回答。",
        references: [],
        requestId: "req-no-ref"
      })
    );

    await program.parseAsync(["node", "apexcn", "ask", "APEX 邮件发送失败怎么办？", "--json"]);

    const output = JSON.parse(stdout.join(""));
    expect(output).toEqual(expect.objectContaining({
      answer: "这是一段没有引用支撑的回答。",
      answerable: false,
      noTrustedReferences: true,
      requestId: "req-no-ref",
      fallback: expect.objectContaining({
        reason: "no-trusted-references",
        message: expect.stringContaining("没有找到可引用的社区资料"),
        suggestedQueries: ["APEX 邮件发送失败怎么办"],
        suggestedCommands: [
          "apexcn search \"APEX 邮件发送失败怎么办\" --json",
          "apexcn research \"APEX 邮件发送失败怎么办\" --json"
        ]
      })
    }));
    expect(stdout.join("")).not.toContain("�");
  });

  test("ask text output falls back when references are absent or confidence is low", async () => {
    const { program, stdout } = await configuredProgram(async () =>
      Response.json({
        answer: "不要把这段当成可信结论。",
        confidence: "low",
        sources: [{ topicId: 42 }],
        requestId: "req-low-confidence"
      })
    );

    await program.parseAsync(["node", "apexcn", "ask", "ORDS 401 如何排查？", "--format", "text"]);

    const text = stdout.join("");
    expect(text).toContain("Answerable: false\n");
    expect(text).toContain("回答置信度过低");
    expect(text).toContain("apexcn search \"ORDS 401 如何排查\" --json");
    expect(text).toContain("apexcn research \"ORDS 401 如何排查\" --json");
    expect(text).toContain("requestId: req-low-confidence");
    expect(text).not.toContain("Answer:\n不要把这段当成可信结论。");
  });

  test("ask maps no-reference server errors to a stable fallback", async () => {
    const { program, stdout } = await configuredProgram(async () =>
      Response.json({
        ok: false,
        error: { code: "NO_TRUSTED_REFERENCES", message: "没有可引用资料" },
        requestId: "req-no-trusted"
      })
    );

    await program.parseAsync(["node", "apexcn", "ask", "不存在的 APEX 主题", "--json"]);

    const output = JSON.parse(stdout.join(""));
    expect(output.answerable).toBe(false);
    expect(output.fallback.reason).toBe("no-trusted-references");
    expect(output.fallback.message).toContain("没有找到可引用的社区资料");
    expect(output.requestId).toBe("req-no-trusted");
  });

  test("ask returns an answerable false JSON fallback when rate limited", async () => {
    const { program, stdout, stderr } = await configuredProgram(async () =>
      Response.json({
        error: {
          message: "Rate limit exceeded",
          requestId: "req-rate",
          retryAfterSeconds: 60,
          windowSeconds: 60
        }
      }, { status: 429 })
    );

    await program.parseAsync(["node", "apexcn", "ask", "Interactive Grid 怎么入门？", "--top-k", "3", "--json"]);

    expect(stderr.join("")).toBe("");
    expect(process.exitCode).toBeUndefined();
    expect(JSON.parse(stdout.join(""))).toEqual(expect.objectContaining({
      answerable: false,
      rateLimited: true,
      retryAfterSeconds: 60,
      windowSeconds: 60,
      requestId: "req-rate",
      error: {
        type: "http",
        status: 429,
        message: "Rate limit exceeded"
      },
      fallback: expect.objectContaining({
        reason: "rate-limited",
        message: expect.stringContaining("请等待 60 秒后重试"),
        suggestedQueries: ["Interactive Grid 怎么入门"],
        suggestedCommands: [
          "apexcn search \"Interactive Grid 怎么入门\" --json",
          "apexcn research \"Interactive Grid 怎么入门\" --json"
        ]
      })
    }));
  });

  test("reply and relation write commands can print dry-run plans without calling the API", async () => {
    const { program, stdout, fetch } = await configuredProgram(async () => Response.json({ ok: true }));

    await program.parseAsync(["node", "apexcn", "reply", "create", "42", "--content", "Reply body", "--dry-run"]);
    await program.parseAsync(["node", "apexcn", "post", "edit", "100", "--content", "Reply updated", "--dry-run"]);
    await program.parseAsync(["node", "apexcn", "reply", "delete", "100", "--yes", "--force", "--dry-run"]);
    await program.parseAsync(["node", "apexcn", "reply", "mark-answer", "42", "100", "--dry-run"]);
    await program.parseAsync(["node", "apexcn", "reply", "unmark-answer", "42", "100", "--dry-run"]);
    await program.parseAsync(["node", "apexcn", "favorite", "add", "100", "--target", "reply", "--dry-run"]);
    await program.parseAsync(["node", "apexcn", "favorite", "add", "42", "--dry-run"]);
    await program.parseAsync(["node", "apexcn", "subscription", "remove", "42", "--dry-run"]);

    expect(fetch).not.toHaveBeenCalled();
    expect(stdout.join("")).not.toContain("abcdefghijklmnopqrstuvwxyz");
    expect(stdout.join("")).not.toContain("Bearer");
    expect(stdout.join("")).not.toContain("Authorization");
    expect(stdout.join("")).not.toContain("X-APEXCN-API-Key");
    const plans = stdout.join("").trim().split("\n").map((line) => JSON.parse(line));
    expect(plans).toEqual([
      {
        dryRun: true,
        preview: false,
        mode: "dry-run",
        profile: "test@oci",
        baseUrl: "https://oracleapex.cn/ords/test",
        method: "POST",
        path: "/api/v1/topics/42/replies",
        body: { content: "Reply body" }
      },
      {
        dryRun: true,
        preview: false,
        mode: "dry-run",
        profile: "test@oci",
        baseUrl: "https://oracleapex.cn/ords/test",
        method: "POST",
        path: "/api/v1/replies/100",
        body: { content: "Reply updated" }
      },
      {
        dryRun: true,
        preview: false,
        mode: "dry-run",
        profile: "test@oci",
        baseUrl: "https://oracleapex.cn/ords/test",
        method: "DELETE",
        path: "/api/v1/replies/100",
        body: { confirmId: 100 }
      },
      {
        dryRun: true,
        preview: false,
        mode: "dry-run",
        profile: "test@oci",
        baseUrl: "https://oracleapex.cn/ords/test",
        method: "POST",
        path: "/api/v1/topics/42/replies/100/correct-answer",
        body: {}
      },
      {
        dryRun: true,
        preview: false,
        mode: "dry-run",
        profile: "test@oci",
        baseUrl: "https://oracleapex.cn/ords/test",
        method: "DELETE",
        path: "/api/v1/topics/42/replies/100/correct-answer",
        body: {}
      },
      {
        dryRun: true,
        preview: false,
        mode: "dry-run",
        profile: "test@oci",
        baseUrl: "https://oracleapex.cn/ords/test",
        method: "POST",
        path: "/api/v1/replies/100/favorite",
        body: {}
      },
      {
        dryRun: true,
        preview: false,
        mode: "dry-run",
        profile: "test@oci",
        baseUrl: "https://oracleapex.cn/ords/test",
        method: "POST",
        path: "/api/v1/topics/42/favorite"
      },
      {
        dryRun: true,
        preview: false,
        mode: "dry-run",
        profile: "test@oci",
        baseUrl: "https://oracleapex.cn/ords/test",
        method: "DELETE",
        path: "/api/v1/topics/42/subscription"
      }
    ]);
  });

  test("dry-run output is pretty printed when json is requested", async () => {
    const { program, stdout, fetch } = await configuredProgram(async () => Response.json({ ok: true }));

    await program.parseAsync(["node", "apexcn", "favorite", "add", "42", "--dry-run", "--json"]);

    expect(fetch).not.toHaveBeenCalled();
    expect(stdout.join("")).toBe([
      "{",
      "  \"dryRun\": true,",
      "  \"preview\": false,",
      "  \"mode\": \"dry-run\",",
      "  \"profile\": \"test@oci\",",
      "  \"baseUrl\": \"https://oracleapex.cn/ords/test\",",
      "  \"method\": \"POST\",",
      "  \"path\": \"/api/v1/topics/42/favorite\"",
      "}",
      ""
    ].join("\n"));
  });
});
