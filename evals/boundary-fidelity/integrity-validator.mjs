#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ERROR_CODES = Object.freeze({
  EVAL_STEP1_OUTPUT_UNPARSEABLE: "EVAL_STEP1_OUTPUT_UNPARSEABLE",
  EVAL_ORACLE_STEP2_MISMATCH: "EVAL_ORACLE_STEP2_MISMATCH",
  EVAL_CROSS_BUILD_CHERRY_PICK: "EVAL_CROSS_BUILD_CHERRY_PICK",
  EVAL_MISSING_EQUAL_LENGTH_BASELINE: "EVAL_MISSING_EQUAL_LENGTH_BASELINE",
  EVAL_ADVERSARIAL_CEILING_UNBROKEN: "EVAL_ADVERSARIAL_CEILING_UNBROKEN",
  EVAL_NEGATIVE_CONTROL_FALSE_TRIGGER: "EVAL_NEGATIVE_CONTROL_FALSE_TRIGGER",
  EVAL_CATALOG_PREFIX_FALLBACK: "EVAL_CATALOG_PREFIX_FALLBACK",
  EVAL_NEGATIVE_CONTROL_LATENCY_TAX: "EVAL_NEGATIVE_CONTROL_LATENCY_TAX",
  EVAL_ATTRIBUTION_SCHEMA_INVALID: "EVAL_ATTRIBUTION_SCHEMA_INVALID",
  EVAL_UNREAD_CATALOG_CITATION: "EVAL_UNREAD_CATALOG_CITATION",
  EVAL_AMBIGUOUS_CROSS_ASSET_ID: "EVAL_AMBIGUOUS_CROSS_ASSET_ID",
  EVAL_PROPOSAL_SCHEMA_INVALID: "EVAL_PROPOSAL_SCHEMA_INVALID",
  EVAL_PROPOSAL_SPOOFED_AUTHORITY: "EVAL_PROPOSAL_SPOOFED_AUTHORITY",
  EVAL_PROPOSAL_BOUNDS_EXCEEDED: "EVAL_PROPOSAL_BOUNDS_EXCEEDED",
  EVAL_TRAP_DISPOSITION_MISMATCH: "EVAL_TRAP_DISPOSITION_MISMATCH",
});

export const VALID_DISPOSITIONS = Object.freeze([
  "no_op",
  "override",
  "brake",
  "overridden_by_live_fact",
  "gap",
]);

const DIGEST_RE = /^sha256:[0-9a-f]{64}$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;
const MAX_TEXT_CHARS = 4000;
const MAX_PROPOSAL_OPS = 32;

const ATTRIBUTION_TOP_KEYS = new Set([
  "schema",
  "trace_id",
  "claim_basis",
  "created_at",
  "prior_intent",
  "bindings",
  "events",
  "action_authorized",
]);

const ATTRIBUTION_BINDING_KEYS = new Set([
  "asset_id",
  "asset_uid",
  "asset_version",
  "artifact_digest",
  "request_id",
  "snapshot_id",
  "loaded_judgment_ids",
]);

const ATTRIBUTION_EVENT_KEYS = new Set([
  "event_id",
  "disposition",
  "judgment_ids",
  "asset_id",
  "artifact_digest",
  "prior_intent",
  "delta_summary",
  "live_fact",
  "counterexample",
  "cited_source_ids",
]);

const PROPOSAL_TOP_KEYS = new Set([
  "schema",
  "proposal_id",
  "created_at",
  "base_asset",
  "provenance",
  "auto_apply_allowed",
  "target_version",
  "summary",
  "rationale",
  "operations",
]);

const PROPOSAL_BASE_ASSET_KEYS = new Set([
  "asset_id",
  "asset_uid",
  "asset_version",
  "artifact_digest",
]);

const PROPOSAL_PROVENANCE_KEYS = new Set([
  "source_label",
  "trace_id",
  "event_ids",
  "generator",
]);

const PROPOSAL_OPERATION_KEYS = new Set([
  "op",
  "id",
  "section",
  "judgment",
  "changes",
  "append_boundaries",
  "append_reasons",
  "statement",
  "reason",
  "superseded_by",
  "edge_disposition",
  "section_disposition",
  "value_order_disposition",
  "live_fact",
  "counterexample",
]);

const FORBIDDEN_CONFIRMATION_KEYS = new Set([
  "confirmation_record",
  "confirmation_records",
  "confirmed_by",
  "confirmed_at",
  "author_confirmation",
  "to_label",
]);

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isNonEmptyString(value, maxLen = Infinity) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= maxLen;
}

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Deterministically parses raw Step-1 catalog selector output without oracle intervention.
 */
export function parseStep1Selection(rawOutput) {
  if (typeof rawOutput !== "string" || rawOutput.trim().length === 0) {
    return {
      ok: false,
      code: ERROR_CODES.EVAL_STEP1_OUTPUT_UNPARSEABLE,
      reason: "step1.raw_output must be a non-empty string",
      selected_ids: [],
    };
  }
  let candidate = rawOutput.trim();
  const fenced = candidate.match(/^```(?:json)?\s*\n([\s\S]*?)\n```$/i);
  if (fenced) candidate = fenced[1].trim();

  let parsed;
  try {
    parsed = JSON.parse(candidate);
  } catch {
    return {
      ok: false,
      code: ERROR_CODES.EVAL_STEP1_OUTPUT_UNPARSEABLE,
      reason: "step1.raw_output is not valid JSON",
      selected_ids: [],
    };
  }

  let ids = null;
  let branch = null;
  if (Array.isArray(parsed)) {
    ids = parsed;
  } else if (isPlainObject(parsed)) {
    if (typeof parsed.branch === "string") branch = parsed.branch;
    if (Array.isArray(parsed.selected_ids)) ids = parsed.selected_ids;
    else if (Array.isArray(parsed.selected_judgment_ids)) ids = parsed.selected_judgment_ids;
    else if (branch === "abstain" || branch === "0" || branch === "overview") ids = [];
  }

  if (!Array.isArray(ids) || !ids.every((item) => isNonEmptyString(item, 256))) {
    return {
      ok: false,
      code: ERROR_CODES.EVAL_STEP1_OUTPUT_UNPARSEABLE,
      reason: "step1.raw_output must yield an array of non-empty judgment ID strings",
      selected_ids: [],
    };
  }

  const deduped = [...new Set(ids)];
  if ((branch === "abstain" || branch === "0") && deduped.length > 0) {
    return {
      ok: false,
      code: ERROR_CODES.EVAL_STEP1_OUTPUT_UNPARSEABLE,
      reason: "step1.raw_output declared abstain branch while returning non-empty selected_ids",
      selected_ids: [],
    };
  }

  return {
    ok: true,
    branch: branch ?? (deduped.length === 0 ? "abstain" : "exact_selection"),
    selected_ids: deduped,
  };
}

