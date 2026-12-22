/**
 * Demo state has no database, so it lives in sessionStorage to survive a refresh.
 * Storage can be missing (SSR), blocked, full, or hold data from an older build;
 * each case reads as "nothing saved" so the demo carries on.
 */
export function readSession<T>(key: string): T | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(key);
    // Cast to the type this module wrote under the same key.
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function writeSession(key: string, value: unknown): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    console.warn('[demo] could not save demo state:', err);
  }
}
