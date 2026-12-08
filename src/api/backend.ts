/**
 * Where the 23 operations run:
 *   applescript — the Things3 app on this Mac (needs Things running and Automation permission)
 *   cloud       — Things Cloud over HTTPS, no Mac at all (Linux, Docker, a VPS)
 *
 * `AWESOME_THINGS_BACKEND` picks one; unset means AppleScript on macOS and the cloud elsewhere,
 * because elsewhere AppleScript does not exist.
 */
export type Backend = 'applescript' | 'cloud';

export function backendName(
  env: Record<string, string | undefined> = process.env,
  platform: string = process.platform,
): Backend {
  const value = env.AWESOME_THINGS_BACKEND?.trim().toLowerCase();
  if (value === 'applescript' || value === 'cloud') return value;
  if (value) {
    throw new Error(`Unknown AWESOME_THINGS_BACKEND "${value}" — use applescript or cloud`);
  }
  return platform === 'darwin' ? 'applescript' : 'cloud';
}

type CloudOps = typeof import('../cloud/ops.js');

/**
 * The cloud implementation when it is the selected backend, otherwise null. Loaded lazily:
 * the AppleScript path — and the library bundle — never pays for the cloud client.
 */
export async function cloudOps(): Promise<CloudOps | null> {
  if (backendName() !== 'cloud') return null;
  return import('../cloud/ops.js');
}