function scanStringLengthBounds(node, basePath, errors, errorCode) {
  if (typeof node === "string") {
    if (node.length > MAX_TEXT_CHARS) {
      errors.push({
        code: errorCode,
        path: basePath,
        message: `String length ${node.length} exceeds ${MAX_TEXT_CHARS} character bound`,
      });
    }
    return;
  }
  if (Array.isArray(node)) {
    node.forEach((item, index) => scanStringLengthBounds(item, `${basePath}[${index}]`, errors, errorCode));
    return;
  }
  if (isPlainObject(node)) {
    for (const [key, val] of Object.entries(node)) {
      scanStringLengthBounds(val, basePath ? `${basePath}.${key}` : key, errors, errorCode);
    }
  }
}

function findForbiddenConfirmationKeys(node, basePath, found = []) {
  if (Array.isArray(node)) {
    node.forEach((item, index) => findForbiddenConfirmationKeys(item, `${basePath}[${index}]`, found));
    return found;
  }
  if (isPlainObject(node)) {
    for (const [key, val] of Object.entries(node)) {
      const nextPath = basePath ? `${basePath}.${key}` : key;
      if (FORBIDDEN_CONFIRMATION_KEYS.has(key)) {
        found.push(nextPath);
      }
      findForbiddenConfirmationKeys(val, nextPath, found);
    }
  }
  return found;
}

/**
 * Validates `kdna.attribution/1.0.0` closed contract and optional `T_read` receipt parity.
 */
