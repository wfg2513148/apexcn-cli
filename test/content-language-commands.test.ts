import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { createProgram } from "../src/index.js";
import { SUPPORTED_API_CONTRACT_VERSIONS } from "../src/core/capability-compatibility.js";

afterEach(() => { vi.unstubAllGlobals(); process.exitCode = undefined; });

async function fixture(emptyReads = false) {
  const root = await mkdtemp(join(tmpdir(), "apexcn-language-"));
  const configPath = join(root, "config.json");
  await writeFile(configPath, JSON.stringify({ current: "test", profiles: {
    test: { baseUrl: "https://community.invalid/ords/dev", token: "abcdefghijklmnopqrstuvwxyz" }
  }}));
  const calls: URL[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
    const url = new URL(String(input)); calls.push(url);
    const lang = url.searchParams.get("lang") ?? "zh-cn";
    if (url.pathname.endsWith("/capabilities")) return Response.json({
      kind: "capabilities", contractVersion: "0.10.0-candidate",
      supportedContractVersions: [...SUPPORTED_API_CONTRACT_VERSIONS], requestId: "req_cap",
      capabilities: [{ id: "personal-community", available: true, endpoints: ["/me/search"] }]
    });
    if (url.pathname.endsWith("/me")) return Response.json({ user: { id: 1 }, requestId: "req_me" });
    if (url.pathname.endsWith("/topics/42")) return Response.json({ requestId: "req_detail", contentLanguage: lang,
      topic: { id: 42, createdBy: 1, title: lang === "en" ? "English APEX" : "中文 APEX",
        content: "Original ```code``` | table | 😀", translationStatus: "STALE",
        url: "https://oracleapex.cn/t/42", canonicalUrl: "https://oracleapex.cn/t/42" },
      replies: [{ id: 12, content: "原文回复", isUseful: true }]
    });
    return Response.json({ requestId: "req_list", contentLanguage: lang,
      items: emptyReads ? [] : [{ id: 42, topicId: 42, title: "APEX", url: "https://oracleapex.cn/t/42" }], page: { hasMore: false } });
  }));
  const output: string[] = [];
  const errors: string[] = [];
  const program = createProgram({ configPath, stdout: t => output.push(t), stderr: t => errors.push(t) });
  const override = (command: typeof program): void => { command.exitOverride(); command.commands.forEach(override); };
  override(program);
  const run = async (args: string[]) => { output.length = 0; await program.parseAsync(args, { from: "user" }); return JSON.parse(output.join("")); };
  return { program, run, calls, errors };
}

test.each([
  ["category", "list"], ["stats", "category"], ["stats", "tag"], ["search", "APEX"],
  ["topic", "list"], ["topic", "recent"], ["topic", "view", "42"],
  ["me", "topics"], ["me", "replies"], ["me", "favorites"], ["me", "subscriptions"],
  ["me", "dashboard"], ["me", "search", "APEX"],
  ["research", "APEX"], ["rag", "retrieve", "APEX", "--query", "APEX"]
])("public language selection reaches every content request: %s", async (...args: string[]) => {
  const { run, calls } = await fixture();
  await run([...args, "--lang", "en", "--json"]);
  const reads = calls.filter(u => !u.pathname.endsWith("/me") && !u.pathname.endsWith("/capabilities") && !u.pathname.endsWith("/me/stats"));
  expect(reads.length).toBeGreaterThan(0);
  expect(reads.every(u => u.searchParams.get("lang") === "en")).toBe(true);
  expect(calls.filter(u => u.pathname.endsWith("/me") || u.pathname.endsWith("/capabilities")).every(u => !u.searchParams.has("lang"))).toBe(true);
});

test("a second parse returns to default language and invalid language sends no request", async () => {
  const { run, calls } = await fixture();
  await run(["category", "list", "--lang", "en", "--json"]);
  await run(["category", "list", "--json"]);
  expect(calls.at(-1)?.searchParams.has("lang")).toBe(false);
  calls.length = 0;
  await expect(run(["category", "list", "--lang", "fr", "--json"])).rejects.toThrow();
  expect(calls).toHaveLength(0);
});

