import { readFile } from "node:fs/promises";
import { stdin as processStdin, stdout as processStdout } from "node:process";
import { createInterface } from "node:readline/promises";
import { Command, InvalidArgumentError, Option } from "commander";
import { isLosslessNumber } from "lossless-json";
import { ConfigFileError } from "../config.js";
import { currentContentLanguage, runWithCliRequestContext } from "../core/request-context.js";
import { createApiClient } from "../core/api-client.js";
import { isAdminOperationsV2Response, matchesAdminOperationsV2Filters } from "../core/admin-operations-v2.js";
import { isExactSafeIntegerInput, isPreciseObject, normalizeTopicForSelection, parsePreciseJson, precisePositiveIdKey, safeApiId, stringifyPreciseJson, toNativeApiNumbers, UnsafeApiIdError } from "../core/precise-json.js";
import { assessCapabilityCompatibility } from "../core/capability-compatibility.js";
import { formatHttpErrorText, formatTransportErrorText, remediationForHttpError, remediationForTransportError, stableErrorCode } from "../core/errors.js";
import { loadRuntimeSession } from "../core/runtime-session.js";
import { sanitizeUrlForDisplay } from "../core/url-redaction.js";
import { confirmWriteOperation, createWriteOperation, type WriteOperationRequest, type WriteOperationSession } from "../core/write-operation.js";
import {
  adminOperations,
  adminOperationsV2,
  askCommunity,
  listAdmins,
  listCategories,
  listTopics,
  recentTopics as recentTopicsCore,
  researchTopics as researchTopicsCore,
  searchTopics,
  viewTopic
} from "../core/services.js";
import { HttpError, NetworkError, redactSecret, requestJson, TimeoutError } from "../http.js";
import { blockText, fieldText, isRecord, itemsFromData, outputFormat, parseOutputFormat, printData, printError, usesJsonOutput, validateFormatOptions, type FormatOption, type JsonOption } from "../output.js";
import type { CommandIo } from "./auth.js";

type ApiCommandOptions = CommandIo & {
  configPath?: string;
  readStdin?: () => Promise<string>;
  isStdinTTY?: () => boolean;
};

type Session = {
  profile: string;
  baseUrl: string;
  token: string;
};

type DryRunOption = {
  dryRun?: boolean;
  preview?: boolean;
};

type ErrorFormatOption = FormatOption;

type ApiRequestPlan = {
  method: string;
  path: string;
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
};

type TopicFilterOptions = {
  categoryId?: number;
  pageSize?: number;
  cursor?: string;
  offset?: number;
  from?: string;
  to?: string;
  fromDate?: string;
  toDate?: string;
  tag?: string;
  tags?: string;
  author?: string;
  authorId?: number;
  sourceDomain?: string;
  originalUrl?: string;
  contentType?: string;
  sourceType?: string;
  status?: string;
  view?: string;
  sort?: string;
  featured?: boolean;
  pinned?: boolean;
  locked?: boolean;
  unanswered?: boolean;
  hasUsefulReply?: boolean;
};

type StatsFilterOptions = {
  from?: string;
  to?: string;
  fromDate?: string;
  toDate?: string;
  top?: number;
  limit?: number;
  pageSize?: number;
};

type AdminOperationsOptions = FormatOption & {
  from?: string;
  to?: string;
  userId?: number;
  limit?: number;
};

type AdminOperationsV2Options = Omit<AdminOperationsOptions, "userId"> & { userId?: string };

type AskFilterOptions = {
  topK?: number;
  categoryId?: number;
  from?: string;
  to?: string;
  fromDate?: string;
  toDate?: string;
  tag?: string;
};

type RagRetrieveOptions = FormatOption & {
  query?: string[];
  topK?: number;
  context?: string;
  categoryId?: number;
  fromDate?: string;
  toDate?: string;
  tag?: string;
};

export function createConfirmCommand(options: ApiCommandOptions): Command {
  return new Command("confirm")
    .description("confirm and execute a previously previewed community change")
    .argument("<operation-id>", "operation id shown by topic or reply preview")
    .requiredOption("--yes", "confirm the exact previewed change")
    .option("--json", "pretty-print JSON")
    .action(async (operationId: string, commandOptions: JsonOption & { yes: boolean }) => {
      await runApi(options, commandOptions, async (session) => {
        try {
          const result = await confirmWriteOperation({
            configPath: options.configPath,
            session,
            operationId
          });
          printData(options, result, commandOptions.json);
        } catch (error) {
          if (error instanceof HttpError || error instanceof NetworkError || error instanceof TimeoutError) {
            throw error;
          }
          printError(options, {
            type: "safety",
            message: error instanceof Error ? error.message : String(error),
            exitCode: 1
          }, undefined, commandOptions.json);
          process.exitCode = 1;
        }
      });
    });
}

export function createCategoryCommand(options: ApiCommandOptions): Command {
  const category = new Command("category");
  category
    .command("list")
    .option("--json", "pretty-print JSON")
    .addOption(new Option("--format <format>", "output format: json, pretty, text").argParser(parseOutputFormat))
    .action(async (commandOptions: FormatOption) => {
      if (!validateFormatOptions(options, commandOptions)) {
        return;
      }
      await runApi(options, commandOptions, async (session) => {
        const data = await listCategories(createApiClient(session));
        printData(options, data, outputFormat(commandOptions), formatCategoryListText);
      });
    });
  return category;
}

export function createStatsCommand(options: ApiCommandOptions): Command {
  const stats = new Command("stats");

  stats
    .command("category")
    .description("show per-category aggregate statistics")
    .option("--from <date>", "inclusive activity-from date, YYYY-MM-DD", parseSearchDate)
    .option("--to <date>", "inclusive activity-to date, YYYY-MM-DD", parseSearchDate)
    .option("--from-date <date>", "inclusive activity-from date, YYYY-MM-DD", parseSearchDate)
    .option("--to-date <date>", "inclusive activity-to date, YYYY-MM-DD", parseSearchDate)
    .option("--json", "pretty-print JSON")
    .addOption(new Option("--format <format>", "output format: json, pretty, text").argParser(parseOutputFormat))
    .action(async (commandOptions: FormatOption & StatsFilterOptions) => {
      if (!validateFormatOptions(options, commandOptions)) {
        return;
      }
      if (!validateDateOptions(options, commandOptions, commandOptions)) {
        return;
      }
      await runApi(options, commandOptions, async (session) => {
        const data = await requestJson(session.baseUrl, "/api/v1/category-stats", {
          token: session.token,
          query: dateQuery(commandOptions)
        });
        printData(options, data, outputFormat(commandOptions), formatCategoryStatsText);
      });
    });

  stats
    .command("topic")
    .description("show topic aggregate statistics")
    .option("--tag <tag>", "exact tag name", parseNonBlankText)
    .option("--from <date>", "inclusive activity-from date, YYYY-MM-DD", parseSearchDate)
    .option("--to <date>", "inclusive activity-to date, YYYY-MM-DD", parseSearchDate)
    .option("--from-date <date>", "inclusive activity-from date, YYYY-MM-DD", parseSearchDate)
    .option("--to-date <date>", "inclusive activity-to date, YYYY-MM-DD", parseSearchDate)
    .option("--top <n>", "top tag count, 1-50", parseTopSize)
    .option("--limit <n>", "top tag count alias, 1-50", parseTopSize)
    .option("--page-size <n>", "top tag count compatibility alias, 1-50", parseTopSize)
    .option("--json", "pretty-print JSON")
    .addOption(new Option("--format <format>", "output format: json, pretty, text").argParser(parseOutputFormat))
    .action(async (commandOptions: FormatOption & StatsFilterOptions & { tag?: string }) => {
      if (!validateFormatOptions(options, commandOptions)) {
        return;
      }
      if (!validateDateOptions(options, commandOptions, commandOptions)) {
        return;
      }
      await runApi(options, commandOptions, async (session) => {
        const data = await requestJson(session.baseUrl, "/api/v1/topic-stats", {
          token: session.token,
          query: {
            tag: commandOptions.tag,
            ...dateQuery(commandOptions),
            ...statsTopQuery(commandOptions)
          }
        });
        printData(options, data, outputFormat(commandOptions), formatTopicStatsText);
      });
    });

  stats
    .command("tag")
    .description("show exact tag usage statistics")
    .option("--from <date>", "inclusive activity-from date, YYYY-MM-DD", parseSearchDate)
    .option("--to <date>", "inclusive activity-to date, YYYY-MM-DD", parseSearchDate)
    .option("--from-date <date>", "inclusive activity-from date, YYYY-MM-DD", parseSearchDate)
    .option("--to-date <date>", "inclusive activity-to date, YYYY-MM-DD", parseSearchDate)
    .option("--top <n>", "top tag count, 1-50", parseTopSize)
    .option("--limit <n>", "top tag count alias, 1-50", parseTopSize)
    .option("--page-size <n>", "top tag count compatibility alias, 1-50", parseTopSize)
    .option("--json", "pretty-print JSON")
    .addOption(new Option("--format <format>", "output format: json, pretty, text").argParser(parseOutputFormat))
    .action(async (commandOptions: FormatOption & StatsFilterOptions) => {
      if (!validateFormatOptions(options, commandOptions)) {
        return;
      }
      if (!validateDateOptions(options, commandOptions, commandOptions)) {
        return;
      }
      await runApi(options, commandOptions, async (session) => {
        const data = await requestJson(session.baseUrl, "/api/v1/tag-stats", {
          token: session.token,
          query: {
            ...dateQuery(commandOptions),
            ...statsTopQuery(commandOptions)
          }
        });
        printData(options, data, outputFormat(commandOptions), formatTagStatsText);
      });
    });

  return stats;
}

export function createAdminCommand(options: ApiCommandOptions): Command {
  const admin = new Command("admin");
  admin
    .command("list")
    .description("list public community admins")
    .option("--json", "pretty-print JSON")
    .addOption(new Option("--format <format>", "output format: json, pretty, text").argParser(parseOutputFormat))
    .action(async (commandOptions: FormatOption) => {
      if (!validateFormatOptions(options, commandOptions)) {
        return;
      }
      await runApi(options, commandOptions, async (session) => {
        const data = await listAdmins(createApiClient(session));
        printData(options, data, outputFormat(commandOptions), formatAdminListText);
      });
    });

  admin
    .command("operations")
    .description("show administrator-only apexcn-cli operations aggregates")
    .option("--from <date>", "inclusive start date, YYYY-MM-DD", parseSearchDate)
    .option("--to <date>", "inclusive end date, YYYY-MM-DD", parseSearchDate)
    .option("--user-id <id>", "exact community user id", parsePositiveInteger)
    .option("--limit <n>", "maximum operation, error, and keyword rows, 1-100", parseAdminOperationsLimit)
    .option("--json", "pretty-print JSON")
    .addOption(new Option("--format <format>", "output format: json, pretty, text").argParser(parseOutputFormat))
    .action(async (commandOptions: AdminOperationsOptions) => {
      if (!validateFormatOptions(options, commandOptions)) {
        return;
      }
      if (!validateAdminOperationsDateRange(options, commandOptions)) {
        return;
      }
      await runApi(options, commandOptions, async (session) => {
        const data = await adminOperations(createApiClient(session), {
          from: commandOptions.from,
          to: commandOptions.to,
          userId: commandOptions.userId,
          limit: commandOptions.limit
        });
        printData(options, data, outputFormat(commandOptions), formatAdminOperationsText);
      });
    });

  admin
    .command("operations-v2")
    .description("show administrator-only operations v2 aggregates")
    .option("--from <date>", "inclusive Shanghai start date, YYYY-MM-DD", parseSearchDate)
    .option("--to <date>", "inclusive Shanghai end date, YYYY-MM-DD", parseSearchDate)
    .option("--user-id <id>", "exact community user id", parseAdminOperationsV2UserId)
    .option("--limit <n>", "maximum operation and error rows: 10, 20, 50, or 100", parseAdminOperationsV2Limit)
    .option("--json", "pretty-print JSON")
    .addOption(new Option("--format <format>", "output format: json, pretty, text").argParser(parseOutputFormat))
    .action(async (commandOptions: AdminOperationsV2Options) => {
      if (!validateFormatOptions(options, commandOptions) || !validateAdminOperationsV2DateRange(options, commandOptions)) return;
      await runApi(options, commandOptions, async (session) => {
        const capabilities = await runWithCliRequestContext("me_capabilities", () =>
          requestJson(session.baseUrl, "/api/v1/capabilities", { token: session.token }));
        const compatibility = assessCapabilityCompatibility(capabilities, ["admin-operations-v2"]);
        const entries = isRecord(capabilities) && Array.isArray(capabilities.capabilities)
          ? capabilities.capabilities.filter(isRecord) : [];
        const matching = entries.filter((entry) => entry.id === "admin-operations-v2");
        const capability = matching[0];
        if (!compatibility.ok || matching.length !== 1 || capability?.available !== true || !Array.isArray(capability.endpoints)
          || !capability.endpoints.includes("/admin/operations/v2")) {
          const requestId = isRecord(capabilities) && typeof capabilities.requestId === "string"
            && /^req_[A-Za-z0-9_-]{1,100}$/.test(capabilities.requestId) ? capabilities.requestId : undefined;
          if (compatibility.status === "missing-capability" && matching.length === 1
            && capability?.available === false && capability.unavailableReason === "FORBIDDEN") {
            throw new CliSafetyError("Administrator permission is required for operations v2.", "FORBIDDEN", requestId);
          }
          throw new CliSafetyError("Administrator operations v2 is unavailable or incompatible with this server.", "CAPABILITY_UNAVAILABLE", requestId);
        }
        const data = await runWithCliRequestContext("admin_operations", () => adminOperationsV2(createApiClient(session), {
          from: commandOptions.from, to: commandOptions.to, userId: commandOptions.userId, limit: commandOptions.limit
        }));
        if (!isAdminOperationsV2Response(data) || !matchesAdminOperationsV2Filters(data, commandOptions)) {
          throw new CliValidationError("Invalid administrator operations v2 response or mismatched filters.");
        }
        const format = outputFormat(commandOptions);
        if (format === "text") printData(options, data, format, formatAdminOperationsV2Text);
        else options.stdout(`${stringifyPreciseJson(data, format === "pretty")}\n`);
      });
    });
  return admin;
}