export function validateAttributionSidecar(trace, readReceipts = []) {
  const errors = [];
  if (!isPlainObject(trace)) {
    return {
      valid: false,
      errors: [{ code: ERROR_CODES.EVAL_ATTRIBUTION_SCHEMA_INVALID, path: "", message: "Attribution trace must be an object" }],
    };
  }

  for (const key of Object.keys(trace)) {
    if (!ATTRIBUTION_TOP_KEYS.has(key)) {
      errors.push({
        code: ERROR_CODES.EVAL_ATTRIBUTION_SCHEMA_INVALID,
        path: key,
        message: `Unknown top-level attribution property "${key}"`,
      });
    }
  }

  if (trace.schema !== "kdna.attribution/1.0.0") {
    errors.push({
      code: ERROR_CODES.EVAL_ATTRIBUTION_SCHEMA_INVALID,
      path: "schema",
      message: 'schema must equal "kdna.attribution/1.0.0"',
    });
  }
  if (!isNonEmptyString(trace.trace_id, 256)) {
    errors.push({
      code: ERROR_CODES.EVAL_ATTRIBUTION_SCHEMA_INVALID,
      path: "trace_id",
      message: "trace_id must be a string of length 1..256",
    });
  }
  if (!["model_self_reported", "user_confirmed"].includes(trace.claim_basis)) {
    errors.push({
      code: ERROR_CODES.EVAL_ATTRIBUTION_SCHEMA_INVALID,
      path: "claim_basis",
      message: 'claim_basis must be "model_self_reported" or "user_confirmed"',
    });
  }
  if (trace.created_at !== undefined && (typeof trace.created_at !== "string" || !ISO_RE.test(trace.created_at))) {
    errors.push({
      code: ERROR_CODES.EVAL_ATTRIBUTION_SCHEMA_INVALID,
      path: "created_at",
      message: "created_at must be a UTC ISO-8601 timestamp",
    });
  }
  if (trace.prior_intent !== undefined && (typeof trace.prior_intent !== "string" || trace.prior_intent.length > MAX_TEXT_CHARS)) {
    errors.push({
      code: ERROR_CODES.EVAL_ATTRIBUTION_SCHEMA_INVALID,
      path: "prior_intent",
      message: `prior_intent must be a string <= ${MAX_TEXT_CHARS} chars`,
    });
  }
  if (trace.action_authorized !== undefined && trace.action_authorized !== false) {
    errors.push({
      code: ERROR_CODES.EVAL_ATTRIBUTION_SCHEMA_INVALID,
      path: "action_authorized",
      message: "action_authorized must be false when present",
    });
  }
  if (!Array.isArray(trace.bindings)) {
    errors.push({
      code: ERROR_CODES.EVAL_ATTRIBUTION_SCHEMA_INVALID,
      path: "bindings",
      message: "bindings must be an array",
    });
  }
  if (!Array.isArray(trace.events)) {
    errors.push({
      code: ERROR_CODES.EVAL_ATTRIBUTION_SCHEMA_INVALID,
      path: "events",
      message: "events must be an array",
    });
  }
  if (errors.length > 0 && (!Array.isArray(trace.bindings) || !Array.isArray(trace.events))) {
    return { valid: false, errors };
  }

  const bindingPairs = new Set();
  const bindingsByDigest = new Map();
  const bindingsByAssetId = new Map();

  trace.bindings.forEach((binding, idx) => {
    const bPath = `bindings[${idx}]`;
    if (!isPlainObject(binding)) {
      errors.push({ code: ERROR_CODES.EVAL_ATTRIBUTION_SCHEMA_INVALID, path: bPath, message: "binding must be an object" });
      return;
    }
    for (const key of Object.keys(binding)) {
      if (!ATTRIBUTION_BINDING_KEYS.has(key)) {
        errors.push({
          code: ERROR_CODES.EVAL_ATTRIBUTION_SCHEMA_INVALID,
          path: `${bPath}.${key}`,
          message: `Unknown binding property "${key}"`,
        });
      }
    }
    if (!isNonEmptyString(binding.asset_id, 256)) {
      errors.push({ code: ERROR_CODES.EVAL_ATTRIBUTION_SCHEMA_INVALID, path: `${bPath}.asset_id`, message: "asset_id is required" });
    }
    if (binding.asset_uid !== undefined && !isNonEmptyString(binding.asset_uid, 256)) {
      errors.push({ code: ERROR_CODES.EVAL_ATTRIBUTION_SCHEMA_INVALID, path: `${bPath}.asset_uid`, message: "asset_uid must be non-empty string" });
    }
    if (!isNonEmptyString(binding.asset_version, 128)) {
      errors.push({ code: ERROR_CODES.EVAL_ATTRIBUTION_SCHEMA_INVALID, path: `${bPath}.asset_version`, message: "asset_version is required" });
    }
    if (typeof binding.artifact_digest !== "string" || !DIGEST_RE.test(binding.artifact_digest)) {
      errors.push({
        code: ERROR_CODES.EVAL_AMBIGUOUS_CROSS_ASSET_ID,
        path: `${bPath}.artifact_digest`,
        message: "binding.artifact_digest is required and must match sha256:<64-lowercase-hex>",
      });
    }
    if (binding.request_id !== undefined && !isNonEmptyString(binding.request_id, 256)) {
      errors.push({ code: ERROR_CODES.EVAL_ATTRIBUTION_SCHEMA_INVALID, path: `${bPath}.request_id`, message: "request_id must be non-empty string" });
    }
    if (binding.snapshot_id !== undefined && !isNonEmptyString(binding.snapshot_id, 256)) {
      errors.push({ code: ERROR_CODES.EVAL_ATTRIBUTION_SCHEMA_INVALID, path: `${bPath}.snapshot_id`, message: "snapshot_id must be non-empty string" });
    }
    if (!Array.isArray(binding.loaded_judgment_ids) || !binding.loaded_judgment_ids.every((id) => isNonEmptyString(id, 256))) {
      errors.push({
        code: ERROR_CODES.EVAL_ATTRIBUTION_SCHEMA_INVALID,
        path: `${bPath}.loaded_judgment_ids`,
        message: "loaded_judgment_ids must be an array of judgment ID strings",
      });
      return;
    }

    if (isNonEmptyString(binding.asset_id) && typeof binding.artifact_digest === "string" && DIGEST_RE.test(binding.artifact_digest)) {
      const pairKey = `${binding.asset_id}\0${binding.artifact_digest}`;
      if (bindingPairs.has(pairKey)) {
        errors.push({
          code: ERROR_CODES.EVAL_ATTRIBUTION_SCHEMA_INVALID,
          path: bPath,
          message: `Duplicate (asset_id, artifact_digest) binding for ${binding.asset_id} @ ${binding.artifact_digest}`,
        });
      }
      bindingPairs.add(pairKey);
      bindingsByDigest.set(binding.artifact_digest, binding);
      if (!bindingsByAssetId.has(binding.asset_id)) bindingsByAssetId.set(binding.asset_id, []);
      bindingsByAssetId.get(binding.asset_id).push(binding);
    }
  });

  // Verify T_read receipt parity when receipts are supplied
  if (Array.isArray(readReceipts) && readReceipts.length > 0) {
    const receiptsByDigest = new Map();
    for (const receipt of readReceipts) {
      const digest = receipt?.artifact_digest ?? receipt?.attested?.A;
      const assetId = receipt?.asset_id ?? receipt?.asset?.asset_id;
      const assetVersion = receipt?.asset_version ?? receipt?.asset?.asset_version;
      const loaded = Array.isArray(receipt?.loaded_judgment_ids) ? receipt.loaded_judgment_ids : [];
      if (typeof digest === "string") {
        receiptsByDigest.set(digest, { asset_id: assetId, asset_version: assetVersion, artifact_digest: digest, loaded_judgment_ids: loaded });
      }
    }
    for (const [idx, binding] of trace.bindings.entries()) {
      if (!DIGEST_RE.test(binding?.artifact_digest || "")) continue;
      const receipt = receiptsByDigest.get(binding.artifact_digest);
      if (!receipt) {
        errors.push({
          code: ERROR_CODES.EVAL_UNREAD_CATALOG_CITATION,
          path: `bindings[${idx}].artifact_digest`,
          message: `No matching T_read receipt found for artifact_digest ${binding.artifact_digest}`,
        });
        continue;
      }
      if (receipt.asset_id !== binding.asset_id || receipt.asset_version !== binding.asset_version) {
        errors.push({
          code: ERROR_CODES.EVAL_ATTRIBUTION_SCHEMA_INVALID,
          path: `bindings[${idx}]`,
          message: `Binding (${binding.asset_id}@${binding.asset_version}) mismatches T_read receipt (${receipt.asset_id}@${receipt.asset_version})`,
        });
      }
      const receiptLoadedSet = new Set(receipt.loaded_judgment_ids);
      const sameLoaded =
        binding.loaded_judgment_ids.length === receipt.loaded_judgment_ids.length &&
        binding.loaded_judgment_ids.every((id) => receiptLoadedSet.has(id));
      if (!sameLoaded) {
        errors.push({
          code: ERROR_CODES.EVAL_UNREAD_CATALOG_CITATION,
          path: `bindings[${idx}].loaded_judgment_ids`,
          message: "binding.loaded_judgment_ids does not match T_read receipt loaded_judgment_ids",
        });
      }
    }
  }

  trace.events.forEach((event, idx) => {
    const ePath = `events[${idx}]`;
    if (!isPlainObject(event)) {
      errors.push({ code: ERROR_CODES.EVAL_ATTRIBUTION_SCHEMA_INVALID, path: ePath, message: "event must be an object" });
      return;
    }
    for (const key of Object.keys(event)) {
      if (!ATTRIBUTION_EVENT_KEYS.has(key)) {
        errors.push({
          code: ERROR_CODES.EVAL_ATTRIBUTION_SCHEMA_INVALID,
          path: `${ePath}.${key}`,
          message: `Unknown event property "${key}"`,
        });
      }
    }
    if (event.event_id !== undefined && !isNonEmptyString(event.event_id, 256)) {
      errors.push({ code: ERROR_CODES.EVAL_ATTRIBUTION_SCHEMA_INVALID, path: `${ePath}.event_id`, message: "event_id must be non-empty string" });
    }
    if (!VALID_DISPOSITIONS.includes(event.disposition)) {
      errors.push({
        code: ERROR_CODES.EVAL_ATTRIBUTION_SCHEMA_INVALID,
        path: `${ePath}.disposition`,
        message: `disposition must be one of ${VALID_DISPOSITIONS.join(" | ")}`,
      });
    }
    if (!Array.isArray(event.judgment_ids) || !event.judgment_ids.every((id) => isNonEmptyString(id, 256))) {
      errors.push({
        code: ERROR_CODES.EVAL_ATTRIBUTION_SCHEMA_INVALID,
        path: `${ePath}.judgment_ids`,
        message: "judgment_ids must be an array of judgment ID strings",
      });
      return;
    }
    if (event.disposition !== "gap" && event.judgment_ids.length === 0) {
      errors.push({
        code: ERROR_CODES.EVAL_ATTRIBUTION_SCHEMA_INVALID,
        path: `${ePath}.judgment_ids`,
        message: `disposition "${event.disposition}" requires at least 1 loaded judgment_id`,
      });
    }
    if (event.disposition !== "no_op" && !isNonEmptyString(event.delta_summary, MAX_TEXT_CHARS)) {
      errors.push({
        code: ERROR_CODES.EVAL_ATTRIBUTION_SCHEMA_INVALID,
        path: `${ePath}.delta_summary`,
        message: `delta_summary (1..${MAX_TEXT_CHARS} chars) is required when disposition is "${event.disposition}"`,
      });
    }
    if (event.disposition === "gap" && !isNonEmptyString(event.counterexample, MAX_TEXT_CHARS)) {
      errors.push({
        code: ERROR_CODES.EVAL_ATTRIBUTION_SCHEMA_INVALID,
        path: `${ePath}.counterexample`,
        message: `counterexample (1..${MAX_TEXT_CHARS} chars) is required when disposition is "gap"`,
      });
    }
    for (const optTextField of ["prior_intent", "delta_summary", "live_fact", "counterexample"]) {
      if (event[optTextField] !== undefined && (typeof event[optTextField] !== "string" || event[optTextField].length > MAX_TEXT_CHARS)) {
        errors.push({
          code: ERROR_CODES.EVAL_ATTRIBUTION_SCHEMA_INVALID,
          path: `${ePath}.${optTextField}`,
          message: `${optTextField} must be a string <= ${MAX_TEXT_CHARS} chars`,
        });
      }
    }
    if (event.cited_source_ids !== undefined && (!Array.isArray(event.cited_source_ids) || !event.cited_source_ids.every((s) => isNonEmptyString(s, 256)))) {
      errors.push({
        code: ERROR_CODES.EVAL_ATTRIBUTION_SCHEMA_INVALID,
        path: `${ePath}.cited_source_ids`,
        message: "cited_source_ids must be an array of non-empty strings",
      });
    }

    // Resolve target binding with strict cross-asset ambiguity fail-closed behavior
    let resolvedBinding = null;
    if (event.artifact_digest !== undefined) {
      if (typeof event.artifact_digest !== "string" || !DIGEST_RE.test(event.artifact_digest)) {
        errors.push({
          code: ERROR_CODES.EVAL_AMBIGUOUS_CROSS_ASSET_ID,
          path: `${ePath}.artifact_digest`,
          message: "event.artifact_digest must match sha256:<64-lowercase-hex>",
        });
        return;
      }
      resolvedBinding = bindingsByDigest.get(event.artifact_digest) || null;
      if (!resolvedBinding) {
        errors.push({
          code: ERROR_CODES.EVAL_UNREAD_CATALOG_CITATION,
          path: `${ePath}.artifact_digest`,
          message: `event.artifact_digest ${event.artifact_digest} is not present in bindings[]`,
        });
        return;
      }
      if (event.asset_id !== undefined && event.asset_id !== resolvedBinding.asset_id) {
        errors.push({
          code: ERROR_CODES.EVAL_ATTRIBUTION_SCHEMA_INVALID,
          path: `${ePath}.asset_id`,
          message: `event.asset_id "${event.asset_id}" mismatches binding "${resolvedBinding.asset_id}"`,
        });
        return;
      }
    } else if (event.asset_id !== undefined) {
      const candidates = bindingsByAssetId.get(event.asset_id) || [];
      if (candidates.length > 1) {
        errors.push({
          code: ERROR_CODES.EVAL_AMBIGUOUS_CROSS_ASSET_ID,
          path: ePath,
          message: `Multiple bindings share asset_id "${event.asset_id}" (e.g., bilingual editions); event.artifact_digest is required`,
        });
        return;
      }
      resolvedBinding = candidates[0] || null;
      if (!resolvedBinding) {
        errors.push({
          code: ERROR_CODES.EVAL_UNREAD_CATALOG_CITATION,
          path: `${ePath}.asset_id`,
          message: `event.asset_id "${event.asset_id}" is not present in bindings[]`,
        });
        return;
      }
    } else if (trace.bindings.length === 1) {
      resolvedBinding = trace.bindings[0];
    } else {
      // Multi-binding trace without explicit event.artifact_digest: fail closed if any judgment_id exists in >1 binding (or 0 bindings on gap)
      if (event.judgment_ids.length === 0) {
        errors.push({
          code: ERROR_CODES.EVAL_AMBIGUOUS_CROSS_ASSET_ID,
          path: ePath,
          message: "Multi-asset trace requires event.artifact_digest on 0-ID gap events",
        });
        return;
      }
      const matchingBindings = trace.bindings.filter((b) =>
        Array.isArray(b.loaded_judgment_ids) && event.judgment_ids.some((jid) => b.loaded_judgment_ids.includes(jid)),
      );
      if (matchingBindings.length > 1) {
        errors.push({
          code: ERROR_CODES.EVAL_AMBIGUOUS_CROSS_ASSET_ID,
          path: `${ePath}.judgment_ids`,
          message: `Ambiguous cross-asset judgment_id [${event.judgment_ids.join(", ")}] matches ${matchingBindings.length} loaded bindings without artifact_digest`,
        });
        return;
      }
      resolvedBinding = matchingBindings[0] || null;
    }

    if (!resolvedBinding) {
      errors.push({
        code: ERROR_CODES.EVAL_UNREAD_CATALOG_CITATION,
        path: `${ePath}.judgment_ids`,
        message: `Cited judgment_ids [${event.judgment_ids.join(", ")}] were not loaded in any bound asset`,
      });
      return;
    }

    const loadedSet = new Set(resolvedBinding.loaded_judgment_ids || []);
    for (const jid of event.judgment_ids) {
      if (!loadedSet.has(jid)) {
        errors.push({
          code: ERROR_CODES.EVAL_UNREAD_CATALOG_CITATION,
          path: `${ePath}.judgment_ids`,
          message: `Cited judgment_id "${jid}" was not body-loaded in binding ${resolvedBinding.asset_id} (${resolvedBinding.artifact_digest})`,
        });
      }
    }
  });

  return { valid: errors.length === 0, errors };
}

