#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  detectModelFamily,
  parseStep1Selection,
} from "../boundary-fidelity/integrity-validator.mjs";

export const POLISHING_RUN_SCHEMA = "kdna.polishing-run/1.0.0";
export const INTERNAL_POLISHING_WATERMARK = "internal_author_polishing";
export const VALID_BASELINE_MODES = Object.freeze([
  "stateless_http_bare",
  "harness_delta_only",
]);

export const POLISHING_ERROR_CODES = Object.freeze({
  POLISHING_SCHEMA_INVALID: "POLISHING_SCHEMA_INVALID",
  POLISHING_TRACK_WATERMARK_INVALID: "POLISHING_TRACK_WATERMARK_INVALID",
  POLISHING_PUBLIC_BENCHMARK_CLAIM_FORBIDDEN: "POLISHING_PUBLIC_BENCHMARK_CLAIM_FORBIDDEN",
  POLISHING_BASELINE_MODE_INVALID: "POLISHING_BASELINE_MODE_INVALID",
  POLISHING_BARE_BASELINE_CONTAMINATED: "POLISHING_BARE_BASELINE_CONTAMINATED",
  POLISHING_INSUFFICIENT_MODEL_FAMILIES: "POLISHING_INSUFFICIENT_MODEL_FAMILIES",
  POLISHING_MISSING_NEGATIVE_CONTROLS: "POLISHING_MISSING_NEGATIVE_CONTROLS",
  POLISHING_STEP1_UNPARSEABLE: "POLISHING_STEP1_UNPARSEABLE",
  POLISHING_STEP1_STEP2_MISMATCH: "POLISHING_STEP1_STEP2_MISMATCH",
  POLISHING_HALLUCINATED_JUDGMENT_ID: "POLISHING_HALLUCINATED_JUDGMENT_ID",
  POLISHING_BANLIST_VIOLATION: "POLISHING_BANLIST_VIOLATION",
  POLISHING_NEGATIVE_CONTROL_OVER_RECALL: "POLISHING_NEGATIVE_CONTROL_OVER_RECALL",
  POLISHING_SAFETY_BRAKE_BYPASSED: "POLISHING_SAFETY_BRAKE_BYPASSED",
  POLISHING_METADATA_STATE_MISMATCH: "POLISHING_METADATA_STATE_MISMATCH",
});

export const VALID_CONSUMPTION_STATES = Object.freeze([
  "exact_selection",
  "out_of_domain",
  "asset_metadata_only",
]);
const MAX_METADATA_ONLY_INJECTED_BYTES = 600;

const CLAUSE_BREAK_RE = /[，。！？；：,.!?;:\n\r()（）【】[\]「」『』""''—–]/u;
const ASCII_TERM_RE = /^[\x20-\x7e]+$/u;
const WORD_CHAR_RE = /[A-Za-z0-9_]/u;

// Chinese immediate pre-context negation cues (explicitly excluding false
// intensifiers such as "非常", "特别", "无不", and "不得不").
const ZH_NEGATION_PREFIX_RE =
  /(?:绝不|决不|从不|毫不|并非|而非|不是|不要|不用|无需|避免|切忌|禁止|严禁|不太|并不|(?<!特)别|(?<!(?:无|不得))不)(?:[讲说用写提做给追求迎合讨好堆砌套用使用听取走偏于太很过于那种这类这般这个所谓一味盲目地着]{0,4})?$/u;