export function createSearchCommand(options: ApiCommandOptions): Command {
  const search = new Command("search")
    .argument("<keyword>")
    .option("--json", "pretty-print JSON")
    .addOption(new Option("--format <format>", "output format: json, pretty, text").argParser(parseOutputFormat));
  addTopicFilterOptions(search);
  return search.action(async (keyword: string, commandOptions: FormatOption & TopicFilterOptions) => {
      if (!validateFormatOptions(options, commandOptions)) {
        return;
      }
      if (!validateDateOptions(options, commandOptions, commandOptions)) {
        return;
      }
      const normalizedKeyword = normalizeSearchKeyword(keyword);
      await runApi(options, commandOptions, async (session) => {
        const data = await searchTopics(createApiClient(session), normalizedKeyword, topicFilterQuery(commandOptions));
        printData(options, searchOutput(data, keyword, normalizedKeyword), outputFormat(commandOptions), formatSearchText);
      });
    });
}

export function createResearchCommand(options: ApiCommandOptions): Command {
  return new Command("research")
    .argument("<keyword>")
    .option("--limit <n>", "topics to fetch, 1-10", parseResearchLimit)
    .addOption(new Option("--top-k <n>", "alias for --limit, topics to fetch, 1-10").argParser(parseResearchLimit).conflicts("limit"))
    .option("--category-id <id>", "category id", parsePositiveInteger)
    .option("--from-date <date>", "inclusive updated-from date, YYYY-MM-DD", parseSearchDate)
    .option("--to-date <date>", "inclusive updated-to date, YYYY-MM-DD", parseSearchDate)
    .option("--json", "pretty-print JSON")
    .addOption(new Option("--format <format>", "output format: json, pretty, text").argParser(parseOutputFormat))
    .action(async (keyword: string, commandOptions: FormatOption & { limit?: number; topK?: number; categoryId?: number; fromDate?: string; toDate?: string }) => {
      if (!validateFormatOptions(options, commandOptions)) {
        return;
      }
      if (keyword.trim().length === 0) {
        printError(options, {
          type: "validation",
          code: "INVALID_ARGUMENT",
          message: "Research keyword must not be blank.",
          exitCode: 1
        }, undefined, commandOptions.json);
        process.exitCode = 1;
        return;
      }
      if (!validateSearchDateRange(options, commandOptions.fromDate, commandOptions.toDate, commandOptions)) {
        return;
      }
      const normalizedKeyword = normalizeSearchKeyword(keyword);
      await runApi(options, commandOptions, async (session) => {
        const limit = commandOptions.limit ?? commandOptions.topK ?? 3;
        const searchAttempts = [];
        let search: unknown;
        let coreResult: Record<string, unknown> | undefined;
        let selectedKeyword = normalizedKeyword;
        for (const candidate of researchQueryCandidates(normalizedKeyword)) {
          const candidateResult = await researchTopicsCore(createApiClient(session), {
            query: candidate,
            limit,
            categoryId: commandOptions.categoryId,
            fromDate: commandOptions.fromDate,
            toDate: commandOptions.toDate
          });
          coreResult = isRecord(candidateResult) ? candidateResult : undefined;
          search = coreResult?.search;
          selectedKeyword = candidate;
          searchAttempts.push({
            keyword: candidate,
            resultCount: Array.isArray(coreResult?.items) ? coreResult.items.length : 0,
            requestId: isRecord(search) ? search.requestId : undefined
          });
          if (Array.isArray(coreResult?.items) && coreResult.items.length > 0) {
            break;
          }
        }
        const items = Array.isArray(coreResult?.items) ? coreResult.items.filter(isRecord).slice(0, limit) : [];
        const coreTopics = Array.isArray(coreResult?.topics) ? coreResult.topics.filter(isRecord) : [];
        const topics = coreTopics
          .filter((entry) => isRecord(entry.value))
          .map((entry) => researchTopicFromData(entry.value, typeof entry.sourceItemIndex === "number" ? entry.sourceItemIndex : 0));
        const topicRequestIds = [];
        const errors = (Array.isArray(coreResult?.failures) ? coreResult.failures.filter(isRecord) : []).map((failure) =>
          researchTopicError(
            failure.error,
            typeof failure.id === "number" ? failure.id : 0,
            typeof failure.sourceItemIndex === "number" ? failure.sourceItemIndex : 0,
            session
          )
        );
        for (const entry of coreTopics) {
          if (isRecord(entry.value) && entry.value.requestId) {
            topicRequestIds.push(entry.value.requestId);
          }
        }
        const links = researchLinks(items, topics);
        const data = withReadProvenance({
          kind: "research-bundle",
          schemaVersion: 1,
          requestedContentLanguage: currentContentLanguage() ?? "zh-cn",
          contentLanguage: isRecord(search) ? search.contentLanguage : undefined,
          query: compactBody({
            keyword,
            normalizedKeyword: normalizedKeyword === keyword ? undefined : normalizedKeyword,
            selectedKeyword: selectedKeyword === normalizedKeyword ? undefined : selectedKeyword,
            attemptedKeywords: searchAttempts.length > 1 ? searchAttempts.map((attempt) => attempt.keyword) : undefined,
            limit,
            categoryId: commandOptions.categoryId,
            fromDate: commandOptions.fromDate,
            toDate: commandOptions.toDate
          }),
          searchAttempts,
          items,
          topics,
          links,
          sources: links,
          requestIds: {
            search: isRecord(search) ? search.requestId : undefined,
            topics: topicRequestIds
          },
          errors,
          answerable: items.length > 0,
          fallback: items.length === 0 ? retrievalFallback(keyword) : undefined
        }, "research-bundle", links);
        if (errors.length > 0) {
          process.exitCode = 1;
        }
        printData(options, data, outputFormat(commandOptions), formatResearchText);
      });
    });
}

export function createRagCommand(options: ApiCommandOptions): Command {
  const rag = new Command("rag").description("retrieve citable community evidence for a local AI");
  rag
    .command("retrieve")
    .description("retrieve evidence without calling the app RAG answer endpoint")
    .argument("<question>")
    .option("--query <text>", "retrieval query; repeatable", collectRagQuery, [])
    .option("--top-k <n>", "maximum unique topics to fetch, 1-10", parseResearchLimit)
    .option("--context <text>", "explicit context for a follow-up question", parseNonBlankText)
    .option("--category-id <id>", "category id", parsePositiveInteger)
    .option("--from-date <date>", "inclusive updated-from date, YYYY-MM-DD", parseSearchDate)
    .option("--to-date <date>", "inclusive updated-to date, YYYY-MM-DD", parseSearchDate)
    .option("--tag <tag>", "exact tag filter", parseNonBlankText)
    .option("--json", "pretty-print JSON")
    .addOption(new Option("--format <format>", "output format: json, pretty, text").argParser(parseOutputFormat))
    .action(async (question: string, commandOptions: RagRetrieveOptions) => {
      if (!validateFormatOptions(options, commandOptions)) {
        return;
      }
      if (!question.trim()) {
        printError(options, {
          type: "validation",
          code: "INVALID_ARGUMENT",
          message: "RAG question must not be blank.",
          exitCode: 1
        }, undefined, commandOptions.json);
        process.exitCode = 1;
        return;
      }
      if (!validateSearchDateRange(options, commandOptions.fromDate, commandOptions.toDate, commandOptions)) {
        return;
      }
      await runApi(options, commandOptions, async (session) => {
        const topK = commandOptions.topK ?? 5;
        const explicitQueries = (commandOptions.query ?? []).map((query) => query.trim()).filter(Boolean);
        const retrievalInput = commandOptions.context
          ? `${commandOptions.context.trim()} ${question.trim()}`
          : question.trim();
        const queries = explicitQueries.length > 0
          ? Array.from(new Set(explicitQueries))
          : researchQueryCandidates(retrievalInput);
        const result = await retrieveRagEvidence(session, {
          question,
          queries,
          topK,
          context: commandOptions.context,
          categoryId: commandOptions.categoryId,
          fromDate: commandOptions.fromDate,
          toDate: commandOptions.toDate,
          tag: commandOptions.tag
        });
        printData(options, result, outputFormat(commandOptions), formatRagEvidenceText);
      });
    });
  return rag;
}

export function createTopicCommand(options: ApiCommandOptions): Command {
  const topic = new Command("topic").alias("thread");

  const list = topic.command("list")
    .description("list topics with server-side filters")
    .option("--json", "pretty-print JSON")
    .addOption(new Option("--format <format>", "output format: json, pretty, text").argParser(parseOutputFormat));
  addTopicFilterOptions(list);
  list.action(async (commandOptions: FormatOption & TopicFilterOptions) => {
    if (!validateFormatOptions(options, commandOptions)) {
      return;
    }
    if (!validateDateOptions(options, commandOptions, commandOptions)) {
      return;
    }
    await runApi(options, commandOptions, async (session) => {
      const data = await listTopics(createApiClient(session), topicFilterQuery(commandOptions));
      printData(options, withReadProvenance(data, "topic-list", itemsFromData(data)), outputFormat(commandOptions), formatTopicListText);
    });
  });

  topic
    .command("recent")
    .option("--page-size <n>", "page size, 1-50", parseSearchPageSize)
    .option("--category-id <id>", "category id", parsePositiveInteger)
    .option("--since-hours <n>", "updated within the last N hours", parsePositiveInteger)
    .option("--cursor <cursor>", "cursor from page.nextCursor", parseCursor)
    .option("--from-date <date>", "inclusive updated-from date, YYYY-MM-DD", parseSearchDate)
    .option("--to-date <date>", "inclusive updated-to date, YYYY-MM-DD", parseSearchDate)
    .option("--json", "pretty-print JSON")
    .addOption(new Option("--format <format>", "output format: json, pretty, text").argParser(parseOutputFormat))
    .action(async (commandOptions: FormatOption & { pageSize?: number; categoryId?: number; sinceHours?: number; cursor?: string; fromDate?: string; toDate?: string }) => {
      if (!validateFormatOptions(options, commandOptions)) {
        return;
      }
      if (!validateSearchDateRange(options, commandOptions.fromDate, commandOptions.toDate, commandOptions)) {
        return;
      }
      await runApi(options, commandOptions, async (session) => {
        const recent = await recentTopics(session, commandOptions);
        printData(options, withReadProvenance(recent, "topic-recent", itemsFromData(recent)), outputFormat(commandOptions), formatRecentTopicsText);
      });
    });

  topic
    .command("view")
    .argument("<id>", "topic id", parseTopicViewId)
    .option("--json", "pretty-print JSON")
    .addOption(new Option("--format <format>", "output format: json, pretty, text").argParser(parseOutputFormat))
    .action(async (id: number | string, commandOptions: FormatOption) => {
      if (!validateFormatOptions(options, commandOptions)) {
        return;
      }
      await runApi(options, commandOptions, async (session) => {
        const me = await requestJson(session.baseUrl, "/api/v1/me", { token: session.token, parseResponse: parsePreciseJson });
        const data = bindTopicOwnership(await viewTopic(createApiClient(session), id, parsePreciseJson), me);
        const topic = topicFromData(data);
        const result = withReadProvenance(data, "topic-detail", topic ? [topic] : [], true);
        const format = outputFormat(commandOptions);
        if (format === "text") printData(options, result, format, formatTopicText);
        else options.stdout(`${stringifyPreciseJson(result, format === "pretty")}\n`);
      });
    });

  topic
    .command("create")
    .option("--category-id <id>", "category id", parsePositiveInteger)
    .requiredOption("--title <title>")
    .addOption(new Option("--content <text>", "inline content").conflicts("contentFile"))
    .addOption(new Option("--content-file <path>", "read content from file").conflicts("content"))
    .option("--tags <csv>")
    .option("--json", "pretty-print JSON")
    .option("--dry-run", "print the API request without sending it")
    .option("--preview", "preview the API request without sending it")
    .action(async (commandOptions: JsonOption & DryRunOption & TopicWriteOptions & { categoryId?: number }) => {
      await runApi(options, commandOptions, async (session) => {
        if (isRequestPreview(commandOptions) && commandOptions.categoryId === undefined) {
          printError(options, { type: "validation", message: `Missing --category-id in ${requestPreviewMode(commandOptions)} mode`, exitCode: 1 }, undefined, commandOptions.json);
          process.exitCode = 1;
          return;
        }
        const categoryId = commandOptions.categoryId ?? await promptCategoryId(options, session, commandOptions.json);
        if (categoryId === undefined) {
          return;
        }
        const request = {
          method: "POST",
          path: "/api/v1/topics",
          body: compactBody({
            categoryId,
            title: commandOptions.title,
            content: await contentFromOptions(commandOptions, options),
            tags: commandOptions.tags
          })
        };
        if (commandOptions.dryRun) {
          printDryRun(options, session, request, requestPreviewMode(commandOptions), commandOptions.json);
          return;
        }
        await printWritePreview(options, commandOptions, session, {
          action: "topic.create",
          summary: `Create topic \"${commandOptions.title}\"`,
          request
        });
      });
    });

  topic
    .command("update")
    .alias("edit")
    .argument("<id>", "topic id", parsePositiveInteger)
    .option("--category-id <id>", "category id", parsePositiveInteger)
    .option("--title <title>")
    .addOption(new Option("--content <text>", "inline content").conflicts("contentFile"))
    .addOption(new Option("--content-file <path>", "read content from file").conflicts("content"))
    .option("--tags <csv>")
    .option("--if-version <version>", "current topic version", parsePositiveInteger)
    .option("--json", "pretty-print JSON")
    .option("--dry-run", "print the API request without sending it")
    .option("--preview", "preview the API request without sending it")
    .action(async (id: number, commandOptions: JsonOption & DryRunOption & TopicWriteOptions & { categoryId?: number; ifVersion?: number }) => {
      if (!commandOptions.dryRun && !requireWriteVersion(options, commandOptions)) return;
      await runApi(options, commandOptions, async (session) => {
        if (!commandOptions.dryRun) {
          await requireOwnedTopic(session, id);
        }
        const request = {
          method: "POST",
          path: `/api/v1/topics/${id}`,
          body: compactBody({
            categoryId: commandOptions.categoryId,
            title: commandOptions.title,
            content: await optionalContentFromOptions(commandOptions, options, { implicitStdin: false }),
            tags: commandOptions.tags,
            ifVersion: commandOptions.ifVersion
          })
        };
        if (commandOptions.dryRun) {
          printDryRun(options, session, request, requestPreviewMode(commandOptions), commandOptions.json);
          return;
        }
        await printWritePreview(options, commandOptions, session, {
          action: "topic.update",
          summary: `Update topic ${id}`,
          request
        });
      });
    });

  topic
    .command("delete")
    .argument("<id>", "topic id", parsePositiveInteger)
    .option("--yes", "legacy compatibility; use apexcn confirm after preview")
    .option("--force", "legacy compatibility; use apexcn confirm after preview")
    .option("--confirm-title <title>", "exact topic title confirmation")
    .option("--if-version <version>", "current topic version", parsePositiveInteger)
    .option("--json", "pretty-print JSON")
    .option("--dry-run", "print the API request without sending it")
    .option("--preview", "preview the API request without sending it")
    .action(async (id: number, commandOptions: JsonOption & DryRunOption & { yes?: boolean; force?: boolean; confirmTitle?: string; ifVersion?: number }) => {
      if (!commandOptions.confirmTitle) {
        printError(options, { type: "safety", message: "Missing --confirm-title for topic deletion", exitCode: 1 }, undefined, commandOptions.json);
        process.exitCode = 1;
        return;
      }
      if (!commandOptions.dryRun && !requireWriteVersion(options, commandOptions)) return;
      await runApi(options, commandOptions, async (session) => {
        if (!commandOptions.dryRun) {
          await requireOwnedTopic(session, id);
        }
        const request = {
          method: "DELETE",
          path: `/api/v1/topics/${id}`,
          body: { confirmTitle: commandOptions.confirmTitle, ifVersion: commandOptions.ifVersion }
        };
        if (commandOptions.dryRun) {
          printDryRun(options, session, request, requestPreviewMode(commandOptions), commandOptions.json);
          return;
        }
        await printWritePreview(options, commandOptions, session, {
          action: "topic.delete",
          summary: `Delete topic ${id} (\"${commandOptions.confirmTitle}\")`,
          request
        });
      });
    });

  return topic;
}