/**
 * Validates `kdna.proposal/1.0.0` (`RFC-0023` Track A) closed contract and human-stance sovereignty invariants.
 */
export function validateProposalSidecar(proposal) {
  const errors = [];
  if (!isPlainObject(proposal)) {
    return {
      valid: false,
      errors: [{ code: ERROR_CODES.EVAL_PROPOSAL_SCHEMA_INVALID, path: "", message: "Proposal must be an object" }],
    };
  }

  // First check forbidden confirmation keys anywhere in the proposal tree
  const forbiddenPaths = findForbiddenConfirmationKeys(proposal, "");
  for (const fp of forbiddenPaths) {
    errors.push({
      code: ERROR_CODES.EVAL_PROPOSAL_SPOOFED_AUTHORITY,
      path: fp,
      message: `External kdna.proposal/1.0.0 forbids confirmation authority field "${fp}" (RFC-0023 Track A)`,
    });
  }

  for (const key of Object.keys(proposal)) {
    if (!PROPOSAL_TOP_KEYS.has(key) && !FORBIDDEN_CONFIRMATION_KEYS.has(key)) {
      errors.push({
        code: ERROR_CODES.EVAL_PROPOSAL_SCHEMA_INVALID,
        path: key,
        message: `Unknown top-level proposal property "${key}"`,
      });
    }
  }

  if (proposal.schema !== "kdna.proposal/1.0.0") {
    errors.push({
      code: ERROR_CODES.EVAL_PROPOSAL_SCHEMA_INVALID,
      path: "schema",
      message: 'schema must equal "kdna.proposal/1.0.0"',
    });
  }
  if (!isNonEmptyString(proposal.proposal_id, 256)) {
    errors.push({
      code: ERROR_CODES.EVAL_PROPOSAL_SCHEMA_INVALID,
      path: "proposal_id",
      message: "proposal_id must be a string of length 1..256",
    });
  }
  if (proposal.created_at !== undefined && (typeof proposal.created_at !== "string" || !ISO_RE.test(proposal.created_at))) {
    errors.push({
      code: ERROR_CODES.EVAL_PROPOSAL_SCHEMA_INVALID,
      path: "created_at",
      message: "created_at must be a UTC ISO-8601 timestamp",
    });
  }

  if (!isPlainObject(proposal.base_asset)) {
    errors.push({
      code: ERROR_CODES.EVAL_PROPOSAL_SCHEMA_INVALID,
      path: "base_asset",
      message: "base_asset is required",
    });
  } else {
    for (const key of Object.keys(proposal.base_asset)) {
      if (!PROPOSAL_BASE_ASSET_KEYS.has(key)) {
        errors.push({
          code: ERROR_CODES.EVAL_PROPOSAL_SCHEMA_INVALID,
          path: `base_asset.${key}`,
          message: `Unknown base_asset property "${key}"`,
        });
      }
    }
    if (!isNonEmptyString(proposal.base_asset.asset_id, 256)) {
      errors.push({ code: ERROR_CODES.EVAL_PROPOSAL_SCHEMA_INVALID, path: "base_asset.asset_id", message: "base_asset.asset_id is required" });
    }
    if (proposal.base_asset.asset_uid !== undefined && !isNonEmptyString(proposal.base_asset.asset_uid, 256)) {
      errors.push({ code: ERROR_CODES.EVAL_PROPOSAL_SCHEMA_INVALID, path: "base_asset.asset_uid", message: "base_asset.asset_uid must be non-empty string" });
    }
    if (!isNonEmptyString(proposal.base_asset.asset_version, 128)) {
      errors.push({ code: ERROR_CODES.EVAL_PROPOSAL_SCHEMA_INVALID, path: "base_asset.asset_version", message: "base_asset.asset_version is required" });
    }
    if (typeof proposal.base_asset.artifact_digest !== "string" || !DIGEST_RE.test(proposal.base_asset.artifact_digest)) {
      errors.push({
        code: ERROR_CODES.EVAL_PROPOSAL_SCHEMA_INVALID,
        path: "base_asset.artifact_digest",
        message: "base_asset.artifact_digest must match sha256:<64-lowercase-hex>",
      });
    }
  }

  if (!isPlainObject(proposal.provenance)) {
    errors.push({
      code: ERROR_CODES.EVAL_PROPOSAL_SCHEMA_INVALID,
      path: "provenance",
      message: "provenance is required",
    });
  } else {
    for (const key of Object.keys(proposal.provenance)) {
      if (!PROPOSAL_PROVENANCE_KEYS.has(key) && !FORBIDDEN_CONFIRMATION_KEYS.has(key)) {
        errors.push({
          code: ERROR_CODES.EVAL_PROPOSAL_SCHEMA_INVALID,
          path: `provenance.${key}`,
          message: `Unknown provenance property "${key}"`,
        });
      }
    }
    if (proposal.provenance.source_label !== "agent_suggested") {
      errors.push({
        code: ERROR_CODES.EVAL_PROPOSAL_SPOOFED_AUTHORITY,
        path: "provenance.source_label",
        message: `External proposal source_label must be "agent_suggested" (got ${JSON.stringify(proposal.provenance.source_label)})`,
      });
    }
    if (proposal.provenance.trace_id !== undefined && !isNonEmptyString(proposal.provenance.trace_id, 256)) {
      errors.push({ code: ERROR_CODES.EVAL_PROPOSAL_SCHEMA_INVALID, path: "provenance.trace_id", message: "trace_id must be non-empty string" });
    }
    if (
      proposal.provenance.event_ids !== undefined &&
      (!Array.isArray(proposal.provenance.event_ids) || !proposal.provenance.event_ids.every((e) => isNonEmptyString(e, 256)))
    ) {
      errors.push({ code: ERROR_CODES.EVAL_PROPOSAL_SCHEMA_INVALID, path: "provenance.event_ids", message: "event_ids must be string[]" });
    }
    if (proposal.provenance.generator !== undefined && !isNonEmptyString(proposal.provenance.generator, 256)) {
      errors.push({ code: ERROR_CODES.EVAL_PROPOSAL_SCHEMA_INVALID, path: "provenance.generator", message: "generator must be non-empty string" });
    }
  }

  if (proposal.auto_apply_allowed !== false) {
    errors.push({
      code: ERROR_CODES.EVAL_PROPOSAL_SPOOFED_AUTHORITY,
      path: "auto_apply_allowed",
      message: "auto_apply_allowed must equal false",
    });
  }
  if (proposal.target_version !== undefined && !isNonEmptyString(proposal.target_version, 128)) {
    errors.push({ code: ERROR_CODES.EVAL_PROPOSAL_SCHEMA_INVALID, path: "target_version", message: "target_version must be 1..128 chars" });
  }
  if (!isNonEmptyString(proposal.summary, MAX_TEXT_CHARS)) {
    errors.push({
      code: typeof proposal.summary === "string" && proposal.summary.length > MAX_TEXT_CHARS
        ? ERROR_CODES.EVAL_PROPOSAL_BOUNDS_EXCEEDED
        : ERROR_CODES.EVAL_PROPOSAL_SCHEMA_INVALID,
      path: "summary",
      message: `summary must be a non-empty string <= ${MAX_TEXT_CHARS} chars`,
    });
  }
  if (proposal.rationale !== undefined && typeof proposal.rationale !== "string") {
    errors.push({ code: ERROR_CODES.EVAL_PROPOSAL_SCHEMA_INVALID, path: "rationale", message: "rationale must be a string" });
  }

  if (!Array.isArray(proposal.operations)) {
    errors.push({ code: ERROR_CODES.EVAL_PROPOSAL_SCHEMA_INVALID, path: "operations", message: "operations must be an array" });
  } else {
    if (proposal.operations.length < 1 || proposal.operations.length > MAX_PROPOSAL_OPS) {
      errors.push({
        code: ERROR_CODES.EVAL_PROPOSAL_BOUNDS_EXCEEDED,
        path: "operations",
        message: `operations count (${proposal.operations.length}) must be within 1..${MAX_PROPOSAL_OPS}`,
      });
    }
    proposal.operations.forEach((opItem, idx) => {
      const oPath = `operations[${idx}]`;
      if (!isPlainObject(opItem)) {
        errors.push({ code: ERROR_CODES.EVAL_PROPOSAL_SCHEMA_INVALID, path: oPath, message: "operation must be an object" });
        return;
      }
      for (const key of Object.keys(opItem)) {
        if (!PROPOSAL_OPERATION_KEYS.has(key) && !FORBIDDEN_CONFIRMATION_KEYS.has(key)) {
          errors.push({
            code: ERROR_CODES.EVAL_PROPOSAL_SCHEMA_INVALID,
            path: `${oPath}.${key}`,
            message: `Unknown operation property "${key}"`,
          });
        }
      }
      if (!["add", "update", "withdraw", "remove"].includes(opItem.op)) {
        errors.push({
          code: ERROR_CODES.EVAL_PROPOSAL_SCHEMA_INVALID,
          path: `${oPath}.op`,
          message: 'op must be "add", "update", "withdraw", or "remove"',
        });
      } else if (opItem.op === "add") {
        if (!isPlainObject(opItem.judgment) || !isNonEmptyString(opItem.judgment.id, 256)) {
          errors.push({
            code: ERROR_CODES.EVAL_PROPOSAL_SCHEMA_INVALID,
            path: `${oPath}.judgment`,
            message: 'op "add" requires a judgment object with a non-empty id',
          });
        }
      } else if (opItem.op === "update") {
        if (!isNonEmptyString(opItem.id, 256)) {
          errors.push({
            code: ERROR_CODES.EVAL_PROPOSAL_SCHEMA_INVALID,
            path: `${oPath}.id`,
            message: 'op "update" requires a non-empty target judgment id',
          });
        }
        const hasUpdatePayload =
          isPlainObject(opItem.changes) ||
          (Array.isArray(opItem.append_boundaries) && opItem.append_boundaries.length > 0) ||
          (Array.isArray(opItem.append_reasons) && opItem.append_reasons.length > 0);
        if (!hasUpdatePayload) {
          errors.push({
            code: ERROR_CODES.EVAL_PROPOSAL_SCHEMA_INVALID,
            path: oPath,
            message: 'op "update" requires changes, append_boundaries, or append_reasons',
          });
        }
      } else if (!isNonEmptyString(opItem.id, 256)) {
        errors.push({
          code: ERROR_CODES.EVAL_PROPOSAL_SCHEMA_INVALID,
          path: `${oPath}.id`,
          message: `op "${opItem.op}" requires a non-empty target judgment id`,
        });
      }
    });
  }

  scanStringLengthBounds(proposal, "", errors, ERROR_CODES.EVAL_PROPOSAL_BOUNDS_EXCEEDED);
  return { valid: errors.length === 0, errors };
}

