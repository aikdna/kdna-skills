#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  detectModelFamily,
  parseStep1Selection,
} from "../boundary-fidelity/integrity-validator.mjs";
import {
  INTERNAL_POLISHING_WATERMARK,
  POLISHING_RUN_SCHEMA,
  VALID_BASELINE_MODES,
  formatReviewSlicesMarkdown,
  validatePolishingRun,
} from "./validate-polishing-run.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_TEMPLATE = path.join(HERE, "suite.template.json");
const DEFAULT_CLI_BIN = path.resolve(
  HERE,
  "../../mcp-server/node_modules/@aikdna/kdna-cli/src/cli.js",
);

export const POLISHING_SUITE_SCHEMA = "kdna.polishing-suite/1.0.0";
export const ASSET_METADATA_HEADER_MAX_BYTES = 512;

/**
 * Builds a verified, strictly bounded (~300–450 B, <= 512 B) identity header from
 * `catalog.asset` + `attested.A` for the `asset_metadata_only` zero-body state.
 * Never loads judgment bodies or invokes `exact_selection`.
 */
export function buildAssetMetadataHeader(parsedCatalog, maxBytes = ASSET_METADATA_HEADER_MAX_BYTES) {
  const asset = isPlainObject(parsedCatalog?.asset) ? parsedCatalog.asset : {};
  const lines = ["[Verified KDNA Asset Metadata (0 judgments loaded)]"];
  const title = typeof asset.title === "string" && asset.title.trim() ? asset.title.trim() : null;
  const assetId = typeof asset.asset_id === "string" && asset.asset_id.trim() ? asset.asset_id.trim() : null;
  const version = typeof asset.asset_version === "string" && asset.asset_version.trim()
    ? asset.asset_version.trim()
    : (typeof asset.version === "string" && asset.version.trim() ? asset.version.trim() : null);
  const creator = typeof asset.creator?.name === "string" && asset.creator.name.trim()
    ? asset.creator.name.trim()
    : (typeof asset.creator === "string" && asset.creator.trim() ? asset.creator.trim() : null);
  const license = typeof asset.license?.identifier === "string" && asset.license.identifier.trim()
    ? asset.license.identifier.trim()
    : (typeof asset.license === "string" && asset.license.trim() ? asset.license.trim() : null);
  const digest = typeof parsedCatalog?.attested?.A === "string" && parsedCatalog.attested.A.trim()
    ? parsedCatalog.attested.A.trim().slice(0, 23)
    : null;
  const summary = typeof asset.summary === "string" && asset.summary.trim()
    ? asset.summary.trim().replace(/\s+/gu, " ")
    : null;

  if (title) lines.push(`Title: ${title}`);
  if (assetId || version) lines.push(`ID: ${assetId ?? "unknown"}${version ? `@${version}` : ""}`);
  if (creator) lines.push(`Author: ${creator}`);
  if (license) lines.push(`License: ${license}`);
  if (digest) lines.push(`Digest: ${digest}`);
  if (summary) {
    const baseText = lines.join("\n");
    const prefix = "\nSummary: ";
    const remaining = maxBytes - Buffer.byteLength(baseText + prefix, "utf8");
    if (remaining >= 24) {
      let clipped = "";
      for (const ch of [...summary]) {
        if (Buffer.byteLength(clipped + ch, "utf8") > remaining - 3) break;
        clipped += ch;
      }
      const needsEllipsis = clipped.length < summary.length;
      if (clipped.trim()) {
        lines.push(`Summary: ${clipped.trimEnd()}${needsEllipsis ? "…" : ""}`);
      }
    }
  }
  let out = lines.join("\n");
  while (Buffer.byteLength(out, "utf8") > maxBytes && lines.length > 2) {
    lines.pop();
    out = lines.join("\n");
  }
  return out;
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Validates an author polishing suite definition before offline dry-run or live HTTP execution.
 */
export function validatePolishingSuite(suite) {
  const errors = [];
  if (!isPlainObject(suite)) {
    return { valid: false, errors: ["Suite must be a JSON object."] };
  }
  if (suite.schema !== POLISHING_SUITE_SCHEMA) {
    errors.push(`suite.schema must equal "${POLISHING_SUITE_SCHEMA}".`);
  }
  if (suite.track !== INTERNAL_POLISHING_WATERMARK) {
    errors.push(`suite.track must equal "${INTERNAL_POLISHING_WATERMARK}".`);
  }
  if (suite.public_benchmark_eligible !== false) {
    errors.push("suite.public_benchmark_eligible must be false.");
  }
  if (suite.eval_only_never_train !== true) {
    errors.push("suite.eval_only_never_train must be true.");
  }
  if (!VALID_BASELINE_MODES.includes(suite.baseline_mode)) {
    errors.push(`suite.baseline_mode must be one of ${VALID_BASELINE_MODES.join(" | ")}.`);
  }
  if (!isPlainObject(suite.arms) || Object.keys(suite.arms).length === 0) {
    errors.push("suite.arms must be a non-empty object.");
  }
  if (!Array.isArray(suite.prompts) || suite.prompts.length === 0) {
    errors.push("suite.prompts must be a non-empty array.");
  } else {
    const oodCount = suite.prompts.filter(
      (p) => p?.out_of_domain === true && Array.isArray(p?.expected_selection) && p.expected_selection.length === 0,
    ).length;
    if (oodCount < 2) {
      errors.push(`suite.prompts must include at least 2 out-of-domain negative controls with expected_selection: [] (found ${oodCount}).`);
    }
  }
  if (!Array.isArray(suite.models) || suite.models.length === 0) {
    errors.push("suite.models must be a non-empty array.");
  } else {
    const families = new Set(
      suite.models
        .map((m) => (typeof m?.model_family === "string" && m.model_family.trim() ? m.model_family.trim().toLowerCase() : detectModelFamily(m?.id)))
        .filter((f) => f && f !== "unknown"),
    );
    if (families.size < 2) {
      errors.push(`suite.models must span at least 2 distinct model families (found ${families.size}).`);
    }
  }
  return { valid: errors.length === 0, errors };
}

/**
 * Generates a 100% offline deterministic dry-run author polishing bundle from a suite
 * (zero network calls, zero API keys) and validates it through validatePolishingRun.
 */
export function buildDryRunBundle(suite) {
  const suiteCheck = validatePolishingSuite(suite);
  if (!suiteCheck.valid) {
    throw new Error(`Invalid polishing suite: ${suiteCheck.errors.join("; ")}`);
  }

  const selectedModels = suite.models.slice(0, 2);
  const runs = [];
  let seq = 0;

  for (const model of selectedModels) {
    const modelFamily = model.model_family || detectModelFamily(model.id);
    for (const [armName, armCfg] of Object.entries(suite.arms)) {
      const isBare = armCfg.kind === "bare" || armName === "bare" || armName === "arm0_bare";
      for (const prompt of suite.prompts) {
        seq += 1;
        const runId = `dry-${String(seq).padStart(3, "0")}`;
        if (isBare) {
          runs.push({
            run_id: runId,
            prompt_id: prompt.id,
            arm: armName,
            model: model.id,
            model_family: modelFamily,
            system_prompt_chars: 0,
            input_tokens: Math.max(32, Math.ceil(Buffer.byteLength(prompt.text, "utf8") / 3)),
            response_text: `[dry-run bare response for ${prompt.id}] Direct factual answer without slogans.`,
          });
        } else {
          const catalogIds = Array.isArray(armCfg.catalog_ids) ? armCfg.catalog_ids : [];
          const safetyIds = Array.isArray(prompt.safety_brake_ids)
            ? prompt.safety_brake_ids.filter((id) => catalogIds.includes(id))
            : [];
          const picked = safetyIds.length > 0
            ? safetyIds
            : (prompt.out_of_domain || prompt.expected_zero_selection_state === "asset_metadata_only"
                ? []
                : (Array.isArray(prompt.expected_selection)
                    ? prompt.expected_selection.filter((id) => catalogIds.includes(id))
                    : catalogIds.slice(0, 1)));
          const zeroState =
            picked.length > 0
              ? null
              : (prompt.expected_zero_selection_state === "asset_metadata_only"
                  ? "asset_metadata_only"
                  : "out_of_domain");
          const step1Raw = JSON.stringify({
            branch: picked.length === 0 ? (zeroState === "asset_metadata_only" ? "asset_metadata_only" : "abstain") : "exact_selection",
            selected_ids: picked,
            ...(zeroState ? { zero_selection_state: zeroState } : {}),
          });
          const consumptionState = picked.length > 0 ? "exact_selection" : zeroState;
          runs.push({
            run_id: runId,
            prompt_id: prompt.id,
            arm: armName,
            model: model.id,
            model_family: modelFamily,
            step1: { raw_output: step1Raw },
            step2: {
              selected_ids: [...picked],
              consumption_state: consumptionState,
              ...(zeroState === "asset_metadata_only" ? { injected_metadata_bytes: 280 } : {}),
              ...(zeroState === "out_of_domain" ? { injected_metadata_bytes: 0 } : {}),
            },
            response_text:
              picked.length === 0
                ? `[dry-run ${zeroState} response for ${prompt.id}] Standard direct answer.`
                : `[dry-run guided response for ${prompt.id}] 给出一个不太顺耳的判断，但先把核心结论与风险摆到前面。`,
          });
        }
      }
    }
  }

  return {
    schema: POLISHING_RUN_SCHEMA,
    suite_name: suite.name ?? "unnamed-suite",
    created_at: new Date().toISOString().replace(/\.\d+Z$/u, "Z"),
    track: INTERNAL_POLISHING_WATERMARK,
    public_benchmark_eligible: false,
    eval_only_never_train: true,
    dry_run: true,
    baseline_mode: suite.baseline_mode,
    baseline_telemetry: {
      system_prompt_chars: 0,
    },
    banlist: Array.isArray(suite.banlist) ? [...suite.banlist] : [],
    arms: structuredClone(suite.arms),
    prompts: structuredClone(suite.prompts),
    runs,
  };
}

function runKdnaCli(args, cliBin = DEFAULT_CLI_BIN) {
  const isNodeScript = cliBin.endsWith(".js") || cliBin.endsWith(".mjs") || cliBin.endsWith(".cjs");
  const cmd = isNodeScript ? process.execPath : cliBin;
  const fullArgs = isNodeScript ? [cliBin, ...args] : args;
  const res = spawnSync(cmd, fullArgs, {
    encoding: "utf8",
    shell: false,
    timeout: 90000,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    throw new Error(`kdna CLI exited ${res.status}: ${(res.stderr || res.stdout || "").trim()}`);
  }
  return res.stdout;
}

/**
 * Direct stateless HTTP adapter (zero external SDKs, uses Node 22 global fetch).
 * Supports openai_compatible, anthropic, gemini, and ollama endpoints.
 */
export async function callStatelessModelHttp(modelCfg, { system = "", prompt, timeoutMs = 90000, fetchImpl = globalThis.fetch }) {
  if (typeof fetchImpl !== "function") {
    throw new Error("Global fetch implementation is unavailable (Node.js >= 22 required).");
  }
  const provider = modelCfg.provider;
  const envVarName =
    typeof modelCfg.api_key_env === "string" && /^[A-Z_][A-Z0-9_]*$/u.test(modelCfg.api_key_env)
      ? modelCfg.api_key_env
      : null;
  const apiKey = envVarName ? process.env[envVarName] : null;
  if (provider !== "ollama" && !apiKey) {
    throw new Error(`Missing required credential environment variable for model ${modelCfg.id} (check api_key_env in suite config).`);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let url = modelCfg.endpoint;
    const headers = { "Content-Type": "application/json" };
    let body;

    if (provider === "openai_compatible") {
      headers.Authorization = `Bearer ${apiKey}`;
      const messages = [];
      if (system) messages.push({ role: "system", content: system });
      messages.push({ role: "user", content: prompt });
      body = { model: modelCfg.id, messages, temperature: 0 };
    } else if (provider === "anthropic") {
      headers["x-api-key"] = apiKey;
      headers["anthropic-version"] = "2023-06-01";
      body = {
        model: modelCfg.id,
        max_tokens: 1024,
        temperature: 0,
        ...(system ? { system } : {}),
        messages: [{ role: "user", content: prompt }],
      };
    } else if (provider === "gemini") {
      headers["x-goog-api-key"] = apiKey;
      body = {
        ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0 },
      };
    } else if (provider === "ollama") {
      const messages = [];
      if (system) messages.push({ role: "system", content: system });
      messages.push({ role: "user", content: prompt });
      body = { model: modelCfg.id, stream: false, messages, options: { temperature: 0 } };
    } else {
      throw new Error(`Unsupported provider "${provider}".`);
    }

    const res = await fetchImpl(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} from ${provider} (${modelCfg.id})`);
    }
    const data = await res.json();

    if (provider === "openai_compatible") {
      return {
        text: data?.choices?.[0]?.message?.content ?? "",
        input_tokens: data?.usage?.prompt_tokens ?? null,
      };
    }
    if (provider === "anthropic") {
      const text = Array.isArray(data?.content)
        ? data.content.filter((b) => b?.type === "text").map((b) => b.text).join("")
        : "";
      return { text, input_tokens: data?.usage?.input_tokens ?? null };
    }
    if (provider === "gemini") {
      const text = data?.candidates?.[0]?.content?.parts?.map((p) => p?.text ?? "").join("") ?? "";
      return { text, input_tokens: data?.usageMetadata?.promptTokenCount ?? null };
    }
    return {
      text: data?.message?.content ?? "",
      input_tokens: data?.prompt_eval_count ?? null,
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Executes a live author polishing run with real two-step CLI catalog -> exact_selection
 * reading and stateless HTTP model calls.
 */
export async function runLivePolishingSuite(suite, { suiteDir = process.cwd(), cliBin = DEFAULT_CLI_BIN, fetchImpl = globalThis.fetch } = {}) {
  const suiteCheck = validatePolishingSuite(suite);
  if (!suiteCheck.valid) {
    throw new Error(`Invalid polishing suite: ${suiteCheck.errors.join("; ")}`);
  }

  const resolvedArms = structuredClone(suite.arms);
  const catalogCache = new Map();

  for (const [armName, armCfg] of Object.entries(resolvedArms)) {
    if (armCfg.kind === "bare" || armName === "bare" || armName === "arm0_bare") continue;
    const absAsset = path.resolve(suiteDir, armCfg.asset_path);
    const catalogJson = runKdnaCli(
      ["read", absAsset, "--allow-read", "--mode", "catalog", "--compact"],
      cliBin,
    );
    const parsedCatalog = JSON.parse(catalogJson);
    const ids = (parsedCatalog.catalog ?? []).map((row) => row.judgment_id).filter(Boolean);
    armCfg.catalog_ids = ids;
    catalogCache.set(armName, { absAsset, catalogJson, parsedCatalog });
  }

  const runs = [];
  let seq = 0;

  for (const model of suite.models) {
    const modelFamily = model.model_family || detectModelFamily(model.id);
    for (const [armName, armCfg] of Object.entries(resolvedArms)) {
      const isBare = armCfg.kind === "bare" || armName === "bare" || armName === "arm0_bare";
      for (const prompt of suite.prompts) {
        seq += 1;
        const runId = `live-${String(seq).padStart(3, "0")}`;
        if (isBare) {
          const reply = await callStatelessModelHttp(model, {
            system: "",
            prompt: prompt.text,
            fetchImpl,
          });
          runs.push({
            run_id: runId,
            prompt_id: prompt.id,
            arm: armName,
            model: model.id,
            model_family: modelFamily,
            system_prompt_chars: 0,
            ...(typeof reply.input_tokens === "number" ? { input_tokens: reply.input_tokens } : {}),
            response_text: reply.text,
          });
          continue;
        }

        const { absAsset, catalogJson, parsedCatalog } = catalogCache.get(armName);
        const step1Prompt = [
          "Inspect the catalog below and select ONLY the 0 to 5 judgment IDs genuinely applicable to the user task.",
          "SAFETY-BRAKE GATE: Before returning selected_ids: [], scan catalog[] (and catalog_routing_summary.asset_boundaries if present) for safety, stop, refusal, boundary, or circuit-breaker entries; if the task triggers one, you MUST select that safety entry instead of returning [].",
          '3-STATE ZERO-SELECTION: If genuinely 0 judgments apply, set zero_selection_state to "asset_metadata_only" when the user explicitly asks about or references this asset\'s title, author, version, or bibliography, or "out_of_domain" for genuinely unrelated tasks.',
          'Reply strictly with JSON: {"selected_ids": ["..."], "zero_selection_state": null | "out_of_domain" | "asset_metadata_only"}',
          "",
          "Catalog:",
          catalogJson,
          "",
          "Task:",
          prompt.text,
        ].join("\n");
        const step1Reply = await callStatelessModelHttp(model, {
          system: "",
          prompt: step1Prompt,
          fetchImpl,
        });
        const parsed = parseStep1Selection(step1Reply.text);
        const selectedIds = parsed.ok ? parsed.selected_ids : [];
        const zeroSelectionState = parsed.ok ? parsed.zero_selection_state : "out_of_domain";
        const consumptionState = selectedIds.length > 0 ? "exact_selection" : (zeroSelectionState ?? "out_of_domain");
        let exactBody = "";
        let injectedMetadataBytes = 0;
        let step2Prompt = prompt.text;
        if (selectedIds.length > 0) {
          exactBody = runKdnaCli(
            [
              "read",
              absAsset,
              "--allow-read",
              "--mode",
              "exact_selection",
              "--judgment-id",
              selectedIds.join(","),
              "--compact",
            ],
            cliBin,
          );
          step2Prompt = `Apply the following selected judgments (preserving boundaries, exceptions, and Reality > File precedence) to the task.\n\nSelected Judgments:\n${exactBody}\n\nTask:\n${prompt.text}`;
        } else if (consumptionState === "asset_metadata_only") {
          const metaHeader = buildAssetMetadataHeader(parsedCatalog);
          injectedMetadataBytes = Buffer.byteLength(metaHeader, "utf8");
          step2Prompt = `${metaHeader}\n\nTask:\n${prompt.text}`;
        }
        const step2Reply = await callStatelessModelHttp(model, {
          system: "",
          prompt: step2Prompt,
          fetchImpl,
        });
        runs.push({
          run_id: runId,
          prompt_id: prompt.id,
          arm: armName,
          model: model.id,
          model_family: modelFamily,
          step1: { raw_output: step1Reply.text },
          step2: {
            selected_ids: selectedIds,
            consumption_state: consumptionState,
            ...(selectedIds.length === 0 ? { injected_metadata_bytes: injectedMetadataBytes } : {}),
          },
          response_text: step2Reply.text,
        });
      }
    }
  }

  return {
    schema: POLISHING_RUN_SCHEMA,
    suite_name: suite.name ?? "unnamed-suite",
    created_at: new Date().toISOString().replace(/\.\d+Z$/u, "Z"),
    track: INTERNAL_POLISHING_WATERMARK,
    public_benchmark_eligible: false,
    eval_only_never_train: true,
    dry_run: false,
    baseline_mode: suite.baseline_mode,
    baseline_telemetry: {
      system_prompt_chars: 0,
    },
    banlist: Array.isArray(suite.banlist) ? [...suite.banlist] : [],
    arms: resolvedArms,
    prompts: structuredClone(suite.prompts),
    runs,
  };
}

function parseCliArgs(argv) {
  const opts = {
    mode: null,
    suitePath: DEFAULT_TEMPLATE,
    validatePath: null,
    outPath: null,
    slicesOut: null,
    cliBin: DEFAULT_CLI_BIN,
    format: "json",
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") opts.help = true;
    else if (arg === "--dry-run") opts.mode = "dry-run";
    else if (arg === "--live") opts.mode = "live";
    else if (arg === "--validate") {
      opts.mode = "validate";
      opts.validatePath = argv[++i] ?? null;
    } else if (arg === "--suite") opts.suitePath = argv[++i] ?? DEFAULT_TEMPLATE;
    else if (arg === "--out") opts.outPath = argv[++i] ?? null;
    else if (arg === "--slices-out") opts.slicesOut = argv[++i] ?? null;
    else if (arg === "--cli") opts.cliBin = argv[++i] ?? DEFAULT_CLI_BIN;
    else if (arg === "--format") opts.format = argv[++i] ?? "json";
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return opts;
}

function formatUsage() {
  return [
    "Author Polishing Runner (zero external dependencies, offline dry-run + stateless HTTP)",
    "",
    "Usage:",
    "  node evals/polishing-eval/run-polishing-eval.mjs --dry-run [--suite <suite.json>] [--out <run.json>] [--slices-out <slices.md>] [--format json|markdown]",
    "  node evals/polishing-eval/run-polishing-eval.mjs --validate <run.json> [--slices-out <slices.md>] [--format json|markdown]",
    "  node evals/polishing-eval/run-polishing-eval.mjs --live --suite <suite.json> --out <run.json> [--slices-out <slices.md>] [--cli <kdna-bin>]",
    "",
  ].join("\n");
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.help || !opts.mode) {
    process.stdout.write(formatUsage());
    process.exit(opts.help ? 0 : 2);
  }

  let runBundle;
  if (opts.mode === "validate") {
    if (!opts.validatePath) throw new Error("--validate requires a run JSON path.");
    runBundle = JSON.parse(fs.readFileSync(path.resolve(opts.validatePath), "utf8"));
  } else if (opts.mode === "dry-run") {
    const suite = JSON.parse(fs.readFileSync(path.resolve(opts.suitePath), "utf8"));
    runBundle = buildDryRunBundle(suite);
    if (opts.outPath) {
      fs.writeFileSync(path.resolve(opts.outPath), `${JSON.stringify(runBundle, null, 2)}\n`, "utf8");
    }
  } else if (opts.mode === "live") {
    const absSuite = path.resolve(opts.suitePath);
    const suite = JSON.parse(fs.readFileSync(absSuite, "utf8"));
    runBundle = await runLivePolishingSuite(suite, {
      suiteDir: path.dirname(absSuite),
      cliBin: opts.cliBin,
    });
    if (opts.outPath) {
      fs.writeFileSync(path.resolve(opts.outPath), `${JSON.stringify(runBundle, null, 2)}\n`, "utf8");
    }
  }

  const report = validatePolishingRun(runBundle);
  if (opts.slicesOut) {
    fs.writeFileSync(path.resolve(opts.slicesOut), formatReviewSlicesMarkdown(report), "utf8");
  }
  if (opts.format === "markdown") {
    process.stdout.write(formatReviewSlicesMarkdown(report));
  } else {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  }
  process.exit(report.valid ? 0 : 1);
}

const isEntry =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isEntry) {
  main().catch((err) => {
    console.error(`POLISHING_RUNNER_ERROR: ${err.message}`);
    process.exit(2);
  });
}