test.each([
  ["search", "How do I use APEX?", "en"],
  ["search", "APEX の使用方法は？", "en"],
  ["search", "APEX 如何使用？", "zh-cn"],
  ["research", "Comment utiliser APEX ?", "en"],
  ["research", "APEX 如何使用？", "zh-cn"],
  ["me search", "How do I use APEX?", "en"],
  ["me search", "中文问题 APEX", "zh-cn"],
  ["rag retrieve", "How do I use APEX?", "en"],
  ["rag retrieve", "APEX 如何使用？", "zh-cn"]
])("%s infers language from the original question: %s", async (command, question, language) => {
  const { run, calls } = await fixture();
  const result = await run([...command.split(" "), question,
    ...(command === "rag retrieve" ? ["--query", "APEX", "--context", "中文历史上下文"] : []), "--json"]);
  const reads = calls.filter(u => u.pathname.endsWith("/search") || u.pathname.endsWith("/topics/42"));
  expect(reads.length).toBeGreaterThan(0);
  expect(reads.every(u => u.searchParams.get("lang") === language)).toBe(true);
  if (command === "research") {
    expect(result.requestedContentLanguage).toBe(language);
    expect(result.topics[0].title).toBe(language === "en" ? "English APEX" : "中文 APEX");
  }
  if (command === "rag retrieve") {
    expect(result.requestedContentLanguage).toBe(language);
    expect(result.evidence.find((e: { type: string }) => e.type === "topic").title)
      .toBe(language === "en" ? "English APEX" : "中文 APEX");
  }
});

test("explicit override and repeated parses cannot leak inferred language", async () => {
  const { run, calls } = await fixture();
  for (const [question, explicit, expected] of [
    ["中文问题", "en", "en"], ["English question", "zh-cn", "zh-cn"],
    ["English question", undefined, "en"], ["中文问题", undefined, "zh-cn"]
  ] as const) {
    calls.length = 0;
    await run(["search", question, ...(explicit ? ["--lang", explicit] : []), "--json"]);
    expect(calls.at(-1)?.searchParams.get("lang")).toBe(expected);
  }
  await run(["topic", "view", "42", "--json"]);
  expect(calls.at(-1)?.searchParams.has("lang")).toBe(false);
});

test("manifest and derived evidence expose language without translating replies", async () => {
  const { run } = await fixture();
  const manifest = await run(["commands", "--json"]);
  expect(manifest.commands.find((c: { path: string }) => c.path === "topic view").options.join(" ")).toContain("--lang");
  const research = await run(["research", "APEX", "--lang", "en", "--json"]);
  expect(research.topics[0]).toMatchObject({ contentLanguage: "en", translationStatus: "STALE" });
  const rag = await run(["rag", "retrieve", "APEX", "--query", "APEX", "--lang", "en", "--json"]);
  expect(rag.evidence.find((e: { type: string }) => e.type === "topic")).toMatchObject({ contentLanguage: "en", translationStatus: "STALE" });
  expect(rag.evidence.find((e: { type: string }) => e.type === "correct-answer").content).toBe("原文回复");
  expect(rag.evidence.find((e: { type: string }) => e.type === "correct-answer").title).toBe("English APEX — Correct answer");
});

test("English research without trusted sources gives an English explanation", async () => {
  const { run } = await fixture(true);
  const result = await run(["research", "How does ORDS work?", "--json"]);
  expect(result.fallback.message).toContain("No citable community sources");
  expect(result.fallback.message).not.toMatch(/\p{Script=Han}/u);
});