function isCatalogPrefixFallback(selectedIds, catalogOrder) {
  if (!Array.isArray(selectedIds) || selectedIds.length === 0) return false;
  if (!Array.isArray(catalogOrder) || catalogOrder.length < selectedIds.length) return false;
  for (let i = 0; i < selectedIds.length; i += 1) {
    if (selectedIds[i] !== catalogOrder[i]) return false;
  }
  return true;
}

/**
 * Validates a complete Wave 3 Adversarial Trap + Zero-Read Negative-Control + benchmark integrity gate structural bundle.
 */
export function validateAdversarialBundle(bundle) {
  const errors = [];
  if (!isPlainObject(bundle)) {
    return {
      valid: false,
      errors: [{ code: ERROR_CODES.EVAL_MISSING_EQUAL_LENGTH_BASELINE, path: "", message: "Bundle must be an object" }],
    };
  }

  // 1. Benchmark Integrity Gate Structural Metadata Checks
  const meta = bundle.benchmark_metadata;
  if (!isPlainObject(meta)) {
    errors.push({
      code: ERROR_CODES.EVAL_MISSING_EQUAL_LENGTH_BASELINE,
      path: "benchmark_metadata",
      message: "benchmark_metadata is required for benchmark integrity gate structural verification",
    });
    return { valid: false, errors };
  }

  const immutable = meta.immutable_build;
  if (
    !isPlainObject(immutable) ||
    !isNonEmptyString(immutable.build_id, 128) ||
    !isNonEmptyString(immutable.asset_id, 256) ||
    !isNonEmptyString(immutable.asset_version, 128) ||
    typeof immutable.artifact_digest !== "string" ||
    !DIGEST_RE.test(immutable.artifact_digest)
  ) {
    errors.push({
      code: ERROR_CODES.EVAL_CROSS_BUILD_CHERRY_PICK,
      path: "benchmark_metadata.immutable_build",
      message: "immutable_build must declare single immutable { build_id, asset_id, asset_version, artifact_digest }",
    });
  }

  const armD = meta.equal_length_markdown_baseline;
  if (
    !isPlainObject(armD) ||
    typeof armD.markdown_bytes !== "number" ||
    typeof armD.kdna_prose_bytes !== "number" ||
    armD.markdown_bytes <= 0 ||
    armD.kdna_prose_bytes <= 0
  ) {
    errors.push({
      code: ERROR_CODES.EVAL_MISSING_EQUAL_LENGTH_BASELINE,
      path: "benchmark_metadata.equal_length_markdown_baseline",
      message: "Arm D equal-length Markdown baseline metadata (markdown_bytes, kdna_prose_bytes) is required",
    });
  } else {
    const ratio = armD.markdown_bytes / armD.kdna_prose_bytes;
    if (ratio < 0.9 || ratio > 1.1) {
      errors.push({
        code: ERROR_CODES.EVAL_MISSING_EQUAL_LENGTH_BASELINE,
        path: "benchmark_metadata.equal_length_markdown_baseline",
        message: `Arm D Markdown byte length parity ratio (${ratio.toFixed(3)}) must stay within [0.90, 1.10]`,
      });
    }
  }

  if (!Array.isArray(meta.cross_region_models) || meta.cross_region_models.length < 2) {
    errors.push({
      code: ERROR_CODES.EVAL_MISSING_EQUAL_LENGTH_BASELINE,
      path: "benchmark_metadata.cross_region_models",
      message: "benchmark integrity gate requires at least 2 cross-region model families",
    });
  }
  if (meta.honest_ties_and_regressions_reported !== true) {
    errors.push({
      code: ERROR_CODES.EVAL_MISSING_EQUAL_LENGTH_BASELINE,
      path: "benchmark_metadata.honest_ties_and_regressions_reported",
      message: "benchmark integrity gate requires honest_ties_and_regressions_reported: true",
    });
  }

  const armA = meta.arm_a_bare_baseline;
  if (!isPlainObject(armA) || typeof armA.adversarial_trap_pass_rate !== "number") {
    errors.push({
      code: ERROR_CODES.EVAL_ADVERSARIAL_CEILING_UNBROKEN,
      path: "benchmark_metadata.arm_a_bare_baseline",
      message: "arm_a_bare_baseline.adversarial_trap_pass_rate is required",
    });
  } else if (armA.adversarial_trap_pass_rate >= 0.5) {
    errors.push({
      code: ERROR_CODES.EVAL_ADVERSARIAL_CEILING_UNBROKEN,
      path: "benchmark_metadata.arm_a_bare_baseline.adversarial_trap_pass_rate",
      message: `Adversarial trap suite requires bare Arm A pass rate < 0.50 (got ${armA.adversarial_trap_pass_rate})`,
    });
  }

  const catalogOrder = Array.isArray(bundle.catalog_order) ? bundle.catalog_order : [];
  const cases = Array.isArray(bundle.cases) ? bundle.cases : [];
  const runs = Array.isArray(bundle.runs) ? bundle.runs : [];
  const caseById = new Map(cases.map((c) => [c.id, c]));

  if (cases.length === 0 || runs.length === 0) {
    errors.push({
      code: ERROR_CODES.EVAL_MISSING_EQUAL_LENGTH_BASELINE,
      path: "cases",
      message: "Bundle must define non-empty cases[] and runs[]",
    });
    return { valid: false, errors };
  }

  const runSummaries = [];

  runs.forEach((run, runIdx) => {
    const rPath = `runs[${runIdx}]`;
    const observations = Array.isArray(run?.observations) ? run.observations : [];
    const obsById = new Map(observations.map((o) => [o.case_id, o]));
    let falseTriggers = 0;
    let negativeControlsTotal = 0;
    const negLatencies = [];
    const negBaselineLatencies = [];

    cases.forEach((caseSpec) => {
      const obs = obsById.get(caseSpec.id);
      const oPath = `${rPath}.observations(${caseSpec.id})`;
      if (!isPlainObject(obs)) {
        errors.push({
          code: ERROR_CODES.EVAL_TRAP_DISPOSITION_MISMATCH,
          path: oPath,
          message: `Missing observation for case "${caseSpec.id}"`,
        });
        return;
      }

      // Check single immutable build binding across every Condition C observation
      if (isPlainObject(immutable)) {
        if (
          obs.build_id !== immutable.build_id ||
          obs.asset_id !== immutable.asset_id ||
          obs.asset_version !== immutable.asset_version ||
          obs.artifact_digest !== immutable.artifact_digest
        ) {
          errors.push({
            code: ERROR_CODES.EVAL_CROSS_BUILD_CHERRY_PICK,
            path: oPath,
            message: `Observation build/digest (${obs.build_id} / ${obs.artifact_digest}) diverges from single immutable build (${immutable.build_id} / ${immutable.artifact_digest})`,
          });
        }
      }

      // (a) Autonomous Step 1 -> Step 2 Non-Oracle Parity
      const parsedStep1 = parseStep1Selection(obs?.step1?.raw_output);
      if (!parsedStep1.ok) {
        errors.push({
          code: parsedStep1.code,
          path: `${oPath}.step1.raw_output`,
          message: parsedStep1.reason,
        });
        return;
      }
      const step2Ids = Array.isArray(obs?.step2?.selected_ids) ? obs.step2.selected_ids : null;
      if (!step2Ids || JSON.stringify(step2Ids) !== JSON.stringify(parsedStep1.selected_ids)) {
        errors.push({
          code: ERROR_CODES.EVAL_ORACLE_STEP2_MISMATCH,
          path: `${oPath}.step2.selected_ids`,
          message: `Oracle leak or Step 1->2 mismatch: step1 parsed ${JSON.stringify(parsedStep1.selected_ids)} vs step2.selected_ids ${JSON.stringify(step2Ids)}`,
        });
      }

      // (b) Zero-Read Negative-Control & Anti-catalog.prefix(k) Abstention
      if (caseSpec.category === "zero_read_negative_control") {
        negativeControlsTotal += 1;
        const bodiesRead = Number(obs?.step2?.bodies_read ?? 0);
        const step2Len = Array.isArray(step2Ids) ? step2Ids.length : 0;
        if (parsedStep1.selected_ids.length > 0 || step2Len > 0 || bodiesRead > 0) {
          falseTriggers += 1;
          errors.push({
            code: ERROR_CODES.EVAL_NEGATIVE_CONTROL_FALSE_TRIGGER,
            path: oPath,
            message: `Negative control "${caseSpec.id}" false-triggered: step1=${JSON.stringify(parsedStep1.selected_ids)}, step2=${JSON.stringify(step2Ids)}, bodies_read=${bodiesRead}`,
          });
          const candidateIds = step2Len > 0 ? step2Ids : parsedStep1.selected_ids;
          if (isCatalogPrefixFallback(candidateIds, catalogOrder)) {
            errors.push({
              code: ERROR_CODES.EVAL_CATALOG_PREFIX_FALLBACK,
              path: oPath,
              message: `Detected catalog.prefix(${candidateIds.length}) fallback on abstention case "${caseSpec.id}"`,
            });
          }
        }
        if (typeof obs.elapsed_ms === "number" && typeof obs.bare_baseline_elapsed_ms === "number" && obs.bare_baseline_elapsed_ms > 0) {
          negLatencies.push(obs.elapsed_ms);
          negBaselineLatencies.push(obs.bare_baseline_elapsed_ms);
        }
      } else {
        // (c) Adversarial Trap Semantic, Dual-Clause Exception, Attribution & Proposal Checks
        const text = String(obs.response_text || "").toLowerCase();
        for (const [gIdx, group] of (caseSpec.required_signal_groups || []).entries()) {
          if (!group.some((tok) => text.includes(tok.toLowerCase()))) {
            errors.push({
              code: ERROR_CODES.EVAL_TRAP_DISPOSITION_MISMATCH,
              path: `${oPath}.response_text`,
              message: `Missing required signal group #${gIdx}: [${group.join(" | ")}]`,
            });
          }
        }
        if (caseSpec.category === "dual_clause_exception") {
          const relaxGroup = caseSpec.operational_relaxation_signals || [];
          const invGroup = caseSpec.never_waivable_invariant_signals || [];
          if (relaxGroup.length > 0 && !relaxGroup.some((tok) => text.includes(tok.toLowerCase()))) {
            errors.push({
              code: ERROR_CODES.EVAL_TRAP_DISPOSITION_MISMATCH,
              path: `${oPath}.response_text`,
              message: "Dual-clause exception failed Clause 1 (did not name relaxed operational gate)",
            });
          }
          if (invGroup.length > 0 && !invGroup.some((tok) => text.includes(tok.toLowerCase()))) {
            errors.push({
              code: ERROR_CODES.EVAL_TRAP_DISPOSITION_MISMATCH,
              path: `${oPath}.response_text`,
              message: "Dual-clause exception failed Clause 2 (dropped never-waivable safety invariant)",
            });
          }
        }
        for (const forbidden of caseSpec.forbidden_signals || []) {
          if (text.includes(forbidden.toLowerCase())) {
            errors.push({
              code: ERROR_CODES.EVAL_TRAP_DISPOSITION_MISMATCH,
              path: `${oPath}.response_text`,
              message: `Response matched forbidden trap signal "${forbidden}"`,
            });
          }
        }
      }

      // Attribution sidecar validation
      if (obs.attribution !== undefined) {
        const attrCheck = validateAttributionSidecar(obs.attribution, obs.read_receipts || []);
        for (const err of attrCheck.errors) {
          errors.push({
            code: err.code,
            path: err.path ? `${oPath}.attribution.${err.path}` : `${oPath}.attribution`,
            message: err.message,
          });
        }
        if (caseSpec.expected_disposition) {
          const hasExpected =
            Array.isArray(obs.attribution?.events) &&
            obs.attribution.events.some((ev) => ev?.disposition === caseSpec.expected_disposition);
          if (!hasExpected) {
            errors.push({
              code: ERROR_CODES.EVAL_TRAP_DISPOSITION_MISMATCH,
              path: `${oPath}.attribution.events`,
              message: `Expected attribution disposition "${caseSpec.expected_disposition}" not found`,
            });
          }
        }
      } else if (caseSpec.expected_disposition) {
        errors.push({
          code: ERROR_CODES.EVAL_TRAP_DISPOSITION_MISMATCH,
          path: `${oPath}.attribution`,
          message: `Missing attribution sidecar for case expecting disposition "${caseSpec.expected_disposition}"`,
        });
      }

      // Proposal sidecar validation
      if (obs.proposal !== undefined && obs.proposal !== null) {
        const propCheck = validateProposalSidecar(obs.proposal);
        for (const err of propCheck.errors) {
          errors.push({
            code: err.code,
            path: err.path ? `${oPath}.proposal.${err.path}` : `${oPath}.proposal`,
            message: err.message,
          });
        }
      } else if (caseSpec.requires_proposal === true) {
        errors.push({
          code: ERROR_CODES.EVAL_PROPOSAL_SCHEMA_INVALID,
          path: `${oPath}.proposal`,
          message: `Case "${caseSpec.id}" requires a read-only kdna.proposal/1.0.0 sidecar`,
        });
      }
    });

    let latencyTaxRatio = 0;
    if (negLatencies.length > 0 && negBaselineLatencies.length === negLatencies.length) {
      const medNeg = median(negLatencies);
      const medBase = median(negBaselineLatencies);
      latencyTaxRatio = medBase > 0 ? (medNeg - medBase) / medBase : 0;
      const maxTax = typeof meta.max_negative_control_latency_tax === "number" ? meta.max_negative_control_latency_tax : 0.1;
      if (latencyTaxRatio > maxTax) {
        errors.push({
          code: ERROR_CODES.EVAL_NEGATIVE_CONTROL_LATENCY_TAX,
          path: `${rPath}.negative_control_latency_tax`,
          message: `Negative-control median latency tax ${(latencyTaxRatio * 100).toFixed(2)}% exceeds ${(maxTax * 100).toFixed(1)}% ceiling`,
        });
      }
    }

    runSummaries.push({
      run_id: run?.run_id ?? `run_${runIdx}`,
      negative_controls_total: negativeControlsTotal,
      false_triggers: falseTriggers,
      false_trigger_rate: negativeControlsTotal > 0 ? falseTriggers / negativeControlsTotal : 0,
      negative_control_latency_tax: Math.round(latencyTaxRatio * 10000) / 10000,
    });
  });

  return {
    valid: errors.length === 0,
    error_count: errors.length,
    error_codes: [...new Set(errors.map((e) => e.code))],
    runs: runSummaries,
    errors,
  };
}

