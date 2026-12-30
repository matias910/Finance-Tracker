const LAST_FROM_KEY = "ft:last_from_account_id";
const LAST_TO_KEY = "ft:last_to_account_id";

function readAccountId(key: string): number | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw || !/^\d+$/.test(raw)) return null;
    const parsed = Number(raw);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

function writeAccountId(key: string, id: number): void {
  if (typeof window === "undefined" || !Number.isSafeInteger(id) || id <= 0) return;
  try {
    window.localStorage.setItem(key, String(id));
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}

export function getLastFromAccountId(): number | null {
  return readAccountId(LAST_FROM_KEY);
}

export function setLastFromAccountId(id: number): void {
  writeAccountId(LAST_FROM_KEY, id);
}

export function getLastToAccountId(): number | null {
  return readAccountId(LAST_TO_KEY);
}

export function setLastToAccountId(id: number): void {
  writeAccountId(LAST_TO_KEY, id);
}