export function createReplyCommand(options: ApiCommandOptions): Command {
  const reply = new Command("reply").alias("post");

  reply
    .command("create")
    .argument("<topic-id>", "topic id", parsePositiveInteger)
    .option("--parent-post-id <id>", "parent reply id", parsePositiveInteger)
    .addOption(new Option("--content <text>", "inline content").conflicts("contentFile"))
    .addOption(new Option("--content-file <path>", "read content from file").conflicts("content"))
    .option("--json", "pretty-print JSON")
    .option("--dry-run", "print the API request without sending it")
    .option("--preview", "preview the API request without sending it")
    .action(async (topicId: number, commandOptions: JsonOption & DryRunOption & ReplyWriteOptions) => {
      await runApi(options, commandOptions, async (session) => {
        const request = {
          method: "POST",
          path: `/api/v1/topics/${topicId}/replies`,
          body: compactBody({
            content: await contentFromOptions(commandOptions, options),
            parentPostId: commandOptions.parentPostId
          })
        };
        if (commandOptions.dryRun) {
          printDryRun(options, session, request, requestPreviewMode(commandOptions), commandOptions.json);
          return;
        }
        await printWritePreview(options, commandOptions, session, {
          action: "reply.create",
          summary: commandOptions.parentPostId
            ? `Reply to reply ${commandOptions.parentPostId} in topic ${topicId}`
            : `Reply to topic ${topicId}`,
          request
        });
      });
    });

  reply
    .command("update")
    .alias("edit")
    .argument("<id>", "reply id", parsePositiveInteger)
    .addOption(new Option("--content <text>", "inline content").conflicts("contentFile"))
    .addOption(new Option("--content-file <path>", "read content from file").conflicts("content"))
    .option("--if-version <version>", "current reply version", parsePositiveInteger)
    .option("--json", "pretty-print JSON")
    .option("--dry-run", "print the API request without sending it")
    .option("--preview", "preview the API request without sending it")
    .action(async (id: number, commandOptions: JsonOption & DryRunOption & ReplyWriteOptions & { ifVersion?: number }) => {
      if (!commandOptions.dryRun && !requireWriteVersion(options, commandOptions)) return;
      await runApi(options, commandOptions, async (session) => {
        const request = {
          method: "POST",
          path: `/api/v1/replies/${id}`,
          body: { content: await contentFromOptions(commandOptions, options), ifVersion: commandOptions.ifVersion }
        };
        if (commandOptions.dryRun) {
          printDryRun(options, session, request, requestPreviewMode(commandOptions), commandOptions.json);
          return;
        }
        await printWritePreview(options, commandOptions, session, {
          action: "reply.update",
          summary: `Update reply ${id}`,
          request
        });
      });
    });

  reply
    .command("delete")
    .argument("<id>", "reply id", parsePositiveInteger)
    .option("--yes", "legacy compatibility; use apexcn confirm after preview")
    .option("--force", "legacy compatibility; use apexcn confirm after preview")
    .option("--if-version <version>", "current reply version", parsePositiveInteger)
    .option("--json", "pretty-print JSON")
    .option("--dry-run", "print the API request without sending it")
    .option("--preview", "preview the API request without sending it")
    .action(async (id: number, commandOptions: JsonOption & DryRunOption & { yes?: boolean; force?: boolean; ifVersion?: number }) => {
      if (!commandOptions.dryRun && !requireWriteVersion(options, commandOptions)) return;
      await runApi(options, commandOptions, async (session) => {
        const request = {
          method: "DELETE",
          path: `/api/v1/replies/${id}`,
          body: { confirmId: id, ifVersion: commandOptions.ifVersion }
        };
        if (commandOptions.dryRun) {
          printDryRun(options, session, request, requestPreviewMode(commandOptions), commandOptions.json);
          return;
        }
        await printWritePreview(options, commandOptions, session, {
          action: "reply.delete",
          summary: `Delete reply ${id}`,
          request
        });
      });
    });

  for (const action of ["mark-answer", "unmark-answer"] as const) {
    reply
      .command(action)
      .argument("<topic-id>", "topic id", parsePositiveInteger)
      .argument("<reply-id>", "reply id", parsePositiveInteger)
      .option("--if-version <version>", "current reply version", parsePositiveInteger)
      .option("--json", "pretty-print JSON")
      .option("--dry-run", "print the API request without sending it")
      .option("--preview", "preview the API request without sending it")
      .action(async (
        topicId: number,
        replyId: number,
        commandOptions: JsonOption & DryRunOption & { ifVersion?: number }
      ) => {
        if (!commandOptions.dryRun && !requireWriteVersion(options, commandOptions)) return;
        await runApi(options, commandOptions, async (session) => {
          const request = {
            method: action === "mark-answer" ? "POST" : "DELETE",
            path: `/api/v1/topics/${topicId}/replies/${replyId}/correct-answer`,
            body: compactBody({ ifVersion: commandOptions.ifVersion })
          };
          if (commandOptions.dryRun) {
            printDryRun(options, session, request, requestPreviewMode(commandOptions), commandOptions.json);
            return;
          }
          await printWritePreview(options, commandOptions, session, {
            action: `reply.${action}`,
            summary: `${action === "mark-answer" ? "Mark" : "Unmark"} reply ${replyId} as the correct answer in topic ${topicId}`,
            request
          });
        });
      });
  }

  return reply;
}

export function createRelationCommand(name: "favorite" | "subscription", options: ApiCommandOptions): Command {
  const command = new Command(name);
  for (const action of ["add", "remove"] as const) {
    const actionCommand = command
      .command(action)
      .argument("<target-id>", name === "favorite" ? "topic or reply id" : "topic id", parsePositiveInteger)
      .option("--json", "pretty-print JSON")
      .option("--dry-run", "print the API request without sending it")
      .option("--preview", "preview the API request without sending it");
    if (name === "favorite") {
      actionCommand.addOption(
        new Option("--target <type>", "favorite target: topic or reply")
          .argParser(parseRelationTarget)
      );
    }
    actionCommand.action(async (
      targetId: number,
      commandOptions: JsonOption & DryRunOption & { target?: RelationTarget }
    ) => {
      await runApi(options, commandOptions, async (session) => {
        const target = commandOptions.target ?? "topic";
        if (name === "favorite" && target === "reply") {
          const request = {
            path: `/api/v1/replies/${targetId}/favorite`,
            method: action === "add" ? "POST" : "DELETE",
            body: {}
          };
          if (commandOptions.dryRun) {
            printDryRun(options, session, request, requestPreviewMode(commandOptions), commandOptions.json);
            return;
          }
          await printWritePreview(options, commandOptions, session, {
            action: `favorite.reply.${action}`,
            summary: `${action === "add" ? "Favorite" : "Unfavorite"} reply ${targetId}`,
            request
          });
          return;
        }
        const request = {
          path: `/api/v1/topics/${targetId}/${name}`,
          method: action === "add" ? "POST" : "DELETE"
        };
        if (commandOptions.dryRun) {
          printDryRun(options, session, request, requestPreviewMode(commandOptions), commandOptions.json);
          return;
        }
        if (commandOptions.preview) {
          await printWritePreview(options, commandOptions, session, {
            action: `${name}.${action}`,
            summary: `${action === "add" ? "Add" : "Remove"} ${name} for topic ${targetId}`,
            request: { ...request, body: {} }
          });
          return;
        }
        const data = await requestJson(session.baseUrl, request.path, {
          token: session.token,
          method: request.method
        });
        printData(options, data, commandOptions.json);
      });
    });
  }
  return command;
}

export function createAskCommand(options: ApiCommandOptions): Command {
  return new Command("ask")
    .argument("<question>")
    .option("--top-k <n>", "number of chunks", parsePositiveInteger)
    .option("--context <text>", "explicit context for a short follow-up question", parseNonBlankText)
    .option("--category-id <id>", "category id", parsePositiveInteger)
    .option("--from <date>", "inclusive activity-from date, YYYY-MM-DD", parseSearchDate)
    .option("--to <date>", "inclusive activity-to date, YYYY-MM-DD", parseSearchDate)
    .option("--from-date <date>", "inclusive activity-from date, YYYY-MM-DD", parseSearchDate)
    .option("--to-date <date>", "inclusive activity-to date, YYYY-MM-DD", parseSearchDate)
    .option("--tag <tag>", "exact tag filter", parseNonBlankText)
    .option("--json", "pretty-print JSON")
    .addOption(new Option("--format <format>", "output format: json, pretty, text").argParser(parseOutputFormat))
    .action(async (question: string, commandOptions: FormatOption & AskFilterOptions & { context?: string }) => {
      if (!validateFormatOptions(options, commandOptions)) {
        return;
      }
      if (!validateDateOptions(options, commandOptions, commandOptions)) {
        return;
      }
      if (!commandOptions.context && isContextDependentAskQuestion(question)) {
        printData(options, withReadProvenance(askNeedsContextFallback(question), "ask-response"), outputFormat(commandOptions), formatAskText);
        return;
      }
      await runApi(options, commandOptions, async (session) => {
        const apiQuestion = askQuestionWithContext(question, commandOptions.context);
        let data: unknown;
        try {
          data = await askCommunity(createApiClient(session), {
            question: apiQuestion,
            lang: currentContentLanguage(),
            topK: commandOptions.topK,
            categoryId: commandOptions.categoryId,
            ...dateQuery(commandOptions),
            tag: commandOptions.tag
          });
        } catch (error) {
          if (error instanceof HttpError && error.status === 429) {
            data = askRateLimitFallback(error, apiQuestion, session.token);
          } else {
            throw error;
          }
        }
        printData(options, enrichAskReferences(data, apiQuestion, session.baseUrl), outputFormat(commandOptions), formatAskText);
      });
    });
}

type TopicWriteOptions = {
  title?: string;
  content?: string;
  contentFile?: string;
  tags?: string;
};

type ReplyWriteOptions = {
  content?: string;
  contentFile?: string;
  parentPostId?: number;
};

type RelationTarget = "topic" | "reply";

class CliValidationError extends Error {
}

class CliSafetyError extends Error {
  constructor(message: string, readonly code?: string, readonly requestId?: string) {
    super(message);
  }
}