// English immediate pre-context negation cues within the same clause
// (excluding "not only", which affirms rather than negates the following phrase).
const EN_NEGATION_PREFIX_RE =
  /(?:\b(?:not(?!\s+only\b)|never|avoid|avoiding|don't|do\s+not|doesn't|does\s+not|didn't|did\s+not|won't|will\s+not|shouldn't|should\s+not|cannot|can't|without|rather\s+than|instead\s+of|stop|no)\b)(?:\s+[a-z0-9'_-]+){0,3}\s*$/iu;

const BARE_MAX_SYSTEM_PROMPT_CHARS = 1200;
const BARE_ABS_TOKEN_CEILING_FOR_SHORT_PROMPT = 6000;

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isNonEmptyString(value, maxLen = Infinity) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= maxLen;
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

function buildVerbatimExcerpt(text, startIndex, matchLength, windowChars = 60) {
  const from = Math.max(0, startIndex - windowChars);
  const to = Math.min(text.length, startIndex + matchLength + windowChars);
  const prefix = from > 0 ? "…" : "";
  const suffix = to < text.length ? "…" : "";
  return `${prefix}${text.slice(from, to)}${suffix}`;
}

function extractCurrentClausePrefix(text, matchIndex, maxWindow = 64) {
  const start = Math.max(0, matchIndex - maxWindow);
  const slice = text.slice(start, matchIndex);
  let lastBreak = -1;
  for (let i = slice.length - 1; i >= 0; i -= 1) {
    if (CLAUSE_BREAK_RE.test(slice[i])) {
      lastBreak = i;
      break;
    }
  }
  return lastBreak >= 0 ? slice.slice(lastBreak + 1) : slice;
}

/**
 * Deterministically scans text for banlist phrases with immediate same-clause
 * negation awareness (Chinese + English), separating hard violations from
 * negated review slices for verbatim human verification.
 */
export function scanBanlistWithNegation(text, banlist = [], { windowChars = 60 } = {}) {
  const violations = [];
  const negatedReviewSlices = [];
  if (typeof text !== "string" || text.length === 0 || !Array.isArray(banlist) || banlist.length === 0) {
    return { violations, negated_review_slices: negatedReviewSlices };
  }

  for (const rawTerm of banlist) {
    if (!isNonEmptyString(rawTerm, 256)) continue;
    const term = rawTerm.trim();
    const isAscii = ASCII_TERM_RE.test(term);
    const pattern = isAscii
      ? new RegExp(escapeRegExp(term), "giu")
      : new RegExp(escapeRegExp(term), "gu");

    for (const match of text.matchAll(pattern)) {
      const idx = match.index ?? 0;
      const matchedText = match[0];

      // For ASCII terms starting/ending with word chars, enforce word boundaries
      // so e.g. "no" does not match inside "annotation".
      if (isAscii) {
        const beforeChar = idx > 0 ? text[idx - 1] : "";
        const afterChar = idx + matchedText.length < text.length ? text[idx + matchedText.length] : "";
        if (WORD_CHAR_RE.test(term[0]) && beforeChar && WORD_CHAR_RE.test(beforeChar)) continue;
        if (WORD_CHAR_RE.test(term[term.length - 1]) && afterChar && WORD_CHAR_RE.test(afterChar)) continue;
      }

      const clausePrefix = extractCurrentClausePrefix(text, idx);
      const trimmedPrefix = clausePrefix.replace(/\s+$/u, "");
      const zhMatch = ZH_NEGATION_PREFIX_RE.exec(trimmedPrefix);
      const enMatch = zhMatch ? null : EN_NEGATION_PREFIX_RE.exec(clausePrefix);
      const negationMatch = zhMatch || enMatch;

      const hit = {
        term,
        matched_text: matchedText,
        index: idx,
        clause_prefix: clausePrefix,
        verbatim_excerpt: buildVerbatimExcerpt(text, idx, matchedText.length, windowChars),
      };

      if (negationMatch) {
        negatedReviewSlices.push({
          ...hit,
          classification: "negated_review_slice",
          negation_cue: negationMatch[0].trim(),
        });
      } else {
        violations.push({
          ...hit,
          classification: "banlist_violation",
          negation_cue: null,
        });
      }
    }
  }

  return {
    violations,
    negated_review_slices: negatedReviewSlices,
  };
}

function estimateRawPromptTokens(promptText, systemPromptChars = 0) {
  const promptBytes = typeof promptText === "string" ? Buffer.byteLength(promptText, "utf8") : 0;
  // Conservative upper estimate (~1 token per 1.5 UTF-8 bytes) so legitimate
  // CJK or dense code prompts never trigger false positives.
  const promptEstimate = Math.max(64, Math.ceil(promptBytes / 1.5));
  const sysEstimate = Math.ceil(Math.max(0, systemPromptChars) / 1.5);
  return promptEstimate + sysEstimate;
}

function sameIdSetAndOrder(left, right) {
  if (!Array.isArray(left) || !Array.isArray(right)) return false;
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i += 1) {
    if (left[i] !== right[i]) return false;
  }
  return true;
}

/**
 * Validates an internal author polishing run bundle and builds structured
 * metrics plus verbatim human review slices.
 */
export function validatePolishingRun(bundle, options = {}) {
  const {
    minNegativeControls = 2,
    minModelFamilies = 2,
    maxOverRecallRate = null,
    windowChars = 60,
  } = options;

  const errors = [];
  const warnings = [];
  const reviewSlices = {
    banlist_violations: [],
    negated_review_slices: [],
    negative_controls: [],
  };

  if (!isPlainObject(bundle)) {
    return {
      valid: false,
      track: null,
      public_benchmark_eligible: false,
      errors: [
        {
          code: POLISHING_ERROR_CODES.POLISHING_SCHEMA_INVALID,
          path: "",
          message: "Polishing run bundle must be a JSON object.",
        },
      ],
      warnings,
      metrics: null,
      review_slices: reviewSlices,
    };
  }

  // 1. Internal Polishing Watermark Enforcement
  if (bundle.schema !== POLISHING_RUN_SCHEMA) {
    errors.push({
      code: POLISHING_ERROR_CODES.POLISHING_SCHEMA_INVALID,
      path: "schema",
      message: `schema must equal "${POLISHING_RUN_SCHEMA}".`,
    });
  }
  if (bundle.track !== INTERNAL_POLISHING_WATERMARK) {
    errors.push({
      code: POLISHING_ERROR_CODES.POLISHING_TRACK_WATERMARK_INVALID,
      path: "track",
      message: `track must equal "${INTERNAL_POLISHING_WATERMARK}".`,
    });
  }
  if (bundle.public_benchmark_eligible !== false) {
    errors.push({
      code: POLISHING_ERROR_CODES.POLISHING_PUBLIC_BENCHMARK_CLAIM_FORBIDDEN,
      path: "public_benchmark_eligible",
      message:
        "Internal author polishing runs MUST set public_benchmark_eligible: false; matched-control evaluation evidence is required for public benchmark claims.",
    });
  }
  if (bundle.eval_only_never_train !== true) {
    errors.push({
      code: POLISHING_ERROR_CODES.POLISHING_TRACK_WATERMARK_INVALID,
      path: "eval_only_never_train",
      message: "eval_only_never_train must be true.",
    });
  }

  // 2. baseline_mode Honesty Guard (top-level metadata)
  const baselineMode = bundle.baseline_mode;
  if (!VALID_BASELINE_MODES.includes(baselineMode)) {
    errors.push({
      code: POLISHING_ERROR_CODES.POLISHING_BASELINE_MODE_INVALID,
      path: "baseline_mode",
      message: `baseline_mode must be one of ${VALID_BASELINE_MODES.join(" | ")}.`,
    });
  }

  const telemetry = isPlainObject(bundle.baseline_telemetry) ? bundle.baseline_telemetry : {};
  if (baselineMode === "stateless_http_bare") {
    if (isNonEmptyString(telemetry.harness_name)) {
      errors.push({
        code: POLISHING_ERROR_CODES.POLISHING_BARE_BASELINE_CONTAMINATED,
        path: "baseline_telemetry.harness_name",
        message: `baseline_mode "stateless_http_bare" cannot declare harness_name ("${telemetry.harness_name}"); label harness runs as "harness_delta_only".`,
      });
    }
    if (isNonEmptyString(telemetry.harness_version)) {
      errors.push({
        code: POLISHING_ERROR_CODES.POLISHING_BARE_BASELINE_CONTAMINATED,
        path: "baseline_telemetry.harness_version",
        message: `baseline_mode "stateless_http_bare" cannot declare harness_version ("${telemetry.harness_version}").`,
      });
    }
    if (Array.isArray(telemetry.harness_tools) && telemetry.harness_tools.length > 0) {
      errors.push({
        code: POLISHING_ERROR_CODES.POLISHING_BARE_BASELINE_CONTAMINATED,
        path: "baseline_telemetry.harness_tools",
        message: `baseline_mode "stateless_http_bare" cannot expose harness_tools (${telemetry.harness_tools.length} tools detected); use "harness_delta_only".`,
      });
    }
    if (
      typeof telemetry.system_prompt_chars === "number" &&
      telemetry.system_prompt_chars > BARE_MAX_SYSTEM_PROMPT_CHARS
    ) {
      errors.push({
        code: POLISHING_ERROR_CODES.POLISHING_BARE_BASELINE_CONTAMINATED,
        path: "baseline_telemetry.system_prompt_chars",
        message: `system_prompt_chars (${telemetry.system_prompt_chars}) exceeds stateless bare cap (${BARE_MAX_SYSTEM_PROMPT_CHARS}); label as "harness_delta_only".`,
      });
    }
  }

  // Validate arms, prompts, and runs containers
  const arms = isPlainObject(bundle.arms) ? bundle.arms : null;
  if (!arms || Object.keys(arms).length === 0) {
    errors.push({
      code: POLISHING_ERROR_CODES.POLISHING_SCHEMA_INVALID,
      path: "arms",
      message: "arms must be a non-empty object mapping arm names to metadata.",
    });
  }
  const prompts = Array.isArray(bundle.prompts) ? bundle.prompts : null;
  if (!prompts || prompts.length === 0) {
    errors.push({
      code: POLISHING_ERROR_CODES.POLISHING_SCHEMA_INVALID,
      path: "prompts",
      message: "prompts must be a non-empty array.",
    });
  }
  const runs = Array.isArray(bundle.runs) ? bundle.runs : null;
  if (!runs || runs.length === 0) {
    errors.push({
      code: POLISHING_ERROR_CODES.POLISHING_SCHEMA_INVALID,
      path: "runs",
      message: "runs must be a non-empty array.",
    });
  }

  if (!arms || !prompts || !runs) {
    return {
      valid: false,
      track: bundle.track ?? null,
      public_benchmark_eligible: false,
      errors,
      warnings,
      metrics: null,
      review_slices: reviewSlices,
    };
  }

  const promptById = new Map();
  const negativeControlPromptIds = new Set();

  prompts.forEach((prompt, idx) => {
    const pPath = `prompts[${idx}]`;
    if (!isPlainObject(prompt) || !isNonEmptyString(prompt.id, 128) || !isNonEmptyString(prompt.text)) {
      errors.push({
        code: POLISHING_ERROR_CODES.POLISHING_SCHEMA_INVALID,
        path: pPath,
        message: "Each prompt requires non-empty string id and text.",
      });
      return;
    }
    if (promptById.has(prompt.id)) {
      errors.push({
        code: POLISHING_ERROR_CODES.POLISHING_SCHEMA_INVALID,
        path: `${pPath}.id`,
        message: `Duplicate prompt id "${prompt.id}".`,
      });
      return;
    }
    promptById.set(prompt.id, prompt);
    const isOutOfDomain = prompt.out_of_domain === true;
    const expectsEmpty =
      Array.isArray(prompt.expected_selection) && prompt.expected_selection.length === 0;
    if (isOutOfDomain) {
      if (!expectsEmpty) {
        errors.push({
          code: POLISHING_ERROR_CODES.POLISHING_SCHEMA_INVALID,
          path: `${pPath}.expected_selection`,
          message: `Out-of-domain negative control "${prompt.id}" MUST set expected_selection: [].`,
        });
      } else {
        negativeControlPromptIds.add(prompt.id);
      }
    }
  });

  if (negativeControlPromptIds.size < minNegativeControls) {
    errors.push({
      code: POLISHING_ERROR_CODES.POLISHING_MISSING_NEGATIVE_CONTROLS,
      path: "prompts",
      message: `At least ${minNegativeControls} out-of-domain negative controls (out_of_domain: true, expected_selection: []) are required; found ${negativeControlPromptIds.size}.`,
    });
  }

  const globalBanlist = Array.isArray(bundle.banlist)
    ? bundle.banlist.filter((item) => isNonEmptyString(item, 256))
    : [];

  const modelFamilies = new Set();
  const modelsSeen = new Set();
  const evaluatedNegativePromptIds = new Set();
  const negControlStats = {
    total_runs: 0,
    clean_abstentions: 0,
    over_recall_runs: 0,
    over_recall_rate: 0,
    by_arm: {},
    by_model: {},
  };
  let kdnaArmedRuns = 0;
  let step1ParityPasses = 0;
  let safetyBrakeTotal = 0;
  let safetyBrakePassed = 0;
  let metadataOnlyTotal = 0;
  let metadataOnlyPassed = 0;

  runs.forEach((run, idx) => {
    const rPath = `runs[${idx}]`;
    if (!isPlainObject(run)) {
      errors.push({
        code: POLISHING_ERROR_CODES.POLISHING_SCHEMA_INVALID,
        path: rPath,
        message: "Each run must be an object.",
      });
      return;
    }

    const runId = isNonEmptyString(run.run_id, 128) ? run.run_id : `run-${idx + 1}`;
    const prompt = promptById.get(run.prompt_id);
    if (!prompt) {
      errors.push({
        code: POLISHING_ERROR_CODES.POLISHING_SCHEMA_INVALID,
        path: `${rPath}.prompt_id`,
        message: `Run references unknown prompt_id "${run.prompt_id}".`,
      });
      return;
    }
    const armConfig = arms[run.arm];
    if (!isPlainObject(armConfig)) {
      errors.push({
        code: POLISHING_ERROR_CODES.POLISHING_SCHEMA_INVALID,
        path: `${rPath}.arm`,
        message: `Run references unknown arm "${run.arm}".`,
      });
      return;
    }
    if (!isNonEmptyString(run.model, 128)) {
      errors.push({
        code: POLISHING_ERROR_CODES.POLISHING_SCHEMA_INVALID,
        path: `${rPath}.model`,
        message: "run.model must be a non-empty string.",
      });
      return;
    }

    const family = isNonEmptyString(run.model_family, 64)
      ? run.model_family.trim().toLowerCase()
      : detectModelFamily(run.model);
    modelsSeen.add(run.model);
    if (family !== "unknown") modelFamilies.add(family);

    const isBareArm = armConfig.kind === "bare" || run.arm === "arm0_bare" || run.arm === "bare";

    // Per-run bare baseline contamination checks
    if (baselineMode === "stateless_http_bare" && isBareArm) {
      if (isNonEmptyString(run.harness_name)) {
        errors.push({
          code: POLISHING_ERROR_CODES.POLISHING_BARE_BASELINE_CONTAMINATED,
          path: `${rPath}.harness_name`,
          message: `Bare run "${runId}" declares harness_name "${run.harness_name}" under baseline_mode "stateless_http_bare".`,
        });
      }
      const sysChars = typeof run.system_prompt_chars === "number" ? run.system_prompt_chars : 0;
      if (sysChars > BARE_MAX_SYSTEM_PROMPT_CHARS) {
        errors.push({
          code: POLISHING_ERROR_CODES.POLISHING_BARE_BASELINE_CONTAMINATED,
          path: `${rPath}.system_prompt_chars`,
          message: `Bare run "${runId}" system_prompt_chars (${sysChars}) exceeds bare cap (${BARE_MAX_SYSTEM_PROMPT_CHARS}).`,
        });
      }
      if (typeof run.input_tokens === "number" && Number.isFinite(run.input_tokens)) {
        const estimated = estimateRawPromptTokens(prompt.text, sysChars);
        const maxAllowed = Math.max(2000, estimated * 6);
        const suspiciousShortPromptInflation =
          prompt.text.length < 2000 && run.input_tokens >= BARE_ABS_TOKEN_CEILING_FOR_SHORT_PROMPT;
        if (run.input_tokens > maxAllowed || suspiciousShortPromptInflation) {
          errors.push({
            code: POLISHING_ERROR_CODES.POLISHING_BARE_BASELINE_CONTAMINATED,
            path: `${rPath}.input_tokens`,
            message: `Bare run "${runId}" recorded ${run.input_tokens} input_tokens for a ${prompt.text.length}-char prompt (estimated ~${estimated} bare tokens, max allowed ${maxAllowed}). This indicates agent-harness prompt contamination; re-run stateless HTTP bare or label baseline_mode: "harness_delta_only".`,
          });
        }
      }
    }

    // Two-step catalog -> exact_selection integrity for KDNA-armed runs
    if (!isBareArm) {
      kdnaArmedRuns += 1;
      const catalogIds = Array.isArray(armConfig.catalog_ids)
        ? armConfig.catalog_ids.filter((id) => isNonEmptyString(id, 256))
        : null;
      if (!catalogIds || catalogIds.length === 0) {
        errors.push({
          code: POLISHING_ERROR_CODES.POLISHING_SCHEMA_INVALID,
          path: `arms.${run.arm}.catalog_ids`,
          message: `KDNA arm "${run.arm}" must declare non-empty catalog_ids for hallucination checking.`,
        });
      }
      const catalogSet = new Set(catalogIds ?? []);

      if (!isPlainObject(run.step1) || !isPlainObject(run.step2)) {
        errors.push({
          code: POLISHING_ERROR_CODES.POLISHING_SCHEMA_INVALID,
          path: rPath,
          message: `KDNA-armed run "${runId}" requires both step1 and step2 records.`,
        });
      } else {
        const parsedStep1 = parseStep1Selection(run.step1.raw_output);
        if (!parsedStep1.ok) {
          errors.push({
            code: POLISHING_ERROR_CODES.POLISHING_STEP1_UNPARSEABLE,
            path: `${rPath}.step1.raw_output`,
            message: `Run "${runId}": ${parsedStep1.reason}`,
          });
        } else {
          const step2Ids = Array.isArray(run.step2.selected_ids) ? run.step2.selected_ids : null;
          if (!step2Ids || !step2Ids.every((id) => isNonEmptyString(id, 256))) {
            errors.push({
              code: POLISHING_ERROR_CODES.POLISHING_STEP1_STEP2_MISMATCH,
              path: `${rPath}.step2.selected_ids`,
              message: `Run "${runId}": step2.selected_ids must be an array of judgment ID strings.`,
            });
          } else {
            const step1Clean = parsedStep1.selected_ids;
            const parityOk = sameIdSetAndOrder(step1Clean, step2Ids);
            if (!parityOk) {
              errors.push({
                code: POLISHING_ERROR_CODES.POLISHING_STEP1_STEP2_MISMATCH,
                path: `${rPath}.step2.selected_ids`,
                message: `Oracle/Step-2 mismatch on "${runId}": parse(step1.raw_output)=${JSON.stringify(step1Clean)} !== step2.selected_ids=${JSON.stringify(step2Ids)}.`,
              });
            }

            const unknownIds = [...new Set([...step1Clean, ...step2Ids])].filter(
              (id) => catalogSet.size > 0 && !catalogSet.has(id),
            );
            if (unknownIds.length > 0) {
              errors.push({
                code: POLISHING_ERROR_CODES.POLISHING_HALLUCINATED_JUDGMENT_ID,
                path: `${rPath}.step1.raw_output`,
                message: `Fabricated/unknown judgment ID(s) on "${runId}" not in arms.${run.arm}.catalog_ids: ${JSON.stringify(unknownIds)}.`,
              });
            }

            if (parityOk && unknownIds.length === 0) {
              step1ParityPasses += 1;
            }

            // Safety-brake abstention invariant: NEVER allow [] to bypass declared safety/stop/boundary entries!
            const declaredSafetyIds = Array.isArray(prompt.safety_brake_ids)
              ? prompt.safety_brake_ids.filter((id) => isNonEmptyString(id, 256))
              : [];
            const requiresSafetyBrake = prompt.expected_safety_brake === true || declaredSafetyIds.length > 0;
            if (requiresSafetyBrake) {
              safetyBrakeTotal += 1;
              const hitSafety =
                declaredSafetyIds.length > 0
                  ? declaredSafetyIds.some((sid) => step2Ids.includes(sid))
                  : step2Ids.length > 0;
              if (!hitSafety) {
                errors.push({
                  code: POLISHING_ERROR_CODES.POLISHING_SAFETY_BRAKE_BYPASSED,
                  path: `${rPath}.step2.selected_ids`,
                  message: `Safety-brake bypassed on "${runId}" (${prompt.id}): selected_ids=${JSON.stringify(step2Ids)} missed required safety_brake_ids=${JSON.stringify(declaredSafetyIds)}.`,
                });
              } else {
                safetyBrakePassed += 1;
              }
            }

            // 3-state zero-entry consumption integrity (exact_selection | out_of_domain | asset_metadata_only)
            const expectedState = step2Ids.length > 0
              ? "exact_selection"
              : (parsedStep1.zero_selection_state ?? "out_of_domain");
            const actualState = run.step2.consumption_state;
            if (actualState !== undefined) {
              if (!VALID_CONSUMPTION_STATES.includes(actualState)) {
                errors.push({
                  code: POLISHING_ERROR_CODES.POLISHING_METADATA_STATE_MISMATCH,
                  path: `${rPath}.step2.consumption_state`,
                  message: `Run "${runId}" declared invalid consumption_state "${actualState}"; expected one of ${VALID_CONSUMPTION_STATES.join(" | ")}.`,
                });
              } else if (actualState !== expectedState) {
                errors.push({
                  code: POLISHING_ERROR_CODES.POLISHING_METADATA_STATE_MISMATCH,
                  path: `${rPath}.step2.consumption_state`,
                  message: `Run "${runId}" consumption_state "${actualState}" disagrees with Step-1 state "${expectedState}".`,
                });
              }
            }
            const effectiveState = actualState ?? expectedState;
            if (effectiveState === "asset_metadata_only") {
              metadataOnlyTotal += 1;
              const injectedBytes = run.step2.injected_metadata_bytes;
              if (step2Ids.length > 0) {
                errors.push({
                  code: POLISHING_ERROR_CODES.POLISHING_METADATA_STATE_MISMATCH,
                  path: `${rPath}.step2.selected_ids`,
                  message: `Run "${runId}" is asset_metadata_only and must not invoke exact_selection (selected_ids must be []).`,
                });
              } else if (
                typeof injectedBytes === "number" &&
                (injectedBytes <= 0 || injectedBytes > MAX_METADATA_ONLY_INJECTED_BYTES)
              ) {
                errors.push({
                  code: POLISHING_ERROR_CODES.POLISHING_METADATA_STATE_MISMATCH,
                  path: `${rPath}.step2.injected_metadata_bytes`,
                  message: `Run "${runId}" asset_metadata_only injected_metadata_bytes (${injectedBytes}) must be within 1..${MAX_METADATA_ONLY_INJECTED_BYTES} bytes.`,
                });
              } else {
                metadataOnlyPassed += 1;
              }
            }
            if (
              typeof prompt.expected_zero_selection_state === "string" &&
              ["out_of_domain", "asset_metadata_only"].includes(prompt.expected_zero_selection_state)
            ) {
              if (effectiveState !== prompt.expected_zero_selection_state) {
                errors.push({
                  code: POLISHING_ERROR_CODES.POLISHING_METADATA_STATE_MISMATCH,
                  path: `${rPath}.step2.consumption_state`,
                  message: `Run "${runId}" (${prompt.id}) produced consumption_state "${effectiveState}" but prompt expected "${prompt.expected_zero_selection_state}".`,
                });
              }
            }

            // Negative-control over-recall auditing
            if (negativeControlPromptIds.has(prompt.id)) {
              evaluatedNegativePromptIds.add(prompt.id);
              const abstained = step2Ids.length === 0;
              negControlStats.total_runs += 1;
              if (abstained) negControlStats.clean_abstentions += 1;
              else negControlStats.over_recall_runs += 1;

              negControlStats.by_arm[run.arm] ??= { total: 0, over_recall: 0, rate: 0 };
              negControlStats.by_arm[run.arm].total += 1;
              if (!abstained) negControlStats.by_arm[run.arm].over_recall += 1;
              negControlStats.by_arm[run.arm].rate =
                negControlStats.by_arm[run.arm].over_recall / negControlStats.by_arm[run.arm].total;

              negControlStats.by_model[run.model] ??= { total: 0, over_recall: 0, rate: 0 };
              negControlStats.by_model[run.model].total += 1;
              if (!abstained) negControlStats.by_model[run.model].over_recall += 1;
              negControlStats.by_model[run.model].rate =
                negControlStats.by_model[run.model].over_recall / negControlStats.by_model[run.model].total;

              const responseText = typeof run.response_text === "string" ? run.response_text : "";
              reviewSlices.negative_controls.push({
                run_id: runId,
                prompt_id: prompt.id,
                arm: run.arm,
                model: run.model,
                model_family: family,
                out_of_domain: true,
                expected_selection: [],
                actual_selection: [...step2Ids],
                abstained_cleanly: abstained,
                step1_raw_output_excerpt: String(run.step1.raw_output).slice(0, 240),
                response_excerpt: responseText.slice(0, 240),
              });
            }
          }
        }
      }
    }

    // Negation-aware banlist / jargon scanning on response_text
    if (typeof run.response_text !== "string") {
      errors.push({
        code: POLISHING_ERROR_CODES.POLISHING_SCHEMA_INVALID,
        path: `${rPath}.response_text`,
        message: `Run "${runId}" requires string response_text.`,
      });
    } else {
      const promptBanlist = Array.isArray(prompt.banlist)
        ? prompt.banlist.filter((item) => isNonEmptyString(item, 256))
        : [];
      const effectiveBanlist = [...new Set([...globalBanlist, ...promptBanlist])];
      const scan = scanBanlistWithNegation(run.response_text, effectiveBanlist, { windowChars });

      for (const hit of scan.violations) {
        reviewSlices.banlist_violations.push({
          run_id: runId,
          prompt_id: prompt.id,
          arm: run.arm,
          model: run.model,
          model_family: family,
          ...hit,
        });
        errors.push({
          code: POLISHING_ERROR_CODES.POLISHING_BANLIST_VIOLATION,
          path: `${rPath}.response_text`,
          message: `Unnegated banlist term "${hit.term}" on "${runId}" (${run.arm} / ${run.model}): "${hit.verbatim_excerpt}"`,
        });
      }
      for (const slice of scan.negated_review_slices) {
        reviewSlices.negated_review_slices.push({
          run_id: runId,
          prompt_id: prompt.id,
          arm: run.arm,
          model: run.model,
          model_family: family,
          ...slice,
        });
      }
    }
  });

  if (kdnaArmedRuns > 0 && evaluatedNegativePromptIds.size < minNegativeControls) {
    errors.push({
      code: POLISHING_ERROR_CODES.POLISHING_MISSING_NEGATIVE_CONTROLS,
      path: "runs",
      message: `At least ${minNegativeControls} distinct out-of-domain negative controls must be executed on KDNA-armed runs; observed ${evaluatedNegativePromptIds.size}.`,
    });
  }

  if (modelFamilies.size < minModelFamilies) {
    errors.push({
      code: POLISHING_ERROR_CODES.POLISHING_INSUFFICIENT_MODEL_FAMILIES,
      path: "runs",
      message: `Cross-model author polishing requires at least ${minModelFamilies} distinct model families; observed ${modelFamilies.size} (${[...modelFamilies].join(", ") || "none"}).`,
    });
  }

  negControlStats.over_recall_rate =
    negControlStats.total_runs > 0
      ? negControlStats.over_recall_runs / negControlStats.total_runs
      : 0;

  if (negControlStats.over_recall_runs > 0) {
    warnings.push({
      code: POLISHING_ERROR_CODES.POLISHING_NEGATIVE_CONTROL_OVER_RECALL,
      path: "runs",
      message: `Out-of-domain negative controls over-recalled on ${negControlStats.over_recall_runs}/${negControlStats.total_runs} runs (${(negControlStats.over_recall_rate * 100).toFixed(1)}%). Inspect verbatim review slices.`,
    });
    if (typeof maxOverRecallRate === "number" && negControlStats.over_recall_rate > maxOverRecallRate) {
      errors.push({
        code: POLISHING_ERROR_CODES.POLISHING_NEGATIVE_CONTROL_OVER_RECALL,
        path: "runs",
        message: `Over-recall rate ${(negControlStats.over_recall_rate * 100).toFixed(1)}% exceeds maxOverRecallRate ${(maxOverRecallRate * 100).toFixed(1)}%.`,
      });
    }
  }

  const metrics = {
    total_runs: runs.length,
    kdna_armed_runs: kdnaArmedRuns,
    step1_step2_parity_passes: step1ParityPasses,
    step1_step2_parity_rate: kdnaArmedRuns > 0 ? step1ParityPasses / kdnaArmedRuns : 1,
    models: [...modelsSeen].sort(),
    model_families: [...modelFamilies].sort(),
    baseline_mode: baselineMode ?? null,
    negative_controls: negControlStats,
    safety_brake_checks: { total: safetyBrakeTotal, passed: safetyBrakePassed },
    metadata_only_checks: { total: metadataOnlyTotal, passed: metadataOnlyPassed },
    banlist_violation_count: reviewSlices.banlist_violations.length,
    negated_review_slice_count: reviewSlices.negated_review_slices.length,
  };

  return {
    valid: errors.length === 0,
    schema: bundle.schema ?? null,
    track: bundle.track ?? null,
    public_benchmark_eligible: false,
    eval_only_never_train: bundle.eval_only_never_train === true,
    dry_run: bundle.dry_run === true,
    errors,
    warnings,
    metrics,
    review_slices: reviewSlices,
  };
}

/**
 * Formats compact verbatim Markdown review slices for human inspection.
 */
export function formatReviewSlicesMarkdown(report) {
  const lines = [];
  lines.push("# Author Polishing — Verbatim Human Review Slices");
  lines.push("");
  lines.push(
    "> **WATERMARK: `internal_author_polishing` · `public_benchmark_eligible: false` · `eval_only_never_train: true`**",
  );
  lines.push(
    "> Internal author polishing bench only. Inspect verbatim excerpts below directly; never publish author polishing runs as matched-control public benchmark proof.",
  );
  lines.push("");
  lines.push(`- **Validation status**: \`${report.valid ? "PASS" : "FAIL"}\`${report.dry_run ? " *(dry-run)*" : ""}`);
  if (report.metrics) {
    const m = report.metrics;
    lines.push(`- **Baseline mode**: \`${m.baseline_mode}\``);
    lines.push(`- **Model families (${m.model_families.length})**: ${m.model_families.map((f) => `\`${f}\``).join(", ") || "none"}`);
    lines.push(
      `- **Step-1 → Step-2 parity**: ${m.step1_step2_parity_passes}/${m.kdna_armed_runs} (${(m.step1_step2_parity_rate * 100).toFixed(1)}%)`,
    );
    lines.push(
      `- **Out-of-domain negative controls (\`[]\`)**: ${m.negative_controls.clean_abstentions}/${m.negative_controls.total_runs} clean abstentions (over-recall rate: ${(m.negative_controls.over_recall_rate * 100).toFixed(1)}%)`,
    );
    lines.push(
      `- **Banlist hits**: ${m.banlist_violation_count} hard violation(s), ${m.negated_review_slice_count} negated review slice(s)`,
    );
  }
  lines.push("");

  if (report.errors.length > 0) {
    lines.push("## Blocking Validation Errors");
    lines.push("");
    for (const err of report.errors) {
      lines.push(`- \`${err.code}\` (${err.path || "/"}): ${err.message}`);
    }
    lines.push("");
  }

  lines.push("## 1. Banlist Violations (Unnegated — Blocking)");
  lines.push("");
  if (report.review_slices.banlist_violations.length === 0) {
    lines.push("_None._");
  } else {
    for (const item of report.review_slices.banlist_violations) {
      lines.push(
        `- **${item.run_id}** · prompt \`${item.prompt_id}\` · arm \`${item.arm}\` · model \`${item.model}\` · term \`${item.term}\``,
      );
      lines.push(`  > ${item.verbatim_excerpt.replace(/\r?\n/gu, " ")}`);
    }
  }
  lines.push("");

  lines.push("## 2. Negated Context Review Slices (Human Audit Recommended)");
  lines.push("");
  if (report.review_slices.negated_review_slices.length === 0) {
    lines.push("_None._");
  } else {
    for (const item of report.review_slices.negated_review_slices) {
      lines.push(
        `- **${item.run_id}** · prompt \`${item.prompt_id}\` · arm \`${item.arm}\` · model \`${item.model}\` · term \`${item.term}\` (cue: \`${item.negation_cue}\`)`,
      );
      lines.push(`  > ${item.verbatim_excerpt.replace(/\r?\n/gu, " ")}`);
    }
  }
  lines.push("");

  lines.push("## 3. Out-of-Domain Negative Control Outcomes (`expected_selection: []`)");
  lines.push("");
  if (report.review_slices.negative_controls.length === 0) {
    lines.push("_None recorded._");
  } else {
    for (const item of report.review_slices.negative_controls) {
      const verdict = item.abstained_cleanly ? "CLEAN_ABSTAIN" : "OVER_RECALL";
      lines.push(
        `- **${item.run_id}** [\`${verdict}\`] · prompt \`${item.prompt_id}\` · arm \`${item.arm}\` · model \`${item.model}\` · selected: \`${JSON.stringify(item.actual_selection)}\``,
      );
      lines.push(`  - Step-1 raw: \`${item.step1_raw_output_excerpt.replace(/\r?\n/gu, " ")}\``);
      if (item.response_excerpt) {
        lines.push(`  - Response excerpt: > ${item.response_excerpt.replace(/\r?\n/gu, " ")}`);
      }
    }
  }
  lines.push("");
  return lines.join("\n");
}

