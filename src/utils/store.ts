import { emptyData, salvageAppData, validateAppData, type AppData } from './model';
import type { PiUser } from './piSdk';

const DATA_KEY = 'nextchapter.data.v1';
const CORRUPT_KEY = DATA_KEY + '.corrupt';
const SESSION_KEY = 'nextchapter.pi.user';

export interface LoadResult {
  data: AppData;
  /** Set when stored data existed but failed validation and was set aside. */
  recovered: boolean;
  /** How many stored records were dropped while keeping the rest. */
  dropped: number;
  /** True when a set-aside copy of unreadable data is available to download or restore. */
  hasRecoveredCopy: boolean;
}

function storage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readRecoveredCopy(): string | null {
  const ls = storage();
  if (!ls) return null;
  try {
    return ls.getItem(CORRUPT_KEY);
  } catch {
    return null;
  }
}

function keepCopy(raw: string): void {
  const ls = storage();
  if (!ls) return;
  try {
    // Never overwrite an earlier set-aside copy with a later, smaller one.
    const existing = ls.getItem(CORRUPT_KEY);
    if (existing && existing.length >= raw.length) return;
    ls.setItem(CORRUPT_KEY, raw.slice(0, 400000));
  } catch {
    /* ignore */
  }
}

function parseStored(raw: string): { data: AppData; recovered: boolean; dropped: number } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { data: emptyData(), recovered: true, dropped: 1 };
  }
  const valid = validateAppData(parsed);
  if (valid) return { data: valid, recovered: false, dropped: 0 };
  const salvaged = salvageAppData(parsed);
  return { data: salvaged.data, recovered: true, dropped: salvaged.dropped };
}

export function loadData(): LoadResult {
  const ls = storage();
  if (!ls) return { data: emptyData(), recovered: false, dropped: 0, hasRecoveredCopy: false };
  let raw: string | null = null;
  try {
    raw = ls.getItem(DATA_KEY);
  } catch {
    return { data: emptyData(), recovered: false, dropped: 0, hasRecoveredCopy: false };
  }
  if (!raw) return { data: emptyData(), recovered: false, dropped: 0, hasRecoveredCopy: Boolean(readRecoveredCopy()) };
  const result = parseStored(raw);
  // Keep the original bytes. Do not replace the stored value with empty or partial data here.
  if (result.recovered) keepCopy(raw);
  return { ...result, hasRecoveredCopy: Boolean(readRecoveredCopy()) };
}

export function saveData(data: AppData): boolean {
  const ls = storage();
  if (!ls) return false;
  // Validate before writing so an invalid in-memory state cannot replace good stored data.
  const valid = validateAppData(data);
  if (!valid) return false;
  try {
    const previous = ls.getItem(DATA_KEY);
    if (previous) {
      let previousOk = false;
      try {
        previousOk = Boolean(validateAppData(JSON.parse(previous)));
      } catch {
        previousOk = false;
      }
      if (!previousOk) keepCopy(previous);
    }
    ls.setItem(DATA_KEY, JSON.stringify(valid));
    return true;
  } catch {
    return false;
  }
}

/** Restore the set-aside copy, keeping every record that is still valid. */
export function restoreRecoveredCopy(): LoadResult | null {
  const raw = readRecoveredCopy();
  if (!raw) return null;
  const result = parseStored(raw);
  const ls = storage();
  if (!ls) return null;
  try {
    ls.setItem(DATA_KEY, JSON.stringify(result.data));
  } catch {
    return null;
  }
  return { ...result, recovered: false, hasRecoveredCopy: true };
}

export function loadPiUser(): PiUser | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { uid?: unknown; username?: unknown };
    if (typeof parsed?.uid !== 'string' || typeof parsed?.username !== 'string') return null;
    if (!parsed.uid || !parsed.username || parsed.username.length > 80) return null;
    return { uid: parsed.uid, username: parsed.username };
  } catch {
    return null;
  }
}

export function savePiUser(user: PiUser | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!user) window.sessionStorage.removeItem(SESSION_KEY);
    else window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(user));
  } catch {
    /* ignore */
  }
}