async function runApi(options: ApiCommandOptions, commandOptions: ErrorFormatOption, callback: (session: Session) => Promise<void>): Promise<void> {
  let session: Session | undefined;
  const jsonErrors = usesJsonOutput(commandOptions);
  try {
    session = await loadSession(options, commandOptions);
    if (!session) {
      return;
    }
    await callback(session);
  } catch (error) {
    if (error instanceof HttpError) {
      printError(options, {
        type: "http",
        code: stableErrorCode(error),
        message: redactSecret(error.message, session?.token),
        status: error.status,
        requestId: error.requestId,
        retryAfterSeconds: error.retryAfterSeconds,
        windowSeconds: error.windowSeconds,
        remediation: remediationForHttpError(error, session?.token),
        exitCode: 1
      }, formatHttpErrorText(error, session?.token), jsonErrors);
      process.exitCode = 1;
      return;
    }
    if (error instanceof CliValidationError || error instanceof UnsafeApiIdError) {
      printError(options, { type: "validation", message: error.message, exitCode: 1 }, undefined, jsonErrors);
      process.exitCode = 1;
      return;
    }
    if (error instanceof CliSafetyError) {
      printError(options, { type: "safety", code: error.code, message: error.message, requestId: error.requestId, exitCode: 1 }, undefined, jsonErrors);
      process.exitCode = 1;
      return;
    }
    if (error instanceof ConfigFileError) {
      printError(options, { type: "config", message: error.message, exitCode: 1 }, undefined, jsonErrors);
      process.exitCode = 1;
      return;
    }
    if (error instanceof NetworkError) {
      printError(options, {
        type: "network",
        code: stableErrorCode(error),
        message: error.message,
        remediation: remediationForTransportError(error),
        exitCode: 1
      }, formatTransportErrorText(error), jsonErrors);
      process.exitCode = 1;
      return;
    }
    if (error instanceof TimeoutError) {
      printError(options, {
        type: "timeout",
        code: stableErrorCode(error),
        message: error.message,
        remediation: remediationForTransportError(error),
        exitCode: 1
      }, formatTransportErrorText(error), jsonErrors);
      process.exitCode = 1;
      return;
    }
    throw error;
  }
}

async function loadSession(options: ApiCommandOptions, commandOptions: ErrorFormatOption): Promise<Session | undefined> {
  const runtime = await loadRuntimeSession(options.configPath);
  if (!runtime.ok) {
    printError(options, {
      type: "no-profile",
      message: runtime.reason === "no-profile" ? "No active profile" : `No credential is available for profile ${runtime.profile}`,
      exitCode: 1
    }, undefined, usesJsonOutput(commandOptions));
    process.exitCode = 1;
    return undefined;
  }
  return runtime.session;
}

function printDryRun(options: CommandIo, session: Session, request: ApiRequestPlan, mode: "dry-run" | "preview", json?: boolean): void {
  printData(options, compactBody({
    dryRun: true,
    preview: mode === "preview",
    mode,
    profile: session.profile,
    baseUrl: sanitizeUrlForDisplay(session.baseUrl),
    method: request.method,
    path: request.path,
    query: request.query,
    body: request.body
  }), json);
}

async function printWritePreview(
  options: ApiCommandOptions,
  commandOptions: JsonOption & DryRunOption,
  session: WriteOperationSession,
  input: { action: string; summary: string; request: ApiRequestPlan }
): Promise<void> {
  if ((input.request.method !== "POST" && input.request.method !== "DELETE") || !input.request.body || !isRecord(input.request.body)) {
    throw new CliValidationError("write preview requires a complete request body");
  }
  const preview = await createWriteOperation({
    configPath: options.configPath,
    session,
    action: input.action,
    summary: input.summary,
    request: input.request as WriteOperationRequest
  });
  if (commandOptions.json || commandOptions.preview) {
    printData(options, preview, commandOptions.json);
    return;
  }
  options.stdout(`Preview: ${preview.summary}\n`);
  options.stdout(`Operation: ${preview.operationId}\n`);
  options.stdout(`Confirm: ${preview.confirmation.command}\n`);
}

function isRequestPreview(options: DryRunOption): boolean {
  return options.dryRun === true || options.preview === true;
}

function requestPreviewMode(options: DryRunOption): "dry-run" | "preview" {
  return options.preview === true && options.dryRun !== true ? "preview" : "dry-run";
}

function requireWriteVersion(options: CommandIo, commandOptions: JsonOption & { ifVersion?: number }): commandOptions is JsonOption & { ifVersion: number } {
  if (commandOptions.ifVersion !== undefined) return true;
  printError(options, {
    type: "safety",
    message: "Missing --if-version; read the current item first and create a fresh preview.",
    exitCode: 1
  }, undefined, commandOptions.json);
  process.exitCode = 1;
  return false;
}

async function contentFromOptions(options: { content?: string; contentFile?: string }, commandOptions: ApiCommandOptions): Promise<string> {
  const content = await optionalContentFromOptions(options, commandOptions);
  if (!content) {
    throw new CliValidationError("content is required");
  }
  return content;
}

async function optionalContentFromOptions(
  options: { content?: string; contentFile?: string },
  commandOptions: ApiCommandOptions,
  readOptions: { implicitStdin?: boolean } = {}
): Promise<string | undefined> {
  if (options.contentFile) {
    return readContentFile(options.contentFile, commandOptions);
  }
  if (options.content !== undefined) {
    return options.content;
  }
  if (readOptions.implicitStdin !== false && isStdinTTY(commandOptions) !== true) {
    return readStdin(commandOptions);
  }
  return undefined;
}

async function readContentFile(path: string, options: ApiCommandOptions): Promise<string> {
  if (path === "-") {
    return readStdin(options);
  }
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (isNodeError(error) && error.code === "ENOENT") {
      throw new CliValidationError(`Content file not found: ${path}`);
    }
    if (isNodeError(error) && error.code === "EACCES") {
      throw new CliValidationError(`Content file is not readable: ${path}`);
    }
    throw error;
  }
}

function readStdin(options: ApiCommandOptions): Promise<string> {
  if (options.readStdin) {
    return options.readStdin();
  }
  return new Promise((resolve, reject) => {
    let text = "";
    processStdin.setEncoding("utf8");
    processStdin.on("data", (chunk) => {
      text += chunk;
    });
    processStdin.on("end", () => resolve(text));
    processStdin.on("error", reject);
    processStdin.resume();
  });
}

function isStdinTTY(options: ApiCommandOptions): boolean {
  return options.isStdinTTY ? options.isStdinTTY() : processStdin.isTTY === true;
}

async function promptText(question: string): Promise<string> {
  const rl = createInterface({ input: processStdin, output: processStdout });
  try {
    return (await rl.question(question)).trim();
  } finally {
    rl.close();
  }
}

function compactBody(input: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined));
}

function addTopicFilterOptions(command: Command): Command {
  return command
    .option("--category-id <id>", "category id", parsePositiveInteger)
    .option("--page-size <n>", "page size, 1-50", parseSearchPageSize)
    .option("--cursor <cursor>", "cursor from page.nextCursor", parseCursor)
    .option("--offset <n>", "backward-compatible numeric offset", parseNonNegativeInteger)
    .option("--from <date>", "inclusive activity-from date, YYYY-MM-DD", parseSearchDate)
    .option("--to <date>", "inclusive activity-to date, YYYY-MM-DD", parseSearchDate)
    .option("--from-date <date>", "inclusive activity-from date, YYYY-MM-DD", parseSearchDate)
    .option("--to-date <date>", "inclusive activity-to date, YYYY-MM-DD", parseSearchDate)
    .option("--tag <tag>", "exact tag filter", parseNonBlankText)
    .option("--tags <csv>", "comma-separated exact tags; all must match", parseNonBlankText)
    .option("--author <text>", "author nickname substring or author id text", parseNonBlankText)
    .option("--author-id <id>", "exact author id", parsePositiveInteger)
    .option("--source-domain <domain>", "normalized original URL domain", parseNonBlankText)
    .option("--original-url <text>", "original source URL substring", parseNonBlankText)
    .option("--content-type <type>", "derived content type, such as article or topic", parseNonBlankText)
    .option("--source-type <type>", "derived source type, such as external or community", parseNonBlankText)
    .option("--status <status>", "topic status: locked, open, featured, pinned, unanswered, solved, useful", parseNonBlankText)
    .option("--view <view>", "topic view: recent, featured, pinned, unanswered, hot, popular", parseNonBlankText)
    .option("--sort <sort>", "sort mode: recent, updated, created, viewCount, replies, hot", parseNonBlankText)
    .option("--featured", "only featured topics")
    .option("--pinned", "only pinned topics")
    .option("--locked", "only locked topics")
    .option("--unanswered", "only unanswered topics")
    .option("--has-useful-reply", "only topics with useful replies");
}

function topicFilterQuery(options: TopicFilterOptions): Record<string, string | number | boolean | undefined> {
  return {
    categoryId: options.categoryId,
    pageSize: options.pageSize,
    cursor: options.cursor,
    offset: options.offset,
    ...dateQuery(options),
    tag: options.tag,
    tags: options.tags,
    author: options.author,
    authorId: options.authorId,
    sourceDomain: options.sourceDomain,
    originalUrl: options.originalUrl,
    contentType: options.contentType,
    sourceType: options.sourceType,
    status: options.status,
    view: options.view,
    sort: options.sort,
    featured: options.featured,
    pinned: options.pinned,
    locked: options.locked,
    unanswered: options.unanswered,
    hasUsefulReply: options.hasUsefulReply
  };
}

function dateQuery(options: { from?: string; to?: string; fromDate?: string; toDate?: string }): { fromDate?: string; toDate?: string } {
  return {
    fromDate: options.fromDate ?? options.from,
    toDate: options.toDate ?? options.to
  };
}

function statsTopQuery(options: StatsFilterOptions): { top?: number; limit?: number; pageSize?: number } {
  if (options.top !== undefined) {
    return { top: options.top };
  }
  if (options.limit !== undefined) {
    return { limit: options.limit };
  }
  return { pageSize: options.pageSize };
}

function validateDateOptions(
  options: CommandIo,
  dates: { from?: string; to?: string; fromDate?: string; toDate?: string },
  commandOptions?: ErrorFormatOption
): boolean {
  if (dates.from && dates.fromDate && dates.from !== dates.fromDate) {
    printError(options, { type: "validation", message: "--from and --from-date must match when both are provided", exitCode: 1 }, undefined, commandOptions?.json);
    process.exitCode = 1;
    return false;
  }
  if (dates.to && dates.toDate && dates.to !== dates.toDate) {
    printError(options, { type: "validation", message: "--to and --to-date must match when both are provided", exitCode: 1 }, undefined, commandOptions?.json);
    process.exitCode = 1;
    return false;
  }
  const query = dateQuery(dates);
  return validateSearchDateRange(options, query.fromDate, query.toDate, commandOptions);
}

function validateAdminOperationsDateRange(options: CommandIo, dates: Pick<AdminOperationsOptions, "from" | "to" | "json" | "format">): boolean {
  if (Boolean(dates.from) !== Boolean(dates.to)) {
    printError(options, { type: "validation", message: "--from and --to must be provided together", exitCode: 1 }, undefined, usesJsonOutput(dates));
    process.exitCode = 1;
    return false;
  }
  if (!dates.from || !dates.to) {
    return true;
  }
  if (dates.from > dates.to) {
    printError(options, { type: "validation", message: "--from must be earlier than or equal to --to", exitCode: 1 }, undefined, usesJsonOutput(dates));
    process.exitCode = 1;
    return false;
  }
  const from = Date.parse(`${dates.from}T00:00:00Z`);
  const to = Date.parse(`${dates.to}T00:00:00Z`);
  const days = Math.floor((to - from) / 86_400_000) + 1;
  if (days > 90) {
    printError(options, { type: "validation", message: "Admin operations date range must not exceed 90 days", exitCode: 1 }, undefined, usesJsonOutput(dates));
    process.exitCode = 1;
    return false;
  }
  return true;
}

function validateAdminOperationsV2DateRange(options: CommandIo, dates: Pick<AdminOperationsOptions, "from" | "to" | "json" | "format">): boolean {
  if (!validateAdminOperationsDateRange(options, dates)) return false;
  if (!dates.to) return true;
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(new Date()).map(({ type, value }) => [type, value]));
  const today = `${parts.year}-${parts.month}-${parts.day}`;
  if (dates.to > today) {
    printError(options, { type: "validation", message: "--to must not be later than the current Shanghai date", exitCode: 1 }, undefined, usesJsonOutput(dates));
    process.exitCode = 1;
    return false;
  }
  return true;
}

function formatCategoryListText(data: unknown): string {
  const items = itemsFromData(data);
  return items.map((item) => `${fieldText(item.id)}\t${fieldText(item.name)}`).join("\n");
}

function formatCategoryStatsText(data: unknown): string {
  const items = itemsFromData(data);
  return items.map((item) => [
    fieldText(item.id),
    fieldText(item.name),
    fieldText(item.topicCount),
    fieldText(item.replyCount),
    fieldText(item.featuredCount)
  ].join("\t")).join("\n");
}

function formatTopicStatsText(data: unknown): string {
  if (!isRecord(data)) {
    return "";
  }
  const tagCounts = Array.isArray(data.tagCounts) ? data.tagCounts.filter(isRecord) : [];
  const summary = lines([
    line("topicCount", data.topicCount),
    line("featuredTopicCount", data.featuredTopicCount),
    line("tag", data.tag),
    line("includesLockedTopics", data.includesLockedTopics),
    line("includesHiddenReplies", data.includesHiddenReplies),
    line("requestId", data.requestId)
  ]);
  const tags = tagCounts.map((item) => `${fieldText(item.tag)}\t${fieldText(item.topicCount)}`).join("\n");
  return [summary, tags ? `tagCounts:\n${tags}` : undefined].filter(Boolean).join("\n");
}

