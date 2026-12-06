#!/usr/bin/env node
/**
 * Fail-closed commit author/committer email hygiene guard for new PR/push commits.
 *
 * Blocks personal consumer email domains (qq.com, gmail.com, 163.com, etc.) and
 * requires GitHub noreply (@users.noreply.github.com / noreply@github.com) or
 * organization (@aikdna.com) addresses on newly introduced commits without
 * retroactively failing on historical commits.
 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHA_RE = /^[0-9a-f]{40}$/u;
const ZERO_SHA = '0'.repeat(40);

export const BLOCKED_PERSONAL_DOMAINS = new Set([
  'qq.com',
  'vip.qq.com',
  'foxmail.com',
  'gmail.com',
  'googlemail.com',
  '163.com',
  '126.com',
  'yeah.net',
  'sina.com',
  'sina.cn',
  'sohu.com',
  'aliyun.com',
  'icloud.com',
  'me.com',
  'mac.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'msn.com',
  'yahoo.com',
  'yahoo.co.jp',
  'proton.me',
  'protonmail.com',
  'pm.me',
  'aol.com',
  'yandex.com',
  'mail.com',
  'gmx.com',
  'fastmail.com',
]);

export const ALLOWED_EXACT_EMAILS = new Set([
  'noreply@github.com',
]);

export const ALLOWED_DOMAINS = new Set([
  'users.noreply.github.com',
  'aikdna.com',
]);

export function evaluateCommitEmail(rawEmail) {
  const email = String(rawEmail || '').trim().toLowerCase();
  const at = email.lastIndexOf('@');
  if (at <= 0 || at === email.length - 1 || email.includes(' ')) {
    return { ok: false, reason: 'invalid_email', email };
  }
  if (ALLOWED_EXACT_EMAILS.has(email)) {
    return { ok: true, email };
  }
  const domain = email.slice(at + 1);
  if (BLOCKED_PERSONAL_DOMAINS.has(domain)) {
    return { ok: false, reason: `blocked_personal_domain:${domain}`, email };
  }
  if (ALLOWED_DOMAINS.has(domain)) {
    return { ok: true, email };
  }
  return { ok: false, reason: `unapproved_domain:${domain}`, email };
}

export function verifyCommitEmailLines(lines) {
  const failures = [];
  for (const rawLine of lines) {
    const line = String(rawLine || '').trim();
    if (!line) continue;
    const [sha, authorEmail, committerEmail] = line.split('\t');
    for (const [role, email] of [['author', authorEmail], ['committer', committerEmail]]) {
      const verdict = evaluateCommitEmail(email);
      if (!verdict.ok) {
        failures.push({ sha, role, email: verdict.email, reason: verdict.reason });
      }
    }
  }
  return failures;
}

function runGit(args, cwd = REPO_ROOT) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function commitExists(ref, cwd = REPO_ROOT) {
  try {
    execFileSync('git', ['cat-file', '-e', `${ref}^{commit}`], { cwd, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

export function resolveCommitRange(argv = process.argv.slice(2), env = process.env, cwd = REPO_ROOT) {
  if (argv[0]) {
    return argv[0];
  }
  const eventName = env.GITHUB_EVENT_NAME || '';
  if (eventName === 'pull_request' && SHA_RE.test(env.PR_BASE_SHA || '') && SHA_RE.test(env.PR_HEAD_SHA || '')) {
    return `${env.PR_BASE_SHA}..${env.PR_HEAD_SHA}`;
  }
  if (eventName === 'push') {
    const before = env.PUSH_BEFORE_SHA || '';
    const after = env.GITHUB_SHA || 'HEAD';
    if (SHA_RE.test(before) && before !== ZERO_SHA && commitExists(before, cwd)) {
      return `${before}..${after}`;
    }
    if (commitExists('origin/main', cwd) && commitExists(after, cwd)) {
      const base = runGit(['merge-base', 'origin/main', after], cwd);
      if (base && base !== after) {
        return `${base}..${after}`;
      }
    }
    if (commitExists(`${after}^`, cwd)) {
      return `${after}^..${after}`;
    }
    return `${after} -n 1`;
  }
  if (commitExists('HEAD^', cwd)) {
    return 'HEAD^..HEAD';
  }
  return 'HEAD -n 1';
}

export function checkGitRange(rangeSpec, cwd = REPO_ROOT) {
  const args = ['log', '--format=%H%x09%ae%x09%ce'];
  if (rangeSpec.endsWith(' -n 1')) {
    args.push('-n', '1', rangeSpec.slice(0, -5));
  } else {
    args.push(rangeSpec);
  }
  const output = runGit(args, cwd);
  const lines = output ? output.split(/\r?\n/u).filter(Boolean) : [];
  const failures = verifyCommitEmailLines(lines);
  return { checkedCount: lines.length, failures, rangeSpec };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    const rangeSpec = resolveCommitRange();
    const { checkedCount, failures } = checkGitRange(rangeSpec);
    if (failures.length > 0) {
      for (const f of failures) {
        console.error(
          `Commit email rejected: ${f.sha} ${f.role} <${f.email}> (${f.reason}). ` +
          'Use a GitHub noreply address (*@users.noreply.github.com) or an @aikdna.com org email.',
        );
      }
      process.exitCode = 1;
    } else {
      console.log(`Commit email hygiene verified for ${checkedCount} commit(s) in range ${rangeSpec}.`);
    }
  } catch (error) {
    console.error(`Commit email check failed: ${error.message}`);
    process.exitCode = 1;
  }
}
