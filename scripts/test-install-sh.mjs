import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
const INSTALL_SH = path.join(REPO_ROOT, 'install.sh');

function runInstall(args, envOverrides = {}) {
  return spawnSync('bash', [INSTALL_SH, ...args], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    env: { ...process.env, ...envOverrides },
  });
}

const EXCLUDED_CREATOR_FILES = [
  ['references', 'current-studio-binding.json'],
  ['references', 'component-creation-draft.md'],
  ['references', 'studio-protected-host.md'],
  ['references', 'terminal-session.md'],
  ['scripts', 'check-studio-cli-binding.mjs'],
  ['scripts', 'studio-local-launcher.cjs'],
  ['scripts', 'studio-local-launcher.test.cjs'],
  ['scripts', 'studio-protected-host.cjs'],
  ['scripts', 'studio-protected-host.test.cjs'],
  ['scripts', 'native-asset-review.test.mjs'],
  ['scripts', 'fixtures', 'partial-write-preload.cjs'],
];

test('install.sh --dir installs kdna-loader and active kdna-creator files without dead Studio/test files', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kdna-install-sh-'));
  const targetDir = path.join(tmpRoot, 'skills');

  try {
    const first = runInstall(['--dir', targetDir]);
    assert.equal(first.status, 0, first.stdout + first.stderr);
    assert.equal(fs.existsSync(path.join(targetDir, 'kdna-loader', 'SKILL.md')), true);
    assert.equal(fs.existsSync(path.join(targetDir, 'kdna-loader', 'references', 'cli-and-mcp-workflows.md')), true);
    assert.equal(fs.existsSync(path.join(targetDir, 'kdna-loader', 'references', 'multi-asset-and-epistemic-rules.md')), true);
    assert.equal(fs.existsSync(path.join(targetDir, 'kdna-creator', 'SKILL.md')), true);
    assert.equal(fs.existsSync(path.join(targetDir, 'kdna-creator', 'references', 'authoring-and-protection.md')), true);
    assert.equal(fs.existsSync(path.join(targetDir, 'kdna-creator', 'references', 'co-creation-craft.md')), true);
    assert.equal(fs.existsSync(path.join(targetDir, 'kdna-creator', 'references', 'draft-schema-and-methods.md')), true);
    assert.equal(fs.existsSync(path.join(targetDir, 'kdna-creator', 'references', 'native-asset-authoring.md')), true);
    assert.equal(fs.existsSync(path.join(targetDir, 'kdna-creator', 'references', 'taste-and-design-md.md')), true);
    assert.equal(fs.existsSync(path.join(targetDir, 'kdna-creator', 'scripts', 'native-asset-review.mjs')), true);
    assert.equal(fs.existsSync(path.join(targetDir, 'kdna-creator', 'agents', 'openai.yaml')), true);

    for (const segments of EXCLUDED_CREATOR_FILES) {
      assert.equal(
        fs.existsSync(path.join(targetDir, 'kdna-creator', ...segments)),
        false,
        `expected excluded file not to be installed: ${segments.join('/')}`
      );
    }

    // Re-running with identical files exits 0 without error
    const second = runInstall(['--dir', targetDir]);
    assert.equal(second.status, 0, second.stdout + second.stderr);
    assert.match(second.stdout, /already has the exact selected KDNA Skill files/);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('install.sh refuses modified destination files with exit 2 until --force is given', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kdna-install-conflict-'));
  const targetDir = path.join(tmpRoot, 'skills');

  try {
    assert.equal(runInstall(['--dir', targetDir]).status, 0);
    const craftFile = path.join(targetDir, 'kdna-creator', 'references', 'co-creation-craft.md');
    const originalContent = fs.readFileSync(craftFile, 'utf8');
    fs.writeFileSync(craftFile, originalContent + '\n<!-- local edit -->\n', 'utf8');

    const refused = runInstall(['--dir', targetDir]);
    assert.equal(refused.status, 2, refused.stdout + refused.stderr);
    assert.match(refused.stderr, /diff -u/);
    assert.match(fs.readFileSync(craftFile, 'utf8'), /<!-- local edit -->/);

    const forced = runInstall(['--dir', targetDir, '--force']);
    assert.equal(forced.status, 0, forced.stdout + forced.stderr);
    assert.equal(fs.readFileSync(craftFile, 'utf8'), originalContent);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('install.sh supports all 6 Host flags under isolated HOME, --only filter, and rejects multiple Hosts', () => {
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'kdna-install-home-'));
  try {
    const hostTargets = [
      ['--claude', ['.claude', 'skills']],
      ['--codex', ['.codex', 'skills']],
      ['--cursor', ['.cursor', 'skills']],
      ['--opencode', ['.agents', 'skills']],
      ['--copilot', ['.agents', 'skills']],
      ['--antigravity', ['.gemini', 'config', 'skills']],
      ['--workbuddy', ['.workbuddy', 'skills']],
    ];
    for (const [flag, relSegments] of hostTargets) {
      const res = runInstall([flag], { HOME: fakeHome });
      assert.equal(res.status, 0, `${flag}: ${res.stdout}${res.stderr}`);
      const base = path.join(fakeHome, ...relSegments);
      assert.equal(fs.existsSync(path.join(base, 'kdna-loader', 'SKILL.md')), true, `${flag} loader`);
      assert.equal(fs.existsSync(path.join(base, 'kdna-creator', 'SKILL.md')), true, `${flag} creator`);
      assert.equal(fs.existsSync(path.join(base, 'kdna-creator', 'references', 'authoring-and-protection.md')), true, `${flag} protection ref`);
      assert.equal(fs.existsSync(path.join(base, 'kdna-creator', 'references', 'draft-schema-and-methods.md')), true, `${flag} schema ref`);
    }

    const onlyHome = fs.mkdtempSync(path.join(os.tmpdir(), 'kdna-install-only-'));
    try {
      const agy = runInstall(['--antigravity', '--only', 'loader'], { HOME: onlyHome });
      assert.equal(agy.status, 0, agy.stdout + agy.stderr);
      assert.equal(fs.existsSync(path.join(onlyHome, '.gemini', 'config', 'skills', 'kdna-loader', 'SKILL.md')), true);
      assert.equal(fs.existsSync(path.join(onlyHome, '.gemini', 'config', 'skills', 'kdna-creator', 'SKILL.md')), false);
    } finally {
      fs.rmSync(onlyHome, { recursive: true, force: true });
    }

    const multi = runInstall(['--claude', '--codex'], { HOME: fakeHome });
    assert.equal(multi.status, 1);
  } finally {
    fs.rmSync(fakeHome, { recursive: true, force: true });
  }
});

test('install.sh --check detects legacy 0.42.0-rc.local-agent.1 drift/orphans and --upgrade cleanly prunes them', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kdna-install-upgrade-'));
  const targetDir = path.join(tmpRoot, 'skills');

  try {
    // Seed a realistic legacy 0.42.0-rc.local-agent.1 + Studio 0.5.0 installed skill directory
    const seedFile = (rel, content) => {
      const full = path.join(targetDir, rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, content, 'utf8');
    };

    seedFile(
      'kdna-loader/SKILL.md',
      '---\nname: kdna-loader\ndescription: Legacy RC loader bound to 0.42.0-rc.local-agent.1\n---\n\n# Legacy KDNA Loader\n'
    );
    seedFile(
      'kdna-loader/scripts/verify-cli-installation.mjs',
      '// legacy 0.42.0-rc.local-agent.1 verification helper\n'
    );
    seedFile(
      'kdna-loader/references/current-cli-binding.json',
      JSON.stringify({ cli_version: '0.42.0-rc.local-agent.1' }, null, 2) + '\n'
    );
    seedFile(
      'kdna-creator/SKILL.md',
      '---\nname: kdna-creator\ndescription: Legacy Studio 0.5.0 creator\n---\n\n# Legacy KDNA Creator\n'
    );
    seedFile('kdna-creator/references/component-creation-draft.md', '# retired\n');
    seedFile('kdna-creator/references/current-studio-binding.json', '{"studio":"0.5.0"}\n');
    seedFile('kdna-creator/references/guide-source-binding.json', '{"legacy":true}\n');
    seedFile('kdna-creator/references/local-password-and-review.md', '# retired\n');
    seedFile('kdna-creator/references/terminal-api.md', '# retired\n');
    seedFile('kdna-creator/references/terminal-session.md', '# retired\n');
    seedFile('kdna-creator/scripts/verify-studio-installation.mjs', '// retired\n');
    seedFile('kdna-creator/scripts/fixtures/partial-write-preload.cjs', '// retired\n');

    // 1. --check flags version drift, missing active files, and orphaned legacy files without mutating disk
    const checkBefore = runInstall(['--dir', targetDir, '--check']);
    assert.equal(checkBefore.status, 2, checkBefore.stdout + checkBefore.stderr);
    assert.match(checkBefore.stderr, /kdna-loader: version drift detected/);
    assert.match(checkBefore.stderr, /kdna-creator: version drift detected/);
    assert.match(checkBefore.stderr, /kdna-loader\/scripts\/verify-cli-installation\.mjs/);
    assert.match(checkBefore.stderr, /kdna-loader\/references\/current-cli-binding\.json/);
    assert.match(checkBefore.stderr, /kdna-creator\/references\/current-studio-binding\.json/);
    assert.match(checkBefore.stderr, /Re-run with --upgrade/);
    // Confirm --check was strictly read-only
    assert.equal(fs.existsSync(path.join(targetDir, 'kdna-loader', 'scripts', 'verify-cli-installation.mjs')), true);

    // 2. --upgrade replaces active skills and cleanly prunes all known legacy orphaned files + empty dirs
    const upgraded = runInstall(['--dir', targetDir, '--upgrade']);
    assert.equal(upgraded.status, 0, upgraded.stdout + upgraded.stderr);
    assert.match(upgraded.stdout, /pruned 10 legacy file\(s\)/);

    for (const rel of [
      'kdna-loader/scripts/verify-cli-installation.mjs',
      'kdna-loader/references/current-cli-binding.json',
      'kdna-creator/references/component-creation-draft.md',
      'kdna-creator/references/current-studio-binding.json',
      'kdna-creator/references/guide-source-binding.json',
      'kdna-creator/references/local-password-and-review.md',
      'kdna-creator/references/terminal-api.md',
      'kdna-creator/references/terminal-session.md',
      'kdna-creator/scripts/verify-studio-installation.mjs',
      'kdna-creator/scripts/fixtures/partial-write-preload.cjs',
    ]) {
      assert.equal(fs.existsSync(path.join(targetDir, rel)), false, `expected orphan pruned: ${rel}`);
    }
    assert.equal(fs.existsSync(path.join(targetDir, 'kdna-loader', 'scripts')), false);
    assert.equal(fs.existsSync(path.join(targetDir, 'kdna-loader', 'references', 'cli-and-mcp-workflows.md')), true);
    assert.equal(fs.existsSync(path.join(targetDir, 'kdna-loader', 'references', 'multi-asset-and-epistemic-rules.md')), true);
    assert.equal(fs.existsSync(path.join(targetDir, 'kdna-creator', 'scripts', 'fixtures')), false);

    // Upgraded files match upstream checkout byte-for-byte with version & cli_target frontmatter
    const upgradedLoader = fs.readFileSync(path.join(targetDir, 'kdna-loader', 'SKILL.md'), 'utf8');
    const sourceLoader = fs.readFileSync(path.join(REPO_ROOT, 'kdna-loader', 'SKILL.md'), 'utf8');
    assert.equal(upgradedLoader, sourceLoader);
    assert.match(upgradedLoader, /^---\n[\s\S]*?\bversion:\s*0\.50\.0\b[\s\S]*?\bcli_target:\s*"@aikdna\/kdna-cli@0\.50\.0"[\s\S]*?\n---/);

    const upgradedCreator = fs.readFileSync(path.join(targetDir, 'kdna-creator', 'SKILL.md'), 'utf8');
    const sourceCreator = fs.readFileSync(path.join(REPO_ROOT, 'kdna-creator', 'SKILL.md'), 'utf8');
    assert.equal(upgradedCreator, sourceCreator);
    assert.match(upgradedCreator, /^---\n[\s\S]*?\bversion:\s*0\.50\.0\b[\s\S]*?\bcli_target:\s*"@aikdna\/kdna-cli@0\.50\.0"[\s\S]*?\n---/);

    // 3. Post-upgrade --check exits 0 cleanly
    const checkAfter = runInstall(['--dir', targetDir, '--check']);
    assert.equal(checkAfter.status, 0, checkAfter.stdout + checkAfter.stderr);
    assert.match(checkAfter.stdout, /is up to date/);

    // 4. Re-running --upgrade when already clean exits 0 cleanly
    const upgradeAgain = runInstall(['--dir', targetDir, '--upgrade']);
    assert.equal(upgradeAgain.status, 0, upgradeAgain.stdout + upgradeAgain.stderr);
    assert.match(upgradeAgain.stdout, /already has the exact selected KDNA Skill files/);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('install.sh rejects mutually exclusive --check combinations and scopes --only --upgrade cleanly', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kdna-install-flags-'));
  const targetDir = path.join(tmpRoot, 'skills');

  try {
    assert.equal(runInstall(['--dir', targetDir, '--check', '--upgrade']).status, 1);
    assert.equal(runInstall(['--dir', targetDir, '--check', '--force']).status, 1);

    // Seed orphans in both loader and creator, plus a non-legacy user note
    fs.mkdirSync(path.join(targetDir, 'kdna-loader', 'scripts'), { recursive: true });
    fs.mkdirSync(path.join(targetDir, 'kdna-creator', 'references'), { recursive: true });
    fs.writeFileSync(path.join(targetDir, 'kdna-loader', 'scripts', 'verify-cli-installation.mjs'), '// old\n');
    fs.writeFileSync(path.join(targetDir, 'kdna-loader', 'scripts', 'custom-note.txt'), 'keep me\n');
    fs.writeFileSync(path.join(targetDir, 'kdna-creator', 'references', 'current-studio-binding.json'), '{}\n');

    // --only loader --upgrade prunes loader orphan, preserves custom user file, and leaves creator untouched
    const loaderOnly = runInstall(['--dir', targetDir, '--only', 'loader', '--upgrade']);
    assert.equal(loaderOnly.status, 0, loaderOnly.stdout + loaderOnly.stderr);
    assert.equal(fs.existsSync(path.join(targetDir, 'kdna-loader', 'scripts', 'verify-cli-installation.mjs')), false);
    assert.equal(fs.existsSync(path.join(targetDir, 'kdna-loader', 'scripts', 'custom-note.txt')), true);
    assert.equal(fs.existsSync(path.join(targetDir, 'kdna-creator', 'references', 'current-studio-binding.json')), true);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('install.sh fails closed on file, dangling, and directory symlinks without writing through them', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kdna-install-symlink-'));
  const outsideDir = path.join(tmpRoot, 'outside');
  fs.mkdirSync(outsideDir, { recursive: true });

  try {
    // 1. Pre-existing symlink pointing to an outside regular file
    const fileTargetDir = path.join(tmpRoot, 'skills-file-link');
    const victimFile = path.join(outsideDir, 'victim.txt');
    const sentinel = 'ORIGINAL_SENTINEL_DO_NOT_OVERWRITE\n';
    fs.writeFileSync(victimFile, sentinel, 'utf8');
    fs.mkdirSync(path.join(fileTargetDir, 'kdna-loader'), { recursive: true });
    fs.symlinkSync(victimFile, path.join(fileTargetDir, 'kdna-loader', 'SKILL.md'));

    for (const extraArgs of [[], ['--force'], ['--upgrade'], ['--check']]) {
      const res = runInstall(['--dir', fileTargetDir, '--only', 'loader', ...extraArgs]);
      assert.equal(res.status, 2, `file symlink (${extraArgs.join(' ')}): ${res.stdout}${res.stderr}`);
      assert.match(res.stderr, /symlink \(refused\)/);
      assert.equal(fs.readFileSync(victimFile, 'utf8'), sentinel);
    }

    // 2. Pre-existing dangling symlink pointing to a non-existent outside path
    const danglingTargetDir = path.join(tmpRoot, 'skills-dangling-link');
    const nonExistentOutside = path.join(outsideDir, 'must-not-be-created.txt');
    fs.mkdirSync(path.join(danglingTargetDir, 'kdna-loader'), { recursive: true });
    fs.symlinkSync(nonExistentOutside, path.join(danglingTargetDir, 'kdna-loader', 'SKILL.md'));

    for (const extraArgs of [[], ['--force'], ['--upgrade'], ['--check']]) {
      const res = runInstall(['--dir', danglingTargetDir, '--only', 'loader', ...extraArgs]);
      assert.equal(res.status, 2, `dangling symlink (${extraArgs.join(' ')}): ${res.stdout}${res.stderr}`);
      assert.match(res.stderr, /symlink \(refused\)/);
      assert.equal(fs.existsSync(nonExistentOutside), false);
    }

    // 3. Pre-existing directory symlink for a skill folder
    const dirLinkTargetDir = path.join(tmpRoot, 'skills-dir-link');
    const outsideSkillDir = path.join(outsideDir, 'redirected-loader');
    fs.mkdirSync(outsideSkillDir, { recursive: true });
    fs.mkdirSync(dirLinkTargetDir, { recursive: true });
    fs.symlinkSync(outsideSkillDir, path.join(dirLinkTargetDir, 'kdna-loader'));

    for (const extraArgs of [[], ['--force'], ['--upgrade'], ['--check']]) {
      const res = runInstall(['--dir', dirLinkTargetDir, '--only', 'loader', ...extraArgs]);
      assert.equal(res.status, 2, `dir symlink (${extraArgs.join(' ')}): ${res.stdout}${res.stderr}`);
      assert.match(res.stderr, /symlink \(refused\)/);
      assert.equal(fs.existsSync(path.join(outsideSkillDir, 'SKILL.md')), false);
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('install.sh --antigravity works alongside legacy ~/.gemini/antigravity/skills symlink while still refusing symlinks at ~/.gemini/config/skills', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kdna-install-agy-'));
  try {
    // 1. Real Antigravity layout: ~/.gemini/config/skills is canonical, ~/.gemini/antigravity/skills is a symlink to it
    const realHome = path.join(tmpRoot, 'real-agy-home');
    const canonicalSkills = path.join(realHome, '.gemini', 'config', 'skills');
    const legacyDir = path.join(realHome, '.gemini', 'antigravity');
    fs.mkdirSync(canonicalSkills, { recursive: true });
    fs.mkdirSync(legacyDir, { recursive: true });
    fs.symlinkSync(canonicalSkills, path.join(legacyDir, 'skills'));

    const installed = runInstall(['--antigravity'], { HOME: realHome });
    assert.equal(installed.status, 0, installed.stdout + installed.stderr);
    assert.equal(fs.existsSync(path.join(canonicalSkills, 'kdna-loader', 'SKILL.md')), true);
    assert.equal(fs.existsSync(path.join(canonicalSkills, 'kdna-creator', 'SKILL.md')), true);

    const checked = runInstall(['--antigravity', '--check'], { HOME: realHome });
    assert.equal(checked.status, 0, checked.stdout + checked.stderr);
    assert.match(checked.stdout, /is up to date/);

    // 2. Malicious/unowned symlink at canonical ~/.gemini/config/skills MUST still be refused (exit 2)
    const evilHome = path.join(tmpRoot, 'evil-agy-home');
    const outsideVictim = path.join(tmpRoot, 'outside-victim');
    fs.mkdirSync(outsideVictim, { recursive: true });
    fs.mkdirSync(path.join(evilHome, '.gemini', 'config'), { recursive: true });
    fs.symlinkSync(outsideVictim, path.join(evilHome, '.gemini', 'config', 'skills'));

    for (const extraArgs of [[], ['--check'], ['--force'], ['--upgrade']]) {
      const res = runInstall(['--antigravity', ...extraArgs], { HOME: evilHome });
      assert.equal(res.status, 2, `antigravity root symlink (${extraArgs.join(' ')}): ${res.stdout}${res.stderr}`);
      assert.match(res.stderr, /Destination skills root is a symlink \(refused\)/);
      assert.deepEqual(fs.readdirSync(outsideVictim), []);
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('install.sh --check detects 0.47.3 and unversioned ancient kdna-loader copies, and --upgrade replaces them cleanly while preserving unrelated skills', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kdna-install-drift-'));
  try {
    // 1. Simulate 0.47.3 bulky single-file kdna-loader + unrelated user skill
    const claudeHome = path.join(tmpRoot, 'claude-home');
    const claudeLoader = path.join(claudeHome, '.claude', 'skills', 'kdna-loader');
    const otherSkill = path.join(claudeHome, '.claude', 'skills', 'custom-user-skill');
    fs.mkdirSync(claudeLoader, { recursive: true });
    fs.mkdirSync(otherSkill, { recursive: true });
    fs.writeFileSync(
      path.join(claudeLoader, 'SKILL.md'),
      '---\nname: kdna-loader\nversion: 0.47.3\ncli_target: "@aikdna/kdna-cli@0.47.3"\n---\n# old 0.47.3\n' + 'x'.repeat(30000),
      'utf8',
    );
    fs.writeFileSync(path.join(otherSkill, 'SKILL.md'), '# Keep me\n', 'utf8');

    const checkOld = runInstall(['--claude', '--check'], { HOME: claudeHome });
    assert.equal(checkOld.status, 2, checkOld.stdout + checkOld.stderr);
    assert.match(checkOld.stderr, /version drift detected/);
    assert.match(checkOld.stderr, /0\.47\.3/);

    const upgradeOld = runInstall(['--claude', '--upgrade'], { HOME: claudeHome });
    assert.equal(upgradeOld.status, 0, upgradeOld.stdout + upgradeOld.stderr);
    assert.equal(runInstall(['--claude', '--check'], { HOME: claudeHome }).status, 0);
    assert.doesNotMatch(fs.readFileSync(path.join(claudeLoader, 'SKILL.md'), 'utf8'), /version:\s*0\.47\.3/);
    assert.equal(fs.readFileSync(path.join(otherSkill, 'SKILL.md'), 'utf8'), '# Keep me\n');

    // 2. Simulate unversioned ancient kdna-loader (kdna available / plan-load) with missing kdna-creator
    const cursorHome = path.join(tmpRoot, 'cursor-home');
    const cursorLoader = path.join(cursorHome, '.cursor', 'skills', 'kdna-loader');
    const cursorOther = path.join(cursorHome, '.cursor', 'skills', 'ecosystem-audit');
    fs.mkdirSync(cursorLoader, { recursive: true });
    fs.mkdirSync(cursorOther, { recursive: true });
    fs.writeFileSync(
      path.join(cursorLoader, 'SKILL.md'),
      '---\nname: kdna-loader\ndescription: ancient\n---\n```bash\nkdna available --json\nkdna plan-load\n```\n',
      'utf8',
    );
    fs.writeFileSync(path.join(cursorOther, 'SKILL.md'), '# Keep audit\n', 'utf8');

    const checkAncient = runInstall(['--cursor', '--check'], { HOME: cursorHome });
    assert.equal(checkAncient.status, 2, checkAncient.stdout + checkAncient.stderr);
    assert.match(checkAncient.stderr, /version=<missing>/);

    const upgradeAncient = runInstall(['--cursor', '--upgrade'], { HOME: cursorHome });
    assert.equal(upgradeAncient.status, 0, upgradeAncient.stdout + upgradeAncient.stderr);
    assert.equal(runInstall(['--cursor', '--check'], { HOME: cursorHome }).status, 0);
    const updatedCursorLoader = fs.readFileSync(path.join(cursorLoader, 'SKILL.md'), 'utf8');
    assert.doesNotMatch(updatedCursorLoader, /kdna available|kdna plan-load/);
    assert.equal(fs.existsSync(path.join(cursorHome, '.cursor', 'skills', 'kdna-creator', 'SKILL.md')), true);
    assert.equal(fs.readFileSync(path.join(cursorOther, 'SKILL.md'), 'utf8'), '# Keep audit\n');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