function formatTagStatsText(data: unknown): string {
  const items = itemsFromData(data);
  const english = currentContentLanguage() === "en";
  return items.map((item) => {
    const tag = fieldText(item.tag);
    const label = typeof item.label === "string" ? fieldText(item.label).trim() : "";
    const translated = english && item.translationStatus === "APPROVED" && label && label !== tag;
    return [translated ? `${label} (${tag})` : tag, fieldText(item.topicCount), fieldText(item.matchMode)].join("\t");
  }).join("\n");
}

function formatAdminListText(data: unknown): string {
  const items = itemsFromData(data);
  return items.map((item) => [
    fieldText(item.id),
    fieldText(item.nickname),
    fieldText(item.roleName),
    fieldText(item.roleLevel),
    publicContactsText(item.publicContacts)
  ].join("\t")).join("\n");
}

function formatAdminOperationsText(data: unknown): string {
  if (!isRecord(data)) {
    return "";
  }
  const window = isRecord(data.window) ? data.window : {};
  const filter = isRecord(data.filter) ? data.filter : {};
  const user = isRecord(filter.user) ? filter.user : undefined;
  const totals = isRecord(data.totals) ? data.totals : {};
  const windowText = [fieldText(window.from), fieldText(window.to), fieldText(window.days)];
  const summary = lines([
    windowText.every(Boolean) ? `window: ${windowText[0]} to ${windowText[1]} (${windowText[2]} days)` : undefined,
    line("client", filter.client),
    user ? `user: ${fieldText(user.id)} ${fieldText(user.nickname)}`.trimEnd() : "user: all",
    line("calls", totals.calls),
    line("success", totals.successCount),
    line("failures", totals.failureCount)
  ]);
  const daily = adminOperationsRows(data.daily, (item) => [item.date, item.calls, item.successCount, item.failureCount]);
  const operations = adminOperationsRows(data.operations, (item) => [item.operation, item.route, item.calls, item.successCount, item.failureCount]);
  const errors = adminOperationsRows(data.errors, (item) => [item.httpStatus, item.errorCode, item.operation, item.route, item.calls]);
  const keywords = adminOperationsRows(data.keywords, (item) => [item.date, item.keyword, item.operation, item.route, item.calls]);
  return [
    `Summary:\n${summary || "(none)"}`,
    `Daily:\n${daily}`,
    `Operations:\n${operations}`,
    `Errors:\n${errors}`,
    `Keywords:\n${keywords}`,
    line("requestId", data.requestId)
  ].filter(Boolean).join("\n");
}

function formatAdminOperationsV2Text(data: unknown): string {
  if (!isRecord(data) || !isRecord(data.window) || !isRecord(data.filter) || !isRecord(data.totals)) return "";
  const window = data.window;
  const filter = data.filter;
  const totals = data.totals;
  const user = isRecord(filter.user) ? filter.user : undefined;
  const percent = (value: unknown) => value === null ? "n/a" : `${fieldText(value)}%`;
  const summary = lines([
    line("schemaVersion", data.schemaVersion), line("semanticsId", data.semanticsId),
    `window: ${fieldText(window.from)} to ${fieldText(window.to)} (${fieldText(window.days)} days, ${fieldText(window.timeZone)})`,
    line("client", filter.client), line("limit", filter.limit),
    user ? `user: ${fieldText(user.id)} ${fieldText(user.nickname)}`.trimEnd() : "user: all",
    line("calls", totals.calls), line("success", totals.successCount), line("failures", totals.failureCount),
    line("unclassified", totals.unclassifiedCalls), line("classified", totals.classifiedCalls),
    line("distinct users", totals.distinctUsers), `success rate: ${percent(totals.successRate)}`,
    `classification coverage: ${percent(totals.classificationCoverage)}`, line("freshness", totals.freshnessAt)
  ]);
  return [
    `Summary:\n${summary}`,
    `Daily:\ndate\tcalls\tsuccess\tfailure\tunclassified\n${adminOperationsRows(data.daily, (item) => [item.date, item.calls, item.successCount, item.failureCount, item.unclassifiedCalls])}`,
    `Operations:\noperation\troute\tcalls\tsuccess\tfailure\tunclassified\tdistinctUsers\tsuccessRate\tavgDurationMs\tfreshnessAt\n${adminOperationsRows(data.operations, (item) => [item.operation, item.route, item.calls, item.successCount, item.failureCount, item.unclassifiedCalls, item.distinctUsers, percent(item.successRate), item.avgDurationMs, item.freshnessAt])}`,
    `Errors:\nhttpStatus\terrorCode\toperation\troute\tcalls\tdistinctUsers\tfreshnessAt\n${adminOperationsRows(data.errors, (item) => [item.httpStatus, item.errorCode, item.operation, item.route, item.calls, item.distinctUsers, item.freshnessAt])}`,
    line("requestId", data.requestId)
  ].filter(Boolean).join("\n");
}

function adminOperationsRows(value: unknown, fields: (item: Record<string, unknown>) => unknown[]): string {
  if (!Array.isArray(value)) {
    return "(none)";
  }
  const rows = value.filter(isRecord).map((item) => fields(item).map(fieldText).join("\t"));
  return rows.length > 0 ? rows.join("\n") : "(none)";
}

function formatSearchText(data: unknown): string {
  if (isRecord(data) && itemsFromData(data).length === 0 && isRecord(data.emptyResult)) {
    return formatEmptySearchText(data);
  }
  return formatTopicListText(data);
}

function formatEmptySearchText(data: Record<string, unknown>): string {
  const emptyResult = isRecord(data.emptyResult) ? data.emptyResult : {};
  return lines([
    fieldText(emptyResult.message) || "No search results.",
    textListBlock("Try:", emptyResult.suggestions),
    textListBlock("Related commands:", emptyResult.commands),
    line("requestId", data.requestId)
  ]);
}

function formatTopicListText(data: unknown): string {
  const items = itemsFromData(data);
  return items.map(formatTopicSummaryRow).join("\n");
}

function formatRecentTopicsText(data: unknown): string {
  const items = itemsFromData(data);
  return items.map(formatTopicSummaryRow).join("\n");
}

function formatTopicSummaryRow(item: Record<string, unknown>): string {
  return [
    fieldText(item.id ?? item.topicId),
    fieldText(item.title),
    fieldText(item.categoryName ?? item.categoryId),
    fieldText(item.createdByName ?? item.createdBy),
    fieldText(item.updatedDate),
    fieldText(item.sourceDomain),
    tagsText(item.tags),
    fieldText(item.replyCount),
    fieldText(item.usefulReplyCount),
    fieldText(item.viewCount),
    topicFlagsText(item),
    fieldText(item.canonicalUrl ?? item.threadUrl ?? item.url),
    fieldText(item.originalUrl)
  ].join("\t");
}

function formatResearchText(data: unknown): string {
  if (!isRecord(data) || !isRecord(data.query) || !Array.isArray(data.topics)) {
    return "";
  }
  const keyword = fieldText(data.query.keyword);
  const topics = data.topics.filter(isRecord);
  const errors = Array.isArray(data.errors) ? data.errors.filter(isRecord) : [];
  const fallback = isRecord(data.fallback) ? data.fallback : undefined;
  const sections = topics.map((topic, index) => lines([
    `${index + 1}. ${fieldText(topic.title ?? topic.topicTitle ?? `topic ${index + 1}`)}`,
    line("URL", topic.url ?? topic.threadUrl),
    line("Original URL", topic.originalUrl),
    blockLine("Excerpt", excerptText(topic.content ?? topic.body ?? topic.summary ?? topic.excerpt))
  ]));
  const errorLines = errors.map((error) => `- item ${fieldText(error.sourceItemIndex)} topic ${fieldText(error.id)}: ${fieldText(error.type)} ${fieldText(error.message)}`);
  return lines([
    keyword ? `Research: ${keyword}` : "Research",
    `Topics: ${topics.length}`,
    fallback ? blockLine("Limitations", fallback.message) : undefined,
    fallback && Array.isArray(fallback.suggestedCommands)
      ? `Suggested commands:\n${textList(fallback.suggestedCommands)}`
      : undefined,
    ...sections,
    errorLines.length > 0 ? "Errors:" : undefined,
    ...errorLines
  ]);
}

function formatRagEvidenceText(data: unknown): string {
  if (!isRecord(data)) {
    return "";
  }
  const answerability = isRecord(data.answerability) ? data.answerability : {};
  const evidence = Array.isArray(data.evidence) ? data.evidence.filter(isRecord) : [];
  return lines([
    line("Question", data.question),
    line("Answerability", answerability.status),
    `Evidence: ${evidence.length}`,
    ...evidence.map((item) => lines([
      `${fieldText(item.evidenceId)} [${fieldText(item.type)}] ${fieldText(item.title)}`,
      line("Community URL", item.communityUrl),
      line("Original URL", item.originalUrl),
      blockLine("Content", item.content)
    ]))
  ]);
}

async function retrieveRagEvidence(
  session: Session,
  input: {
    question: string;
    queries: string[];
    topK: number;
    context?: string;
    categoryId?: number;
    fromDate?: string;
    toDate?: string;
    tag?: string;
  }
): Promise<Record<string, unknown>> {
  const client = createApiClient(session);
  const topicMatches = new Map<number, Set<string>>();
  const requestIds = new Set<string>();
  const searchAttempts: Array<Record<string, unknown>> = [];
  const attemptedQueries: string[] = [];
  const runSearch = async (query: string): Promise<void> => {
    attemptedQueries.push(query);
    const search = await searchTopics(client, query, {
      pageSize: input.topK,
      categoryId: input.categoryId,
      fromDate: input.fromDate,
      toDate: input.toDate,
      tag: input.tag
    }, parsePreciseJson);
    if (isRecord(search) && typeof search.requestId === "string" && search.requestId.trim()) {
      requestIds.add(search.requestId);
    }
    const items = itemsFromData(search).filter(isPreciseObject).slice(0, input.topK);
    searchAttempts.push(compactBody({
      query,
      resultCount: items.length,
      requestId: isRecord(search) ? search.requestId : undefined
    }));
    for (const item of items) {
      const topicId = topicIdFromSearchItem(item);
      if (topicId === undefined) {
        continue;
      }
      const matches = topicMatches.get(topicId) ?? new Set<string>();
      matches.add(query);
      topicMatches.set(topicId, matches);
    }
  };
  for (const query of input.queries) {
    await runSearch(query);
  }
  if (topicMatches.size === 0) {
    const fallbackInput = [input.context, input.question].filter(Boolean).join(" ");
    for (const query of researchQueryCandidates(fallbackInput)) {
      if (attemptedQueries.includes(query)) {
        continue;
      }
      await runSearch(query);
      if (topicMatches.size > 0) {
        break;
      }
    }
  }
  if (topicMatches.size === 0 && input.queries.length > 0) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    await runSearch(input.queries[0]);
  }

  const evidence: Array<Record<string, unknown>> = [];
  const retrievalErrors: Array<Record<string, unknown>> = [];
  for (const topicId of [...topicMatches.keys()].slice(0, input.topK)) {
    try {
      const detail = normalizeTopicForSelection(await viewTopic(client, topicId, parsePreciseJson), "evidence");
      if (isRecord(detail) && typeof detail.requestId === "string" && detail.requestId.trim()) {
        requestIds.add(detail.requestId);
      }
      appendTopicEvidence(evidence, detail, topicId, [...(topicMatches.get(topicId) ?? [])]);
    } catch (error) {
      retrievalErrors.push(researchTopicError(error, topicId, retrievalErrors.length, session));
    }
  }

  evidence.forEach((item, index) => {
    item.evidenceId = `S${index + 1}`;
  });
  const correctAnswerCount = evidence.filter((item) => item.type === "correct-answer").length;
  const status = correctAnswerCount > 0
    ? "answerable"
    : evidence.length > 0 ? "partial" : "unanswerable";
  const reasons = status === "answerable"
    ? ["CORRECT_ANSWER_FOUND"]
    : status === "partial"
      ? ["COMMUNITY_EVIDENCE_FOUND_WITHOUT_CORRECT_ANSWER"]
      : ["NO_COMMUNITY_EVIDENCE"];
  return {
    kind: "rag-evidence-bundle",
    schemaVersion: 1,
    requestedContentLanguage: currentContentLanguage() ?? "zh-cn",
    question: input.question,
    context: input.context,
    queries: Array.from(new Set(attemptedQueries)),
    filters: compactBody({
      topK: input.topK,
      categoryId: input.categoryId,
      fromDate: input.fromDate,
      toDate: input.toDate,
      tag: input.tag
    }),
    answerability: {
      status,
      reasons
    },
    evidence,
    searchAttempts,
    retrievalErrors,
    synthesisPolicy: {
      owner: "local-ai",
      requireEvidenceIds: true,
      visibleCitationLabel: "title",
      forbidBareEvidenceIdLabels: true,
      refuseUnsupportedClaims: true
    },
    provenance: {
      strategy: "community-search-and-topic-detail",
      endpoints: ["/api/v1/search", "/api/v1/topics/{topicId}"],
      appRagEndpointCalled: false,
      requestIds: [...requestIds],
      sources: evidence.map((item) => compactBody({
        evidenceId: item.evidenceId,
        topicId: item.topicId,
        replyId: item.replyId,
        title: item.title,
        communityUrl: item.communityUrl,
        originalUrl: item.originalUrl
      }))
    }
  };
}

