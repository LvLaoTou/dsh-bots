import test from 'node:test';
import assert from 'node:assert/strict';
import { checkUpdate, decodeContents, isNewer, latestVersion, listVersions, parseVersion } from '../lib/update.mjs';

const b64 = (text) => Buffer.from(text, 'utf8').toString('base64');
const contents = (pkg) => ({ ok: true, json: async () => ({ content: b64(JSON.stringify(pkg)), encoding: 'base64' }) });

test('versions compare as numbers, not strings', () => {
  assert.deepEqual(parseVersion('v0.22.1'), [0, 22, 1]);
  assert.deepEqual(parseVersion('0.21.2-rc.1'), [0, 21, 2], 'a pre-release tail is ignored');
  assert.equal(parseVersion('nonsense'), null);
  assert.equal(isNewer('0.22.0', '0.21.2'), true);
  assert.equal(isNewer('0.9.0', '0.10.0'), false, '0.9 is older than 0.10');
  assert.equal(isNewer('0.21.2', '0.21.2'), false);
  assert.equal(isNewer('nonsense', '0.21.2'), false, 'an unreadable version is never newer');
  assert.equal(isNewer('0.22.0', 'nonsense'), true);
});

test('the version on main is read from its package.json, and its absence is not an error', async () => {
  assert.equal(decodeContents({ content: b64('{"version":"0.22.0"}') }), '{"version":"0.22.0"}');
  assert.equal(decodeContents({}), '');
  assert.equal(await latestVersion({ fetchImpl: async () => contents({ version: '0.22.0' }) }), '0.22.0');
  assert.equal(await latestVersion({ fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({}) }) }), null);
  assert.equal(await latestVersion({ fetchImpl: async () => { throw new Error('offline'); } }), null);
  assert.equal(await latestVersion({ fetchImpl: async () => ({ ok: true, json: async () => ({ content: b64('{}') }) }) }), null);
});

test('a check says which version is out and whether this install can take it', async () => {
  const behind = await checkUpdate({ current: '0.21.2', dir: 'C:/plugin', fetchImpl: async () => contents({ version: '0.22.0' }) });
  assert.deepEqual([behind.current, behind.latest, behind.behind, behind.method], ['0.21.2', '0.22.0', true, 'git']);
  const same = await checkUpdate({ current: '0.22.0', dir: 'C:/plugin', fetchImpl: async () => contents({ version: '0.22.0' }) });
  assert.equal(same.behind, false);
  // Without a folder there is nothing to pull: the panel says what to run instead.
  const manual = await checkUpdate({ current: '0.21.2', dir: '', fetchImpl: async () => contents({ version: '0.22.0' }) });
  assert.equal(manual.method, 'manual');
  // GitHub unreachable: no claim either way.
  const offline = await checkUpdate({ current: '0.21.2', dir: 'C:/plugin', fetchImpl: async () => { throw new Error('offline'); } });
  assert.deepEqual([offline.latest, offline.behind], ['', false]);
});

const tags = (...names) => ({ ok: true, json: async () => names.map((name) => ({ name, commit: { sha: 'x' } })) });

test('the releases come from the tag list, newest first, with only versions in it', async () => {
  const got = await listVersions({ fetchImpl: async () => tags('v0.9.0', 'v0.22.0', 'v0.21.2', 'nightly', 'v0.22.0') });
  assert.deepEqual(got, ['0.22.0', '0.21.2', '0.9.0'], 'sorted as numbers, a non-version tag and a repeat dropped');
  assert.deepEqual(await listVersions({ fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({}) }) }), []);
  assert.deepEqual(await listVersions({ fetchImpl: async () => { throw new Error('offline'); } }), []);
  assert.deepEqual(await listVersions({ fetchImpl: async () => ({ ok: true, json: async () => ({ message: 'Not Found' }) }) }), []);
});

test('a tag list decides the update, and main is only the fallback when there are no tags', async () => {
  const listed = await checkUpdate({ current: '0.21.2', dir: 'C:/p', fetchImpl: async () => tags('v0.22.0', 'v0.21.2') });
  assert.deepEqual([listed.latest, listed.behind, listed.versions], ['0.22.0', true, ['0.22.0', '0.21.2']]);
  // No tags yet: the version in package.json on main answers instead.
  const fallback = await checkUpdate({ current: '0.21.2', dir: 'C:/p', fetchImpl: async (url) => (String(url).includes('/tags') ? tags() : contents({ version: '0.22.0' })) });
  assert.deepEqual([fallback.latest, fallback.behind, fallback.versions], ['0.22.0', true, []]);
});