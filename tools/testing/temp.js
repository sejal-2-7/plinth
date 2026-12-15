import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const themesDir = fileURLToPath(new URL('../../themes', import.meta.url));

/**
 * A folder that is removed when the test ends.
 * @param {import('node:test').TestContext} t
 */
export async function tempDir(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'plinth-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}