function appendTopicEvidence(
  evidence: Array<Record<string, unknown>>,
  detail: unknown,
  fallbackTopicId: number,
  matchedQueries: string[]
): void {
  const topic = topicFromData(detail) ?? {};
  const topicId = topicIdFromSearchItem(topic) ?? fallbackTopicId;
  const title = fieldText(topic.title ?? topic.topicTitle ?? `Topic ${topicId}`);
  const communityUrl = firstAbsoluteUrl(topic.canonicalUrl, topic.threadUrl, topic.visualUrl, topic.url);
  if (!communityUrl) {
    return;
  }
  const originalUrl = fieldText(topic.originalUrl);
  evidence.push(compactBody({
    type: "topic",
    contentLanguage: topic.contentLanguage ?? (isRecord(detail) ? detail.contentLanguage : undefined),
    translationStatus: topic.translationStatus,
    topicId,
    title,
    content: blockText(topic.content ?? topic.body ?? topic.summary ?? topic.excerpt),
    communityUrl,
    originalUrl: originalUrl || undefined,
    updatedAt: topic.updatedDate ?? topic.updatedAt,
    matchedQueries
  }));

  const replies = topicRepliesFromData(detail)
    .map((reply, sourceIndex) => ({ reply, sourceIndex }))
    .sort((left, right) => Number(right.reply.isUseful === true) - Number(left.reply.isUseful === true))
    .slice(0, 3);
  for (const { reply, sourceIndex } of replies) {
    const replyId = safeApiId(reply.replyId ?? reply.id ?? reply.postId);
    const replyUrl = firstAbsoluteUrl(reply.replyUrl, reply.url) ?? communityUrl;
    const replyLabel = currentContentLanguage() === "en"
      ? (reply.isUseful === true ? "Correct answer" : `Reply ${sourceIndex + 1}`)
      : (reply.isUseful === true ? "正确答案" : `回复 ${sourceIndex + 1}`);
    evidence.push(compactBody({
      type: reply.isUseful === true ? "correct-answer" : "reply",
      topicId,
      replyId,
      title: `${title} — ${replyLabel}`,
      content: blockText(reply.content ?? reply.body),
      communityUrl: replyUrl,
      originalUrl: originalUrl || undefined,
      updatedAt: reply.updatedDate ?? reply.updatedAt,
      matchedQueries
    }));
  }
}

function searchOutput(data: unknown, originalKeyword: string, normalizedKeyword: string): unknown {
  if (!isRecord(data)) {
    return data;
  }
  const query = isRecord(data.query) ? data.query : {};
  const output = {
    ...data,
    query: compactBody({
      ...query,
      keyword: originalKeyword,
      normalizedKeyword: originalKeyword === normalizedKeyword ? undefined : normalizedKeyword
    })
  };
  if (itemsFromData(data).length === 0) {
    return withReadProvenance({
      ...output,
      emptyResult: emptySearchResult(originalKeyword, normalizedKeyword)
    }, "search-results");
  }
  return withReadProvenance(
    originalKeyword === normalizedKeyword ? data : output,
    "search-results",
    itemsFromData(data)
  );
}

function retrievalFallback(query: string): Record<string, unknown> {
  const suggestedQueries = researchQueryCandidates(query);
  return {
    reason: "no-trusted-references",
    message: currentContentLanguage() === "en"
      ? "No citable community sources were found. Try shorter or different keywords, or remove the filters."
      : "没有找到可引用的社区资料。请缩短或改写关键词，移除过滤条件后再试。",
    suggestedQueries,
    suggestedCommands: askSuggestedCommands(suggestedQueries)
  };
}

function emptySearchResult(originalKeyword: string, normalizedKeyword: string): Record<string, unknown> {
  const keyword = fieldText(originalKeyword).trim();
  const fallbackKeyword = normalizedKeyword !== originalKeyword ? normalizedKeyword : keyword;
  return {
    message: `No results for "${keyword}".`,
    suggestions: [
      "Try fewer or broader keywords.",
      "Try related Chinese and English terms.",
      "Remove category, tag, author, or date filters if you used them.",
      fallbackKeyword && fallbackKeyword !== keyword ? `Try normalized keyword: ${fallbackKeyword}` : undefined
    ].filter(Boolean),
    commands: [
      `apexcn search ${quoteCliArgForHelp(keyword)} --page-size 10 --json`,
      `apexcn research ${quoteCliArgForHelp(keyword)} --limit 5 --json`,
      `apexcn topic recent --page-size 10 --json`
    ]
  };
}

function quoteCliArgForHelp(value: string): string {
  return `"${value.replace(/(["\\$`])/g, "\\$1")}"`;
}

function textListBlock(label: string, value: unknown): string | undefined {
  if (!Array.isArray(value) || value.length === 0) {
    return undefined;
  }
  return `${label}\n${value.map((item) => `- ${fieldText(item)}`).filter((lineText) => lineText !== "- ").join("\n")}`;
}

async function recentTopics(
  session: Session,
  options: { pageSize?: number; categoryId?: number; sinceHours?: number; cursor?: string; fromDate?: string; toDate?: string }
): Promise<Record<string, unknown>> {
  const pageSize = options.pageSize ?? 20;
  const sinceHours = options.sinceHours ?? (!options.fromDate && !options.toDate ? 48 : undefined);
  const since = sinceHours === undefined ? undefined : new Date(Date.now() - sinceHours * 60 * 60 * 1000);
  const fromDate = options.fromDate ?? (since ? dateOnly(since) : undefined);
  const query = compactBody({
    pageSize,
    categoryId: options.categoryId,
    sinceHours,
    since: since?.toISOString(),
    cursor: options.cursor,
    fromDate,
    toDate: options.toDate
  });
  try {
    const topics = await recentTopicsCore(createApiClient(session), {
      pageSize,
      categoryId: options.categoryId,
      cursor: options.cursor,
      fromDate,
      toDate: options.toDate
    });
    return {
      kind: "topic-recent",
      source: "topics",
      query,
      items: itemsFromData(topics).filter((item) => !since || isOnOrAfter(item.updatedDate ?? item.createdDate, since)),
      page: isRecord(topics) ? topics.page : undefined,
      requestIds: {
        topics: isRecord(topics) ? [topics.requestId].filter(Boolean) : []
      },
      errors: []
    };
  } catch (error) {
    if (!isTopicsListUnsupported(error)) {
      throw error;
    }
  }
  return recentTopicsFromSearchFallback(session, {
    pageSize,
    categoryId: options.categoryId,
    sinceHours,
    since,
    cursor: options.cursor,
    fromDate,
    toDate: options.toDate
  });
}

async function recentTopicsFromSearchFallback(
  session: Session,
  options: { pageSize: number; categoryId?: number; sinceHours?: number; since?: Date; cursor?: string; fromDate?: string; toDate?: string }
): Promise<Record<string, unknown>> {
  const search = await searchTopics(createApiClient(session), "%", {
    pageSize: options.pageSize,
    categoryId: options.categoryId,
    cursor: options.cursor,
    fromDate: options.fromDate,
    toDate: options.toDate
  }, parsePreciseJson);
  for (const item of itemsFromData(search)) topicIdFromSearchItem(item);
  const safeSearch = toNativeApiNumbers(search);
  const items = itemsFromData(safeSearch).filter((item) => !options.since || isOnOrAfter(item.updatedDate ?? item.createdDate, options.since));
  const recentItems = [];
  const topicRequestIds = [];
  const errors = [];
  for (const [sourceItemIndex, item] of items.entries()) {
    const id = topicIdFromSearchItem(item);
    if (id === undefined) {
      recentItems.push(item);
      continue;
    }
    try {
      const topic = normalizeTopicForSelection(await viewTopic(createApiClient(session), id, parsePreciseJson), "none");
      recentItems.push(recentTopicFromData(topic, item, sourceItemIndex));
      if (isRecord(topic) && topic.requestId) {
        topicRequestIds.push(topic.requestId);
      }
    } catch (error) {
      errors.push(researchTopicError(error, id, sourceItemIndex, session));
      recentItems.push(item);
    }
  }
  if (errors.length > 0) {
    process.exitCode = 1;
  }
  return {
    kind: "topic-recent",
    source: "search-fallback",
    query: compactBody({
      pageSize: options.pageSize,
      categoryId: options.categoryId,
      sinceHours: options.sinceHours,
      since: options.since?.toISOString(),
      cursor: options.cursor,
      fromDate: options.fromDate,
      toDate: options.toDate,
      searchKeyword: "%"
    }),
    items: recentItems,
    page: isRecord(safeSearch) ? safeSearch.page : undefined,
    requestIds: {
      search: isRecord(search) ? search.requestId : undefined,
      topics: topicRequestIds
    },
    errors
  };
}

function formatTopicText(data: unknown): string {
  const topic = topicFromData(data);
  if (!topic) {
    return "";
  }
  const replyLines = topicRepliesFromData(data).flatMap((reply) => [
    `- replyId: ${fieldText(reply.replyId ?? reply.id ?? reply.postId)}`,
    indentedLine("parentPostId", reply.parentPostId),
    indentedLine("version", reply.version),
    indentedLine("author", reply.createdByName ?? reply.authorName ?? reply.createdBy),
    indentedLine("correctAnswer", reply.isUseful),
    indentedLine("favorited", reply.isFavorited),
    indentedLine("canMarkAnswer", reply.canMarkAnswer),
    indentedLine("markedBy", reply.markedByName ?? reply.markedBy),
    indentedLine("markedDate", reply.markedDate),
    indentedLine("replyUrl", reply.replyUrl ?? reply.url),
    indentedLine("content", reply.content ?? reply.body)
  ].filter((value): value is string => Boolean(value)));
  return lines([
    line("id", topic.id),
    line("Title", topic.title),
    line("Author", topic.createdByName ?? topic.authorName ?? topic.createdBy),
    line("Category", topic.categoryName),
    line("URL", topic.canonicalUrl ?? topic.threadUrl ?? topic.url),
    line("Thread URL", topic.threadUrl),
    line("Original URL", topic.originalUrl),
    line("Source", topic.sourceDomain),
    line("Tags", tagsText(topic.tags)),
    line("Replies", topic.replyCount),
    line("Useful replies", topic.usefulReplyCount),
    line("Views", topic.viewCount),
    line("Flags", topicFlagsText(topic)),
    blockLine("Content", topic.content ?? topic.body ?? topic.summary ?? topic.excerpt),
    replyLines.length > 0 ? "Replies:" : undefined,
    ...replyLines,
    line("requestId", isRecord(data) ? data.requestId : undefined)
  ]);
}

function topicRepliesFromData(data: unknown): Record<string, unknown>[] {
  return isRecord(data) && Array.isArray(data.replies)
    ? data.replies.filter(isRecord)
    : [];
}

function indentedLine(label: string, value: unknown): string | undefined {
  const text = fieldText(value);
  return text ? `  ${label}: ${text}` : undefined;
}

function formatAskText(data: unknown): string {
  if (!isRecord(data)) {
    return "";
  }
  if (data.answerable === false || isRecord(data.fallback)) {
    return formatAskFallbackText(data);
  }
  const answer = blockText(data.answer);
  const sources = sourcesFromData(data);
  const sourceLines = sources.map((source, index) => {
    const title = fieldText(source.title ?? source.topicTitle ?? source.topicId ?? `source ${index + 1}`);
    const url = fieldText(source.communityUrl ?? source.url ?? source.threadUrl);
    const originalUrl = fieldText(source.originalUrl);
    const score = fieldText(source.score);
    const snippet = fieldText(source.snippet ?? source.content);
    const details = [url, originalUrl ? `original ${originalUrl}` : "", score ? `score ${score}` : "", snippet].filter(Boolean).join(" | ");
    return details ? `${index + 1}. ${title} - ${details}` : `${index + 1}. ${title}`;
  });
  return lines([
    blockLine(filtersText(data.filters) ? "Scoped Answer" : "Answer", answer),
    line("confidence", data.confidence),
    blockLine("limitations", limitationsText(data.limitations)),
    line("filters", filtersText(data.filters)),
    sourceLines.length > 0 ? (filtersText(data.filters) ? "Scoped references:" : "Sources:") : undefined,
    ...sourceLines,
    line("requestId", data.requestId)
  ]);
}

function formatAskFallbackText(data: Record<string, unknown>): string {
  const fallback = isRecord(data.fallback) ? data.fallback : {};
  const suggestedQueries = textList(fallback.suggestedQueries);
  const suggestedCommands = textList(fallback.suggestedCommands);
  return lines([
    "Answerable: false",
    blockLine("Reason", fallback.message ?? askFallbackMessage(fieldText(fallback.reason) || "no-trusted-references")),
    line("confidence", data.confidence),
    line("retryAfterSeconds", data.retryAfterSeconds),
    line("windowSeconds", data.windowSeconds),
    suggestedQueries ? `Suggested queries:\n${suggestedQueries}` : undefined,
    suggestedCommands ? `Suggested commands:\n${suggestedCommands}` : undefined,
    line("requestId", data.requestId)
  ]);
}

function topicFromData(data: unknown): Record<string, unknown> | undefined {
  if (!isRecord(data)) {
    return undefined;
  }
  if (isRecord(data.topic)) {
    return data.topic;
  }
  return data;
}

function accountId(data: unknown): string | undefined {
  if (!isRecord(data)) {
    return undefined;
  }
  const user = isRecord(data.user) ? data.user : data;
  const value = user.id ?? user.userId ?? user.user_id;
  return precisePositiveIdKey(value);
}

function topicAuthorId(data: unknown): string | undefined {
  const topic = topicFromData(data);
  return topic ? precisePositiveIdKey(topic.createdBy ?? topic.createdById ?? topic.authorId) : undefined;
}

function bindTopicOwnership(data: unknown, me: unknown): unknown {
  if (!isRecord(data)) {
    return data;
  }
  const topic = topicFromData(data);
  if (!topic) {
    return data;
  }
  const currentUserId = accountId(me);
  const authorId = topicAuthorId(data);
  const ownedByCurrentUser = currentUserId !== undefined && authorId !== undefined && currentUserId === authorId;
  const boundTopic = { ...topic, canEdit: ownedByCurrentUser, canDelete: ownedByCurrentUser };
  return isRecord(data.topic) ? { ...data, topic: boundTopic } : boundTopic;
}

