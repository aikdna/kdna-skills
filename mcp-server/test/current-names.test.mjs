import assert from 'node:assert/strict';
import test from 'node:test';
import { findCurrentNameResiduals } from '../../scripts/check-current-names.mjs';

test('current-name scanner rejects exact legacy and generation-style names', async (t) => {
  const hostile = [
    ['old profile', ['judgment-profile', '-v1'].join('')],
    ['old route', ['/v1', '/project'].join('')],
    ['old test path', ['mcp-', 'v1.test.mjs'].join('')],
    ['old capsule', ['kdna.context', '.capsule'].join('')],
    ['old manifest field', ['"kdna_', 'version"'].join('')],
    ['generation label', ['runtime-', 'v2'].join('')],
    ['bare generation label', ['V', '1'].join('')],
    ['camel generation label', ['runtime', 'V', '2'].join('')],
    ['spaced generation label', ['Runtime ', 'V', '3'].join(''), ['V', '3'].join('')],
    ['underscore generation label', ['thing_', 'v4'].join('')],
    ['zero bare generation label', ['V', '0'].join('')],
    ['zero camel generation label', ['runtime', 'V', '0'].join('')],
    ['zero suffix generation label', ['runtime-', 'v0'].join('')],
  ];
  for (const [name, token, observed = token] of hostile) {
    await t.test(name, () => {
      assert.deepEqual(findCurrentNameResiduals([{ path: 'hostile.txt', text: token }]), [
        { path: 'hostile.txt', token: observed },
      ]);
    });
  }
});

test('current-name scanner permits natural semantic versions and mandated MCP protocol versions', () => {
  assert.deepEqual(
    findCurrentNameResiduals([{
      path: 'current.txt',
      text: 'package 0.19.0, tag v0.4.2, protocolVersion 2024-11-05, AIKDNA ID, KDNA Reader v0.3.10, aikdna/kdna-reader, aikdna/kdna-reader-releases, kdna-reader-core, aikdna/kdna-work',
    }]),
    [],
  );
});

test('current-name scanner fails closed on planted private/retired repos, local machine paths, and retired brand names', async (t) => {
  const planted = [
    ['private iOS repo', 'see ' + ['aikdna/', 'aikdna', '-ios'].join(''), ['aikdna', '-ios'].join('')],
    ['archived private reader repo', 'clone ' + ['aikdna/', 'kdna-reader', '-archive'].join(''), ['kdna-reader', '-archive'].join('')],
    ['private library repo', ['aikdna/', 'kdna', '-library'].join(''), ['kdna', '-library'].join('')],
    ['private relay repo', ['kdna', 'work-relay'].join(''), ['kdna', 'work-relay'].join('')],
    ['private org path', ['gt', 'jl/', 'private-repo'].join(''), ['gt', 'jl/', 'private-repo'].join('')],
    ['legacy unhyphenated work repo', ['aikdna/', 'kdna', 'work'].join(''), ['kdna', 'work'].join('')],
    ['retired work releases repo', ['aikdna/', 'kdna-work', '-releases'].join(''), ['kdna-work', '-releases'].join('')],
    ['private account service repo', ['kdna', '-account', '-service'].join(''), ['kdna', '-account', '-service'].join('')],
    ['private website repo', ['kdna', '-website'].join(''), ['kdna', '-website'].join('')],
    ['private CN site repo', ['aikdna', '-cn'].join(''), ['aikdna', '-cn'].join('')],
    ['private internal whitepaper dir', ['kdna-internal', '-whitepaper'].join(''), ['kdna-internal', '-whitepaper'].join('')],
    ['local macOS home path', ['/Us', 'ers/', 'alice', '/work.kdna'].join(''), ['/Us', 'ers/', 'alice'].join('')],
    ['local private tmp path', ['/private', '/tmp/', 'scratch'].join(''), ['/private', '/tmp/', 'scratch'].join('')],
    ['retired identity brand', 'sign in with ' + ['KDNA', ' ID'].join(''), ['KDNA', ' ID'].join('')],
    ['internal redline code', 'enforces ' + ('RL' + '-09') + ' benchmark integrity gate', 'RL' + '-09'],
    ['internal sub-redline code', 'follows ' + ('RL' + '-08a') + ' public allowlist boundary', 'RL' + '-08a'],
  ];
  for (const [label, text, expectedFirstToken] of planted) {
    await t.test(label, () => {
      const found = findCurrentNameResiduals([{ path: 'planted.md', text }]);
      assert.ok(found.length >= 1, `expected planted leak "${label}" to be rejected`);
      assert.equal(found[0].path, 'planted.md');
      assert.equal(found[0].token, expectedFirstToken);
    });
  }
});