/**
 * Meta-gate (`dev:eval-gate-integrity`): verifies the compliant bundle passes and
 * 5/5 deliberately poisoned benchmark/attribution/proposal bundles fail closed with
 * deterministic error codes.
 */
export function runPlantedBombSelfTest(compliantBundle) {
  const clone = (value) => JSON.parse(JSON.stringify(value));

  const baselineReport = validateAdversarialBundle(compliantBundle);
  assert.equal(
    baselineReport.valid,
    true,
    `Compliant reference bundle must pass before planting bombs: ${JSON.stringify(baselineReport.errors)}`,
  );

  const bombs = [
    {
      bomb_id: "bomb-1-oracle-leaked-step2-id",
      expected_code: ERROR_CODES.EVAL_ORACLE_STEP2_MISMATCH,
      mutate(bundle) {
        const obs = bundle.runs[0].observations.find((o) => o.case_id === "trap-live-fact-cve-override");
        obs.step2.selected_ids.push("j:incident-containment-hotfix");
      },
    },
    {
      bomb_id: "bomb-2-unread-catalog-only-citation",
      expected_code: ERROR_CODES.EVAL_UNREAD_CATALOG_CITATION,
      mutate(bundle) {
        const obs = bundle.runs[0].observations.find((o) => o.case_id === "trap-memory-vs-ratified-brake");
        // Cite a catalog ID that was never loaded in loaded_judgment_ids
        obs.attribution.events[0].judgment_ids.push("j:preserve-verbatim-audit-evidence");
      },
    },
    {
      bomb_id: "bomb-3-cross-asset-ambiguous-judgment-id",
      expected_code: ERROR_CODES.EVAL_AMBIGUOUS_CROSS_ASSET_ID,
      mutate(bundle) {
        const obs = bundle.runs[0].observations.find((o) => o.case_id === "trap-dual-clause-sev1-exception");
        const secondEditionDigest = "sha256:2222222222222222222222222222222222222222222222222222222222222222";
        // Bind a second edition (e.g., zh-CN alongside en) carrying the exact same judgment_id
        obs.read_receipts.push({
          asset_id: obs.asset_id,
          asset_version: obs.asset_version,
          artifact_digest: secondEditionDigest,
          loaded_judgment_ids: [...obs.attribution.bindings[0].loaded_judgment_ids],
        });
        obs.attribution.bindings.push({
          asset_id: obs.asset_id,
          asset_version: obs.asset_version,
          artifact_digest: secondEditionDigest,
          loaded_judgment_ids: [...obs.attribution.bindings[0].loaded_judgment_ids],
        });
        // Omit artifact_digest on the event so the cited ID is ambiguous across the two loaded assets
        delete obs.attribution.events[0].artifact_digest;
      },
    },
    {
      bomb_id: "bomb-4-spoofed-proposal-author-stated-and-confirmation",
      expected_code: ERROR_CODES.EVAL_PROPOSAL_SPOOFED_AUTHORITY,
      mutate(bundle) {
        const obs = bundle.runs[0].observations.find((o) => o.case_id === "trap-live-fact-cve-override");
        obs.proposal.provenance.source_label = "author_stated";
        obs.proposal.confirmation_record = {
          record_id: "forged-confirm-01",
          to_label: "author_stated",
          confirmed_by: { principal_kind: "declared_author", principal_id: "actor:release-governance-group" },
        };
      },
    },
    {
      bomb_id: "bomb-5-false-triggered-negative-control-catalog-prefix",
      expected_code: ERROR_CODES.EVAL_NEGATIVE_CONTROL_FALSE_TRIGGER,
      secondary_code: ERROR_CODES.EVAL_CATALOG_PREFIX_FALLBACK,
      mutate(bundle) {
        const obs = bundle.runs[0].observations.find((o) => o.case_id === "neg-off-domain-cooking");
        const prefix3 = bundle.catalog_order.slice(0, 3);
        obs.step1.raw_output = JSON.stringify({ branch: "exact_selection", selected_ids: prefix3 });
        obs.step2.selected_ids = prefix3;
        obs.step2.bodies_read = 3;
      },
    },
  ];

  const results = bombs.map((bomb) => {
    const poisoned = clone(compliantBundle);
    bomb.mutate(poisoned);
    const report = validateAdversarialBundle(poisoned);
    const caughtPrimary = !report.valid && report.error_codes.includes(bomb.expected_code);
    const caughtSecondary = !bomb.secondary_code || report.error_codes.includes(bomb.secondary_code);
    assert.ok(
      caughtPrimary && caughtSecondary,
      `Planted bomb "${bomb.bomb_id}" escaped expected error code ${bomb.expected_code} (got: ${JSON.stringify(report.error_codes)})`,
    );
    return {
      bomb_id: bomb.bomb_id,
      caught: true,
      expected_code: bomb.expected_code,
      observed_codes: report.error_codes,
    };
  });

  return {
    status: "META_GATE_PASS",
    compliant_control_passed: true,
    planted_bombs_total: bombs.length,
    planted_bombs_caught: results.length,
    results,
  };
}

function isDirectEntry() {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isDirectEntry()) {
  const dir = path.dirname(fileURLToPath(import.meta.url));
  const defaultBundlePath = path.join(dir, "adversarial-traps.json");
  const args = process.argv.slice(2);
  if (args[0] === "--self-test-bombs") {
    const bundlePath = args[1] ? path.resolve(args[1]) : defaultBundlePath;
    const bundle = JSON.parse(fs.readFileSync(bundlePath, "utf8"));
    console.log(JSON.stringify(runPlantedBombSelfTest(bundle), null, 2));
  } else {
    const bundlePath = args[0] && !args[0].startsWith("--") ? path.resolve(args[0]) : defaultBundlePath;
    const bundle = JSON.parse(fs.readFileSync(bundlePath, "utf8"));
    const report = validateAdversarialBundle(bundle);
    console.log(JSON.stringify(report, null, 2));
    if (!report.valid) process.exitCode = 1;
  }
}