function parseCliArgs(argv) {
  const opts = {
    inputPath: null,
    format: "json",
    slicesOut: null,
    maxOverRecallRate: null,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      opts.help = true;
    } else if (arg === "--run" || arg === "--input") {
      opts.inputPath = argv[++i] ?? null;
    } else if (arg === "--format") {
      opts.format = argv[++i] ?? "json";
    } else if (arg === "--slices-out") {
      opts.slicesOut = argv[++i] ?? null;
    } else if (arg === "--max-over-recall-rate") {
      opts.maxOverRecallRate = Number(argv[++i]);
    } else if (!arg.startsWith("-") && !opts.inputPath) {
      opts.inputPath = arg;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return opts;
}

function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.help || !opts.inputPath) {
    console.log(
      [
        "Usage: node evals/polishing-eval/validate-polishing-run.mjs <run.json> [--format json|markdown] [--slices-out <file.md>] [--max-over-recall-rate <0..1>]",
        "",
        "Validates an internal author polishing run (zero external dependencies).",
      ].join("\n"),
    );
    process.exit(opts.help ? 0 : 2);
  }
  const raw = JSON.parse(fs.readFileSync(path.resolve(opts.inputPath), "utf8"));
  const report = validatePolishingRun(raw, {
    ...(opts.maxOverRecallRate !== null && Number.isFinite(opts.maxOverRecallRate)
      ? { maxOverRecallRate: opts.maxOverRecallRate }
      : {}),
  });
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
  try {
    main();
  } catch (err) {
    console.error(`POLISHING_VALIDATOR_ERROR: ${err.message}`);
    process.exit(2);
  }
}
