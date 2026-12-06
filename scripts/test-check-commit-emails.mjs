import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  checkGitRange,
  evaluateCommitEmail,
  verifyCommitEmailLines,
} from './check-commit-emails.mjs';

test('evaluateCommitEmail allows GitHub noreply and @aikdna.com and blocks personal domains', () => {
  for (const good of [
    '283974009+aikdna@users.noreply.github.com',
    'AIKDNA@USERS.NOREPLY.GITHUB.COM',
    'noreply@github.com',
    'release@aikdna.com',
  ]) {
    assert.equal(evaluateCommitEmail(good).ok, true, `expected allowed: ${good}`);
  }

  for (const bad of [
    'dev@qq.com',
    'user@gmail.com',
    'user@163.com',
    'user@126.com',
    'user@foxmail.com',
    'user@icloud.com',
    'user@outlook.com',
    'user@hotmail.com',
    'user@example.org',
    'not-an-email',
  ]) {
    assert.equal(evaluateCommitEmail(bad).ok, false, `expected rejected: ${bad}`);
  }
});

test('checkGitRange checks only new commits in range without failing on historical commits', () => {
  const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'kdna-email-guard-'));
  const git = (args, env = {}) =>
    execFileSync('git', args, {
      cwd: tmpRepo,
      encoding: 'utf8',
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();

  try {
    git(['init', '-b', 'main']);
    // Historical commit with a legacy personal email (must NOT fail checks on later ranges)
    fs.writeFileSync(path.join(tmpRepo, 'a.txt'), 'historical\n');
    git(['add', 'a.txt']);
    git(['commit', '-m', 'historical commit'], {
      GIT_AUTHOR_NAME: 'Legacy',
      GIT_AUTHOR_EMAIL: 'legacy@gmail.com',
      GIT_COMMITTER_NAME: 'Legacy',
      GIT_COMMITTER_EMAIL: 'legacy@gmail.com',
    });
    const baseSha = git(['rev-parse', 'HEAD']);

    // Clean new commit using GitHub noreply
    fs.writeFileSync(path.join(tmpRepo, 'b.txt'), 'clean\n');
    git(['add', 'b.txt']);
    git(['commit', '-m', 'clean commit'], {
      GIT_AUTHOR_NAME: 'aikdna',
      GIT_AUTHOR_EMAIL: '283974009+aikdna@users.noreply.github.com',
      GIT_COMMITTER_NAME: 'aikdna',
      GIT_COMMITTER_EMAIL: '283974009+aikdna@users.noreply.github.com',
    });
    const cleanHead = git(['rev-parse', 'HEAD']);

    const passRes = checkGitRange(`${baseSha}..${cleanHead}`, tmpRepo);
    assert.equal(passRes.checkedCount, 1);
    assert.equal(passRes.failures.length, 0);

    // Bad new commit using personal committer email
    fs.writeFileSync(path.join(tmpRepo, 'c.txt'), 'bad\n');
    git(['add', 'c.txt']);
    git(['commit', '-m', 'bad committer'], {
      GIT_AUTHOR_NAME: 'aikdna',
      GIT_AUTHOR_EMAIL: '283974009+aikdna@users.noreply.github.com',
      GIT_COMMITTER_NAME: 'Personal',
      GIT_COMMITTER_EMAIL: 'person@qq.com',
    });
    const badHead = git(['rev-parse', 'HEAD']);

    const failRes = checkGitRange(`${cleanHead}..${badHead}`, tmpRepo);
    assert.equal(failRes.checkedCount, 1);
    assert.equal(failRes.failures.length, 1);
    assert.equal(failRes.failures[0].role, 'committer');
    assert.match(failRes.failures[0].reason, /blocked_personal_domain:qq\.com/);
  } finally {
    fs.rmSync(tmpRepo, { recursive: true, force: true });
  }
});

test('verifyCommitEmailLines catches both author and committer personal domains', () => {
  const failures = verifyCommitEmailLines([
    'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\tdev@foxmail.com\tuser@163.com',
  ]);
  assert.equal(failures.length, 2);
});
