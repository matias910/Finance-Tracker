export const API_READONLY_CACHE_NAME = "api-readonly-cache";

/**
 * Purges cached read-only API responses from Cache Storage.
 * Called on explicit logout and on 401 unauthenticated responses so stale
 * personal financial data never lingers after a session ends or expires.
 */
export async function clearReadOnlyApiCache(): Promise<void> {
  if (typeof window === "undefined" || !("caches" in window)) {
    return;
  }
  try {
    await window.caches.delete(API_READONLY_CACHE_NAME);
  } catch {
    // Best-effort cleanup; ignore storage errors in restricted contexts.
  }
}