test("all eighteen language commands and their topic alias have the documented option", async () => {
  const { run, calls } = await fixture(); const manifest = await run(["commands", "--json"]);
  const ids = new Set(["category.list", "stats.category", "stats.tag", "search", "topic.list", "topic.recent", "topic.view", "me.dashboard", "me.search", "me.topics", "me.replies", "me.favorites", "me.subscriptions", "research", "rag.retrieve", "collection.build", "collection.favorites", "ask"]);
  const actual = manifest.commands.filter((c: { options: string[] }) => c.options.some(o => o.startsWith("--lang"))).map((c: { id: string }) => c.id);
  expect(new Set(actual)).toEqual(ids);
  await run(["thread", "view", "42", "--lang", "en", "--json"]);
  expect(calls.filter(u => u.pathname.endsWith("/topics/42")).length).toBeGreaterThan(0);
  expect(calls.filter(u => u.pathname.endsWith("/topics/42")).every(u => u.searchParams.get("lang") === "en")).toBe(true);
});

test.each([
  ["INVALID_CURSOR_LANGUAGE", "INVALID_CURSOR_LANGUAGE"],
  ["INVALID_CURSOR", "HTTP_400"]
])("search preserves cursor-language rejection without changing other HTTP codes: %s", async (serverCode, expectedCode) => {
  const { program, errors } = await fixture();
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: {
    code: serverCode, message: "cursor language differs from request", requestId: "req_cursor_language"
  } }, { status: 400 })));
  await program.parseAsync(["search", "APEX", "--lang", "zh-cn", "--cursor", "english-cursor", "--json"], { from: "user" });
  expect(process.exitCode).toBe(1);
  expect(JSON.parse(errors.join("")).error).toMatchObject({
    code: expectedCode, status: 400, requestId: "req_cursor_language"
  });
});

test.each([
  ["en", 404, "CONTENT_LANGUAGE_UNAVAILABLE", "CONTENT_LANGUAGE_UNAVAILABLE", "CONTENT_LANGUAGE_UNAVAILABLE"],
  ["zh-cn", 404, "CONTENT_LANGUAGE_UNAVAILABLE", "CONTENT_LANGUAGE_UNAVAILABLE", "CONTENT_LANGUAGE_UNAVAILABLE"],
  ["en", 404, "NOT_FOUND", "NOT_FOUND", "RESOURCE_NOT_FOUND"],
  ["zh-cn", 404, "UNKNOWN_TOPIC", "NOT_FOUND", "RESOURCE_NOT_FOUND"],
  ["en", 400, "CONTENT_LANGUAGE_UNAVAILABLE", "HTTP_400", undefined]
])("topic view --lang %s distinguishes HTTP %i %s without retrying another edition", async (lang, status, code, expected, remediation) => {
  const { program, errors } = await fixture();
  const requests = mockEditionFailure(code, status);
  await program.parseAsync(["topic", "view", "42", "--lang", lang, "--json"], { from: "user" });
  expect(process.exitCode).toBe(1);
  const { error } = JSON.parse(errors.join(""));
  expect(error).toMatchObject({ code: expected, status, requestId: "req_edition" });
  expect(error.remediation?.code).toBe(remediation);
  if (expected === "CONTENT_LANGUAGE_UNAVAILABLE") expect(error.remediation.actions.join(" ")).toContain("--lang");
  expect(requests).toEqual([lang]);
});

test("topic view explains a missing default edition in plain text", async () => {
  const { program, errors } = await fixture();
  const requests = mockEditionFailure("CONTENT_LANGUAGE_UNAVAILABLE", 404);
  await program.parseAsync(["topic", "view", "42"], { from: "user" });
  expect(errors.join("")).toContain("暂无中文版本");
  expect(errors.join("")).toContain("--lang");
  expect(errors.join("")).not.toContain("doctor");
  expect(requests).toEqual([null]);
});

function mockEditionFailure(code: string, status: number) {
  const requests: Array<string | null> = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/me")) return Response.json({ user: { id: 1 }, requestId: "req_me" });
    requests.push(url.searchParams.get("lang"));
    return Response.json({ error: { code, message: "暂无中文版本", requestId: "req_edition" } }, { status });
  }));
  return requests;
}
