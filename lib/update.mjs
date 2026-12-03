/**
 * Is there a newer Bots than the one running, and can it be installed from here (Bots 0.22)?
 *
 * The panel's button asks GitHub for the version on `main`, compares it with the version this
 * process loaded, and — when the plugin is a git checkout — pulls it. Anything else (an npm
 * install, a tarball) is reported with the command to run instead, because guessing at another
 * machine's package manager is how a plugin breaks someone's profile.
 *
 * @module @kadaliao/dsh-bots/lib/update
 */

/** Where the plugin lives. */
export const REPO = 'LvLaoTou/dsh-bots';
export const BRANCH = 'main';

/** `0.21.2` → [0, 21, 2]; a `v` prefix and a pre-release tail are ignored. */
export function parseVersion(text) {
  const m = /^\s*v?(\d+)\.(\d+)\.(\d+)/i.exec(String(text ?? ''));
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** Whether `a` is a newer version than `b`; unreadable versions are never newer. */
export function isNewer(a, b) {
  const x = parseVersion(a);
  const y = parseVersion(b);
  if (!x) return false;
  if (!y) return true;
  for (let i = 0; i < 3; i += 1) {
    if (x[i] !== y[i]) return x[i] > y[i];
  }
  return false;
}

/** The package.json of the branch, as GitHub's contents API returns it (base64). */
export function decodeContents(body) {
  const raw = String(body?.content ?? '').replace(/\s+/g, '');
  if (!raw) return '';
  try {
    return Buffer.from(raw, 'base64').toString('utf8');
  } catch {
    return '';
  }
}

/**
 * The released versions, newest first: the repository's tags that parse as versions (Bots 0.22.1).
 * A tag is what "发版" means here, so the button reads them instead of hoping `main` is a release.
 *
 * @param {{fetchImpl?: typeof fetch, timeoutMs?: number, limit?: number}} [opts]
 * @returns {Promise<string[]>} newest first, `v` stripped; [] when it cannot be read or there are none
 */
export async function listVersions({ fetchImpl = globalThis.fetch, timeoutMs = 8000, limit = 50 } = {}) {
  if (typeof fetchImpl !== 'function') return [];
  try {
    const response = await fetchImpl(`https://api.github.com/repos/${REPO}/tags?per_page=${Math.max(1, Math.min(100, Number(limit) || 50))}`, {
      headers: { accept: 'application/vnd.github+json', 'user-agent': 'dsh-bots' },
      signal: AbortSignal.timeout(Math.max(1, Number(timeoutMs) || 8000)),
    });
    if (!response?.ok) return [];
    const list = await response.json();
    if (!Array.isArray(list)) return [];
    const seen = new Set();
    return list
      .map((t) => String(t?.name ?? '').trim())
      .filter((name) => {
        if (!parseVersion(name)) return false;
        const v = parseVersion(name).join('.');
        if (seen.has(v)) return false;
        seen.add(v);
        return true;
      })
      .map((name) => parseVersion(name).join('.'))
      .sort((a, b) => (isNewer(a, b) ? -1 : isNewer(b, a) ? 1 : 0));
  } catch {
    return [];
  }
}

/**
 * The version on `main` right now, or null when it cannot be read. The fallback for a repository
 * with no release tag yet.
 * @param {{fetchImpl?: typeof fetch, timeoutMs?: number}} [opts]
 */
export async function latestVersion({ fetchImpl = globalThis.fetch, timeoutMs = 8000 } = {}) {
  if (typeof fetchImpl !== 'function') return null;
  try {
    const response = await fetchImpl(`https://api.github.com/repos/${REPO}/contents/package.json?ref=${BRANCH}`, {
      headers: { accept: 'application/vnd.github+json', 'user-agent': 'dsh-bots' },
      signal: AbortSignal.timeout(Math.max(1, Number(timeoutMs) || 8000)),
    });
    if (!response?.ok) return null;
    const text = decodeContents(await response.json());
    const version = JSON.parse(text)?.version;
    return typeof version === 'string' && version.trim() ? version.trim() : null;
  } catch {
    return null;
  }
}

/**
 * What the panel's button shows: the running version, the released ones, and whether this install
 * can update itself.
 *
 * @param {{current: string, dir?: string, fetchImpl?: typeof fetch, timeoutMs?: number}} opts
 */
export async function checkUpdate({ current, dir = '', fetchImpl, timeoutMs } = {}) {
  // Tags first: they are the releases. A repository without tags yet still answers from main.
  const versions = await listVersions({ fetchImpl, timeoutMs });
  const fallback = versions.length ? '' : (await latestVersion({ fetchImpl, timeoutMs })) ?? '';
  const latest = versions[0] ?? fallback;
  return {
    current: String(current ?? ''),
    latest: latest ?? '',
    versions,
    behind: Boolean(latest) && isNewer(latest, current),
    // A git checkout can pull; anything else is reported, not modified.
    method: dir ? 'git' : 'manual',
    checkedAt: Date.now(),
  };
}