async function requireOwnedTopic(session: Session, topicId: number): Promise<void> {
  const me = await requestJson(session.baseUrl, "/api/v1/me", { token: session.token, parseResponse: parsePreciseJson });
  const data = await viewTopic(createApiClient(session), topicId, parsePreciseJson);
  const currentUserId = accountId(me);
  const authorId = topicAuthorId(data);
  if (!currentUserId || !authorId) {
    throw new CliSafetyError(`Unable to verify ownership for topic ${topicId}; no preview was created.`);
  }
  if (currentUserId !== authorId) {
    throw new CliSafetyError(`Topic ${topicId} belongs to another account; update and delete previews are refused.`);
  }
}

function sourcesFromData(data: Record<string, unknown>): Array<Record<string, unknown>> {
  for (const key of ["sources", "citations", "references", "items"]) {
    const value = data[key];
    if (Array.isArray(value)) {
      return value.filter(isRecord);
    }
  }
  return [];
}

function enrichAskReferences(data: unknown, question: string, baseUrl: string): unknown {
  if (!isRecord(data)) {
    return data;
  }
  const output = normalizeAskResponse(data);
  // Relative links can identify a topic, but cannot be presented as absolute citations.
  const rawSources = sourcesFromData(output);
  for (const key of ["sources", "citations", "references", "items"]) {
    const value = output[key];
    if (Array.isArray(value)) {
      output[key] = value.map((item, index) => isRecord(item) ? enrichAskReference(item, index) : item);
    }
  }
  output.synthesisPolicy = {
    visibleCitationLabel: "title",
    forbidBareEvidenceIdLabels: true,
    refuseUnsupportedClaims: true
  };
  return withReadProvenance(withAskFallback(output, question), "ask-response", sourcesFromData(output), false, {
    baseUrl, rawSources
  });
}

function normalizeAskResponse(data: Record<string, unknown>): Record<string, unknown> {
  const inner = isRecord(data.data) ? data.data : {};
  return compactBody({
    ...inner,
    ...data,
    data: undefined,
    answer: data.answer ?? inner.answer,
    references: Array.isArray(data.references)
      ? data.references
      : Array.isArray(inner.references) ? inner.references : undefined,
    requestId: data.requestId ?? data.request_id ?? inner.requestId ?? inner.request_id,
    request_url: undefined,
    requestUrl: firstAbsoluteUrl(data.requestUrl, data.request_url, inner.requestUrl, inner.request_url)
  });
}

function withAskFallback(data: Record<string, unknown>, question?: string): Record<string, unknown> {
  if (isRecord(data.fallback)) {
    return data;
  }
  const reason = askFallbackReason(data);
  if (!reason) {
    return data;
  }
  const suggestedQueries = askSuggestedQueries(question ?? data.question ?? data.query);
  return compactBody({
    ...data,
    answerable: false,
    noTrustedReferences: true,
    fallback: {
      reason,
      message: askFallbackMessage(reason),
      suggestedQueries,
      suggestedCommands: askSuggestedCommands(suggestedQueries)
    }
  });
}

function askNeedsContextFallback(question: string): Record<string, unknown> {
  const suggestedQueries = askSuggestedQueries(question);
  return {
    answerable: false,
    needsContext: true,
    fallback: {
      reason: "needs-context",
      message: askFallbackMessage("needs-context"),
      suggestedQueries,
      suggestedCommands: askSuggestedCommands(suggestedQueries)
    }
  };
}

function askRateLimitFallback(error: HttpError, question: string, token?: string): Record<string, unknown> {
  const suggestedQueries = askSuggestedQueries(question);
  return compactBody({
    answerable: false,
    rateLimited: true,
    retryAfterSeconds: error.retryAfterSeconds,
    windowSeconds: error.windowSeconds,
    requestId: error.requestId,
    error: {
      type: "http",
      status: error.status,
      message: redactSecret(error.message, token)
    },
    fallback: {
      reason: "rate-limited",
      message: askFallbackMessage("rate-limited", error.retryAfterSeconds),
      suggestedQueries,
      suggestedCommands: askSuggestedCommands(suggestedQueries)
    }
  });
}

function askFallbackReason(data: Record<string, unknown>): string | undefined {
  const error = isRecord(data.error) ? data.error : {};
  const code = fieldText(error.code ?? data.code);
  const message = fieldText(error.message ?? data.message);
  if (/NO[_-]?(TRUSTED[_-]?)?(REFERENCE|SOURCE)S?/i.test(`${code} ${message}`)
    || /no trusted references?|no references?|没有.*引用|无.*引用/.test(`${code} ${message}`)) {
    return "no-trusted-references";
  }
  if (isLowAskConfidence(data.confidence)) {
    return "low-confidence";
  }
  return sourcesFromData(data).length === 0 ? "no-trusted-references" : undefined;
}

function askQuestionWithContext(question: string, context?: string): string {
  if (!context) {
    return question;
  }
  return `上下文：${context.trim()}\n追问：${question}`;
}

function isContextDependentAskQuestion(question: string): boolean {
  const normalized = fieldText(question).replace(/[?？。！!]+$/g, "").trim();
  if (!normalized) {
    return false;
  }
  const lowered = normalized.toLowerCase();
  if (/\b(apex|ords|rest|api|sql|plsql|json|oauth|token|interactive\s+grid)\b/i.test(lowered)) {
    return false;
  }
  if (/[A-Za-z0-9]{2,}/.test(normalized)) {
    return false;
  }
  if (/^(那|它|这个|那个|其|如果|最后|先|服务端|客户端|怎么|在哪|哪里|能按顺序)/.test(normalized)) {
    return normalized.length <= 18;
  }
  return /^(那|它|这个|那个|先|最后).*(怎么|哪里|哪|确认|整理|顺序|不行)/.test(normalized) && normalized.length <= 24;
}

function isLowAskConfidence(value: unknown): boolean {
  if (typeof value === "number") {
    return Number.isFinite(value) && value < 0.3;
  }
  if (typeof value !== "string") {
    return false;
  }
  const normalized = value.trim().toLowerCase();
  if (normalized.length === 0) {
    return false;
  }
  const numeric = Number(normalized);
  if (Number.isFinite(numeric)) {
    return numeric < 0.3;
  }
  return ["low", "very-low", "none", "unknown", "低", "很低", "无"].includes(normalized);
}

function askFallbackMessage(reason: string, retryAfterSeconds?: number): string {
  if (currentContentLanguage() === "en") {
    if (reason === "needs-context") {
      return "This follow-up needs the previous question or reference context. Include the full background, or provide it with --context.";
    }
    if (reason === "rate-limited") {
      const retry = retryAfterSeconds === undefined ? "" : ` Retry after ${retryAfterSeconds} seconds, or use search/research to find references.`;
      return `The server rate limit prevented an answer.${retry}`;
    }
    if (reason === "low-confidence") {
      return "The answer confidence is too low to present it as a reliable conclusion. Use search or research to find references.";
    }
    return "No citable community sources were found, so the answer is not presented as a reliable conclusion. Use search or research to find related topics.";
  }
  if (reason === "needs-context") {
    return "这个追问缺少上一轮问题或引用上下文。请把完整背景写进问题，或使用 --context 提供上一轮主题后再问。";
  }
  if (reason === "rate-limited") {
    const retry = retryAfterSeconds === undefined ? "" : `请等待 ${retryAfterSeconds} 秒后重试，或先用 search/research 获取引用资料。`;
    return `服务端触发限流，因此本次未生成回答。${retry}`;
  }
  if (reason === "low-confidence") {
    return "回答置信度过低，因此未将服务端回答作为可信结论输出。请先用 search 或 research 查找可引用资料。";
  }
  return "没有找到可引用的社区资料，因此未将服务端回答作为可信结论输出。请先用 search 或 research 查找相关帖子。";
}

function askSuggestedQueries(value: unknown): string[] {
  const text = fieldText(value).replace(/[?？。！!]+$/g, "").trim();
  if (!text) {
    return [];
  }
  const compact = text.replace(/\s+/g, " ").slice(0, 120).trim();
  return Array.from(new Set([compact])).filter(Boolean);
}

function askSuggestedCommands(queries: string[]): string[] {
  const query = queries[0];
  if (!query) {
    return ["apexcn search <keywords> --json", "apexcn research <keywords> --json"];
  }
  const quoted = quoteCliArg(query);
  return [`apexcn search ${quoted} --json`, `apexcn research ${quoted} --json`];
}

function quoteCliArg(value: string): string {
  return `"${value.replace(/(["\\$`])/g, "\\$1")}"`;
}

function textList(value: unknown): string {
  if (!Array.isArray(value)) {
    return "";
  }
  return value.map((item) => `- ${fieldText(item)}`).filter((lineText) => lineText !== "- ").join("\n");
}

function enrichAskReference(source: Record<string, unknown>, index: number): Record<string, unknown> {
  const originalUrl = firstAbsoluteUrl(source.originalUrl, source.source_url);
  const explicitThreadUrl = firstAbsoluteUrl(
    source.threadUrl,
    source.canonicalUrl,
    source.visualUrl,
    source.card_link
  );
  const genericUrl = firstAbsoluteUrl(source.url);
  const threadUrl = explicitThreadUrl ?? (genericUrl !== originalUrl ? genericUrl : undefined);
  const replyUrl = firstAbsoluteUrl(source.replyUrl);
  const communityUrl = replyUrl ?? threadUrl;
  return compactBody({
    ...source,
    evidenceId: fieldText(source.evidenceId) || `S${index + 1}`,
    title: source.title ?? source.topicTitle ?? source.card_title,
    communityUrl,
    url: communityUrl,
    threadUrl,
    replyUrl,
    originalUrl
  });
}

function firstAbsoluteUrl(...values: unknown[]): string | undefined {
  return values
    .map(fieldText)
    .find((value) => /^https?:\/\//i.test(value));
}

// Read metadata only. Keep the server's original URL, checksum, language and fragment intact.
function topicDigitsFromLink(value: string, baseUrl?: string): string | undefined {
  let url: URL;
  try {
    url = new URL(value, baseUrl);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) return undefined;
    // Ask cards can mix publisher links with community links. Topic reads already provide the server's own URLs.
    if (baseUrl && url.origin !== new URL(baseUrl).origin) return undefined;
  } catch {
    return undefined;
  }
  const publicTopic = /^\/(?:ords\/[^/]+\/community\/)?t\/(\d+)\/?$/i.exec(url.pathname);
  if (publicTopic) return publicTopic[1];
  if (/^\/(?:ords\/)?f$/i.test(url.pathname)) {
    const pages = url.searchParams.getAll("p");
    if (pages.length !== 1) return undefined;
    return /:P14_THREAD_ID:(\d+)(?=:|$)/i.exec(pages[0])?.[1];
  }
  if (!/^\/ords\/r\/[^/]+\/[^/]+\/(?:topic|thread-detail)\/?$/i.test(url.pathname)) return undefined;
  const ids = [...url.searchParams].filter(([name]) => name.toLowerCase() === "p14_thread_id");
  return ids.length === 1 ? ids[0][1] : undefined;
}

function topicIdFromAskReference(source: Record<string, unknown>, preserveNumbers: boolean, baseUrl?: string): unknown {
  if (typeof source.doc_id === "number" && Number.isSafeInteger(source.doc_id) && source.doc_id > 0) {
    return source.doc_id;
  }
  for (const key of ["doc_id", "threadUrl", "canonicalUrl", "visualUrl", "card_link", "replyUrl", "url"]) {
    const value = source[key];
    if (typeof value !== "string" || value === source.originalUrl || value === source.source_url) continue;
    const digits = key === "doc_id" && /^\d+$/.test(value) ? value : topicDigitsFromLink(value, baseUrl);
    if (!digits || !/^\d+$/.test(digits)) continue;
    const normalized = digits.replace(/^0+/, "");
    if (!normalized) continue;
    if (preserveNumbers) return parsePreciseJson(normalized);
    return Number.isSafeInteger(Number(normalized)) ? Number(normalized) : normalized;
  }
  return undefined;
}

function topicIdFromSearchItem(item: Record<string, unknown>): number | undefined {
  for (const key of ["id", "topicId", "threadId"]) {
    const value = safeApiId(item[key]);
    if (value !== undefined) return value;
  }
  return undefined;
}

function researchLinks(items: Array<Record<string, unknown>>, topics: Array<Record<string, unknown>>): Array<Record<string, unknown>> {
  const merged = new Map<string, Record<string, unknown>>();
  const fallbackKeys = new Set<string>();
  for (const item of [...items, ...topics]) {
    const link = compactBody({
      id: item.id ?? item.topicId ?? item.threadId,
      title: item.title ?? item.topicTitle,
      url: item.url ?? item.threadUrl,
      originalUrl: item.originalUrl,
      createdDate: item.createdDate,
      updatedDate: item.updatedDate
    });
    if (Object.keys(link).length === 0) {
      continue;
    }
    const key = linkKey(link, fallbackKeys);
    merged.set(key, compactBody({ ...merged.get(key), ...link }));
  }
  return [...merged.values()];
}

function withReadProvenance(
  data: unknown,
  kind: string,
  sourceRecords: Array<Record<string, unknown>> = [],
  preserveNumbers = false,
  ask?: { baseUrl: string; rawSources: Array<Record<string, unknown>> }
): unknown {
  if (!isRecord(data)) {
    return data;
  }
  const requestIds = readRequestIds(data);
  const sources = sourceRecords
    .map((source, index) => readSourceSummary(source, preserveNumbers, ask?.rawSources[index], ask?.baseUrl))
    .filter((source) => Object.keys(source).length > 0);
  return {
    ...data,
    kind: typeof data.kind === "string" ? data.kind : kind,
    schemaVersion: typeof data.schemaVersion === "number" || (preserveNumbers && isLosslessNumber(data.schemaVersion)) ? data.schemaVersion : 1,
    provenance: {
      requestIds,
      sources
    }
  };
}

function readRequestIds(value: unknown): string[] {
  const requestIds = new Set<string>();
  const visit = (entry: unknown, key?: string, insideRequestIds = false): void => {
    const isRequestIdBranch = insideRequestIds || Boolean(key && /^requestIds?$/i.test(key));
    if (typeof entry === "string" && isRequestIdBranch && entry.trim()) {
      requestIds.add(entry);
      return;
    }
    if (Array.isArray(entry)) {
      for (const item of entry) {
        visit(item, key, isRequestIdBranch);
      }
      return;
    }
    if (!isRecord(entry)) {
      return;
    }
    for (const [childKey, child] of Object.entries(entry)) {
      visit(child, childKey, isRequestIdBranch);
    }
  };
  visit(value);
  return [...requestIds];
}

function readSourceSummary(
  source: Record<string, unknown>,
  preserveNumbers: boolean,
  original = source,
  baseUrl?: string
): Record<string, unknown> {
  const url = source.canonicalUrl ?? source.threadUrl ?? source.url;
  return compactBody({
    id: source.id ?? source.topicId ?? source.threadId ?? topicIdFromAskReference(original, preserveNumbers, baseUrl),
    evidenceId: source.evidenceId,
    title: source.title ?? source.topicTitle ?? source.card_title,
    communityUrl: source.communityUrl,
    url,
    originalUrl: source.originalUrl ?? source.source_url,
    sourceDomain: source.sourceDomain,
    sourceType: source.sourceType,
    contentType: source.contentType,
    tags: source.tags
  });
}

function researchTopicFromData(data: unknown, sourceItemIndex: number): Record<string, unknown> {
  const topic = topicFromData(data) ?? {};
  const content = topic.content ?? topic.body;
  return compactBody({
    sourceItemIndex,
    contentLanguage: topic.contentLanguage ?? (isRecord(data) ? data.contentLanguage : undefined),
    translationStatus: topic.translationStatus,
    id: topic.id ?? topic.topicId ?? topic.threadId,
    title: topic.title ?? topic.topicTitle,
    url: topic.url ?? topic.threadUrl,
    originalUrl: topic.originalUrl,
    createdDate: topic.createdDate,
    updatedDate: topic.updatedDate,
    content,
    excerpt: topic.summary ?? topic.excerpt ?? (content ? excerptText(content) : undefined),
    requestId: isRecord(data) ? data.requestId : undefined
  });
}

function recentTopicFromData(data: unknown, source: Record<string, unknown>, sourceItemIndex: number): Record<string, unknown> {
  const topic = topicFromData(data) ?? {};
  return compactBody({
    ...source,
    sourceItemIndex,
    id: topic.id ?? source.id ?? source.topicId ?? source.threadId,
    categoryId: topic.categoryId ?? source.categoryId,
    categoryName: topic.categoryName ?? source.categoryName,
    contentLanguage: topic.contentLanguage ?? (isRecord(data) ? data.contentLanguage : undefined),
    translationStatus: topic.translationStatus ?? source.translationStatus,
    title: topic.title ?? source.title ?? source.topicTitle,
    url: topic.url ?? topic.threadUrl ?? source.url ?? source.threadUrl,
    threadUrl: topic.threadUrl ?? topic.url ?? source.threadUrl ?? source.url,
    originalUrl: topic.originalUrl ?? source.originalUrl,
    createdDate: topic.createdDate ?? source.createdDate,
    updatedDate: topic.updatedDate ?? source.updatedDate,
    viewCount: topic.viewCount ?? source.viewCount,
    tags: topic.tags ?? source.tags,
    requestId: isRecord(data) ? data.requestId : undefined
  });
}

function linkKey(link: Record<string, unknown>, fallbackKeys: Set<string>): string {
  const id = fieldText(link.id);
  if (id) {
    return `id:${id}`;
  }
  for (const key of [link.url, link.originalUrl].map(fieldText).filter(Boolean)) {
    if (!fallbackKeys.has(key)) {
      fallbackKeys.add(key);
    }
    return `url:${key}`;
  }
  return `anon:${fallbackKeys.size}`;
}

function researchTopicError(error: unknown, id: number, sourceItemIndex: number, session: Session): Record<string, unknown> {
  if (error instanceof HttpError) {
    return compactBody({
      sourceItemIndex,
      id,
      type: "http",
      message: redactSecret(error.message, session.token),
      status: error.status,
      requestId: error.requestId
    });
  }
  if (error instanceof NetworkError) {
    return { sourceItemIndex, id, type: "network", message: error.message };
  }
  if (error instanceof TimeoutError) {
    return { sourceItemIndex, id, type: "timeout", message: error.message };
  }
  throw error;
}

function isTopicsListUnsupported(error: unknown): boolean {
  return error instanceof HttpError && [404, 405, 555].includes(error.status);
}

function excerptText(value: unknown): string {
  const text = blockText(value);
  return text.length > 1200 ? `${text.slice(0, 1200)}...` : text;
}

function line(label: string, value: unknown): string | undefined {
  const text = fieldText(value);
  return text ? `${label}: ${text}` : undefined;
}

function blockLine(label: string, value: unknown): string | undefined {
  const text = blockText(value);
  return text ? `${label}:\n${text}` : undefined;
}

function lines(values: Array<string | undefined>): string {
  return values.filter((value): value is string => Boolean(value)).join("\n");
}

async function promptCategoryId(options: CommandIo, session: Session, json?: boolean): Promise<number | undefined> {
  if (processStdin.isTTY !== true) {
    printError(options, { type: "validation", message: "Missing --category-id in non-interactive mode" });
    process.exitCode = 1;
    return undefined;
  }

  const data = await requestJson<{ items?: Array<{ id: unknown; name: string; canCreateTopic?: boolean }> }>(session.baseUrl, "/api/v1/categories", {
    token: session.token,
    parseResponse: parsePreciseJson
  });
  let unsafeCount = 0;
  const categories = (data.items ?? []).filter((item) => item.canCreateTopic !== false).flatMap((item) => {
    try {
      const id = safeApiId(item.id);
      if (id === undefined) throw new UnsafeApiIdError();
      return [{ ...item, id }];
    } catch (error) {
      if (!(error instanceof UnsafeApiIdError)) throw error;
      unsafeCount += 1;
      return [];
    }
  });
  if (categories.length === 0) {
    printError(options, { type: "validation", message: unsafeCount ? "No safe categories are available; unsafe or imprecise identifiers were omitted" : "No categories are available for topic creation" }, undefined, json);
    process.exitCode = 1;
    return undefined;
  }

  if (unsafeCount > 0) options.stdout(`${unsafeCount} categories with unsafe identifiers were omitted.\n`);
  options.stdout("Select a category:\n");
  categories.forEach((category, index) => {
    options.stdout(`${index + 1}. ${category.name} (${category.id})\n`);
  });
  const answer = await promptText("Category number: ");
  const index = Number(answer);
  if (!isExactSafeIntegerInput(answer) || index < 1 || index > categories.length) {
    printError(options, { type: "validation", message: "Invalid category selection" }, undefined, json);
    process.exitCode = 1;
    return undefined;
  }
  return categories[index - 1].id;
}

function parseNumber(value: string): number {
  const parsed = Number(value);
  if (!isExactSafeIntegerInput(value)) {
    throw new InvalidArgumentError(`Invalid number: ${value}`);
  }
  return parsed;
}

function parsePositiveInteger(value: string): number {
  const parsed = parseNumber(value);
  if (parsed < 1) {
    throw new InvalidArgumentError(`Expected a positive integer: ${value}`);
  }
  if (!Number.isSafeInteger(parsed)) {
    throw new InvalidArgumentError(`Expected a positive integer within the safe range: ${value}`);
  }
  return parsed;
}

function parseTopicViewId(value: string): number | string {
  const parsed = Number(value);
  if (isExactSafeIntegerInput(value) && parsed > 0) return parsed;
  if (/^\d+$/.test(value)) {
    const normalized = value.replace(/^0+/, "");
    if (normalized) return normalized;
  }
  throw new InvalidArgumentError(`Expected a positive integer: ${value}`);
}

function parseRelationTarget(value: string): RelationTarget {
  if (value === "topic" || value === "reply") {
    return value;
  }
  throw new InvalidArgumentError("Expected --target to be topic or reply");
}

function parseSearchPageSize(value: string): number {
  const parsed = parsePositiveInteger(value);
  if (parsed > 50) {
    throw new InvalidArgumentError("Expected --page-size to be between 1 and 50");
  }
  return parsed;
}

function parseTopSize(value: string): number {
  const parsed = parsePositiveInteger(value);
  if (parsed > 50) {
    throw new InvalidArgumentError("Expected top size to be between 1 and 50");
  }
  return parsed;
}

function parseResearchLimit(value: string): number {
  const parsed = parsePositiveInteger(value);
  if (parsed > 10) {
    throw new InvalidArgumentError("Expected --limit to be between 1 and 10");
  }
  return parsed;
}

function parseAdminOperationsLimit(value: string): number {
  const parsed = parseNumber(value);
  if (parsed < 1 || parsed > 100) {
    throw new InvalidArgumentError("Expected --limit to be between 1 and 100");
  }
  return parsed;
}

function parseAdminOperationsV2Limit(value: string): number {
  if (!["10", "20", "50", "100"].includes(value)) {
    throw new InvalidArgumentError("Expected --limit to be one of 10, 20, 50, or 100");
  }
  return Number(value);
}

function parseAdminOperationsV2UserId(value: string): string {
  if (!/^\d{1,28}$/.test(value) || !/[1-9]/.test(value)) {
    throw new InvalidArgumentError("Expected --user-id to be a positive integer of at most 28 digits");
  }
  return value;
}

function collectRagQuery(value: string, previous: string[]): string[] {
  return [...previous, parseNonBlankText(value)];
}

function parseNonNegativeInteger(value: string): number {
  const parsed = parseNumber(value);
  if (parsed < 0) {
    throw new InvalidArgumentError(`Expected a non-negative integer: ${value}`);
  }
  return parsed;
}

function parseCursor(value: string): string {
  const cursor = value.trim();
  if (!cursor) {
    throw new InvalidArgumentError("Expected a non-empty cursor");
  }
  return cursor;
}

function parseNonBlankText(value: string): string {
  const text = value.trim();
  if (!text) {
    throw new InvalidArgumentError("Expected a non-empty value");
  }
  return text;
}

function parseSearchDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    throw new InvalidArgumentError(`Expected YYYY-MM-DD date: ${value}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new InvalidArgumentError(`Expected YYYY-MM-DD date: ${value}`);
  }
  return value;
}

function validateSearchDateRange(options: CommandIo, fromDate?: string, toDate?: string, commandOptions?: ErrorFormatOption): boolean {
  if (fromDate && toDate && fromDate > toDate) {
    printError(options, { type: "validation", message: "--from-date must be earlier than or equal to --to-date", exitCode: 1 }, undefined, commandOptions?.json);
    process.exitCode = 1;
    return false;
  }
  return true;
}

function dateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function isOnOrAfter(value: unknown, since: Date): boolean {
  if (typeof value !== "string") {
    return true;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return true;
  }
  return date.getTime() >= since.getTime();
}

function normalizeSearchKeyword(keyword: string): string {
  return keyword.replace(/\bAPEX\s*Lang\b/gi, "ApexLang");
}

function researchQueryCandidates(keyword: string): string[] {
  const normalized = normalizeSearchKeyword(keyword).replace(/\s+/g, " ").trim();
  const candidates = [normalized];
  const technicalPatterns = [
    /\bREST\s+API\b/i,
    /\bInteractive\s+Grid\b/i,
    /\bWeb\s+Credential\b/i,
    /\bJSON_TABLE\b/i,
    /\bAPEX_MAIL\b/i,
    /\bOAuth(?:\s*2(?:\.0)?)?\b/i,
    /\bORDS\b/i,
    /\bApexLang\b/i,
    /\bPL\/SQL\b/i
  ];
  for (const pattern of technicalPatterns) {
    const match = normalized.match(pattern)?.[0];
    if (match) {
      candidates.push(match);
    }
  }
  return Array.from(new Set(candidates.map((candidate) => candidate.trim()).filter(Boolean))).slice(0, 4);
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && "code" in error;
}

function publicContactsText(value: unknown): string {
  if (!Array.isArray(value)) {
    return "";
  }
  return value.filter(isRecord).map((contact) => {
    const type = fieldText(contact.type ?? contact.kind ?? contact.name);
    const label = fieldText(contact.label ?? contact.value ?? contact.url);
    return [type, label].filter(Boolean).join(":");
  }).filter(Boolean).join(",");
}

function tagsText(value: unknown): string {
  if (Array.isArray(value)) {
    return value.map(fieldText).filter(Boolean).join(",");
  }
  return fieldText(value);
}

function topicFlagsText(item: Record<string, unknown>): string {
  return [
    item.isFeatured === true ? "featured" : undefined,
    item.isPinned === true ? "pinned" : undefined,
    item.isLocked === true ? "locked" : undefined
  ].filter(Boolean).join(",");
}

function filtersText(value: unknown): string {
  if (!isRecord(value)) {
    return "";
  }
  return Object.entries(value)
    .map(([key, filterValue]) => [key, fieldText(filterValue)].filter(Boolean).join("="))
    .filter(Boolean)
    .join(" ");
}

function limitationsText(value: unknown): string {
  if (Array.isArray(value)) {
    return value.map(fieldText).filter(Boolean).join("\n");
  }
  return blockText(value);
}
