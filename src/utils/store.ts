import { emptyData, salvageAppData, validateAppData, LIMITS, type AppData, type Club, type Cycle, type Member, type Note } from './model';
import type { PiUser } from './piSdk';

const DATA_KEY = 'nextchapter.data.v1';
const CORRUPT_KEY = DATA_KEY + '.corrupt';
/** Unreadable current data set aside by a restore, kept apart from the recovered copy. */
const DISPLACED_KEY = DATA_KEY + '.corrupt.displaced';
const SESSION_KEY = 'nextchapter.pi.user';

export interface LoadResult {
  data: AppData;
  /** Set when stored data existed but failed validation and was set aside. */
  recovered: boolean;
  /** How many stored records were dropped while keeping the rest. */
  dropped: number;
  /** True when a set-aside copy of unreadable data is available to download or restore. */
  hasRecoveredCopy: boolean;
  /** True when unreadable data could not be set aside in full (storage refused the write). */
  copyFailed?: boolean;
  /** Recovered records left out because a list was already at its limit. */
  skipped?: number;
  /** Why a restore was refused. Nothing was changed when this is set. */
  restoreRefused?: 'newer-version' | 'preserve-failed' | 'write-failed';
}

function storage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export interface SavedCopy {
  /** Storage key the copy is saved under. */
  key: string;
  label: string;
  filename: string;
  raw: string;
}

/**
 * Every distinct saved copy of data this app could not read, including the set-aside
 * (displaced) copy and unreadable data still stored as the current value.
 * Identical contents are listed once.
 */
export function listSavedCopies(): SavedCopy[] {
  const ls = storage();
  if (!ls) return [];
  const out: SavedCopy[] = [];
  const seen = new Set<string>();
  const add = (key: string, label: string, filename: string, raw: string | null) => {
    if (raw === null || seen.has(raw)) return;
    seen.add(raw);
    out.push({ key, label, filename, raw });
  };
  try {
    add(CORRUPT_KEY, 'Download recovered copy', 'nextchapter-recovered-copy.json', ls.getItem(CORRUPT_KEY));
    add(DISPLACED_KEY, 'Download set-aside copy', 'nextchapter-set-aside-copy.json', ls.getItem(DISPLACED_KEY));
    const current = ls.getItem(DATA_KEY);
    if (current !== null && !isStrictlyValid(current)) {
      add(DATA_KEY, 'Download unreadable data on this device', 'nextchapter-unreadable-data.json', current);
    }
  } catch {
    return out;
  }
  return out;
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

/** Store the full copy. Returns false when storage refused it, so callers can tell the user. */
function keepCopy(raw: string): boolean {
  const ls = storage();
  if (!ls) return false;
  try {
    const existing = ls.getItem(CORRUPT_KEY);
    if (existing === raw) return true;
    // A different earlier copy stays where it is, whatever its length.
    // Keep this copy beside it, or refuse if both slots already hold other distinct copies.
    if (existing) return preserveDisplaced(raw);
    const displaced = ls.getItem(DISPLACED_KEY);
    if (displaced === raw) return true;
    ls.setItem(CORRUPT_KEY, raw);
    return ls.getItem(CORRUPT_KEY) === raw;
  } catch {
    return false;
  }
}

/**
 * Keep unreadable current data that a restore is about to replace.
 * It goes in its own slot when the recovered copy already occupies the main one,
 * so neither copy is lost. Returns false if it could not be stored in full.
 */
function preserveDisplaced(raw: string): boolean {
  const ls = storage();
  if (!ls) return false;
  try {
    const kept = ls.getItem(CORRUPT_KEY);
    if (kept === raw) return true;
    if (!kept) {
      ls.setItem(CORRUPT_KEY, raw);
      return ls.getItem(CORRUPT_KEY) === raw;
    }
    const displaced = ls.getItem(DISPLACED_KEY);
    if (displaced === raw) return true;
    // Do not replace an earlier displaced copy that holds different data.
    if (displaced && displaced !== raw) return false;
    ls.setItem(DISPLACED_KEY, raw);
    return ls.getItem(DISPLACED_KEY) === raw;
  } catch {
    return false;
  }
}

/** Version number of stored JSON, or null when it cannot be read. */
function storedVersion(raw: string): number | null {
  try {
    const parsed = JSON.parse(raw) as { v?: unknown } | null;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && typeof parsed.v === 'number') return parsed.v;
  } catch {
    /* unreadable, not a newer version */
  }
  return null;
}

function isStrictlyValid(raw: string): boolean {
  try {
    return Boolean(validateAppData(JSON.parse(raw)));
  } catch {
    return false;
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
  if (!raw) return { data: emptyData(), recovered: false, dropped: 0, hasRecoveredCopy: listSavedCopies().length > 0 };
  const result = parseStored(raw);
  // Keep the original bytes. Do not replace the stored value with empty or partial data here.
  const copyFailed = result.recovered ? !keepCopy(raw) : false;
  return { ...result, hasRecoveredCopy: listSavedCopies().length > 0, copyFailed };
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
      const version = storedVersion(previous);
      // Data written by a newer version of the app must not be replaced by this one.
      if (version !== null && version > 1) return false;
      let previousOk = false;
      try {
        previousOk = Boolean(validateAppData(JSON.parse(previous)));
      } catch {
        previousOk = false;
      }
      // If the unreadable previous value cannot be set aside, do not replace it.
      if (!previousOk && !keepCopy(previous)) return false;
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
  // Refuse an unreadable copy instead of treating it as empty data.
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || (parsed as { v?: unknown }).v !== 1) return null;
  const recovered = salvageAppData(parsed);
  const ls = storage();
  if (!ls) return null;
  let currentRaw: string | null;
  try {
    currentRaw = ls.getItem(DATA_KEY);
  } catch {
    return null;
  }
  const refused = (reason: LoadResult['restoreRefused']): LoadResult => ({
    data: currentRaw ? parseStored(currentRaw).data : emptyData(),
    recovered: currentRaw ? parseStored(currentRaw).recovered : false,
    dropped: 0,
    hasRecoveredCopy: true,
    restoreRefused: reason,
  });
  if (currentRaw) {
    const version = storedVersion(currentRaw);
    // Data written by a newer version of the app must not be replaced by this one.
    if (version !== null && version > 1) return refused('newer-version');
    // Unreadable current data that differs from the recovered copy would otherwise be lost.
    if (!isStrictlyValid(currentRaw) && currentRaw !== raw && !preserveDisplaced(currentRaw)) {
      return refused('preserve-failed');
    }
  }
  // Current data is whatever is stored now, including anything saved after recovery.
  // If it is still the damaged original, use the records that could be salvaged from it.
  const current = currentRaw ? parseStored(currentRaw).data : emptyData();
  const skipped = { count: 0 };
  const merged = validateAppData(mergeAppData(current, recovered.data, skipped));
  if (!merged) return null;
  try {
    ls.setItem(DATA_KEY, JSON.stringify(merged));
  } catch {
    return refused('write-failed');
  }
  // The set-aside copy stays available for download.
  return {
    data: merged,
    recovered: false,
    dropped: recovered.dropped + skipped.count,
    skipped: skipped.count,
    hasRecoveredCopy: true,
  };
}

interface SkipCounter {
  count: number;
}

function appendMissing<T extends { id: string }>(
  current: T[],
  recovered: T[],
  limit: number,
  skipped: SkipCounter,
  mergeSame?: (c: T, r: T) => T,
  weight: (item: T) => number = () => 1,
): T[] {
  const byId = new Map(recovered.map((r) => [r.id, r]));
  const out = current.map((c) => {
    const r = byId.get(c.id);
    return r && mergeSame ? mergeSame(c, r) : c;
  });
  const seen = new Set(current.map((c) => c.id));
  for (const r of recovered) {
    if (seen.has(r.id)) continue;
    if (out.length >= limit) {
      // The list is full, so this recovered record cannot come back. Count it instead of dropping it silently.
      skipped.count += weight(r);
      continue;
    }
    seen.add(r.id);
    out.push(r);
  }
  return out;
}

function cycleWeight(cycle: Cycle): number {
  return 1 + cycle.notes.length;
}

function clubWeight(club: Club): number {
  return 1 + club.members.length + club.cycles.reduce((sum, cycle) => sum + cycleWeight(cycle), 0);
}

/** Recovered values fill gaps; current values win when both have the same key. */
function mergeRecord<T>(current: Record<string, T>, recovered: Record<string, T>): Record<string, T> {
  return { ...recovered, ...current };
}

function mergeCycle(current: Cycle, recovered: Cycle, skipped: SkipCounter): Cycle {
  return {
    ...current,
    notes: appendMissing<Note>(current.notes, recovered.notes, LIMITS.notes, skipped),
    progress: mergeRecord(current.progress, recovered.progress),
    ballot: current.ballot ?? recovered.ballot,
  };
}

function mergeClub(current: Club, recovered: Club, skipped: SkipCounter): Club {
  return {
    ...current,
    members: appendMissing<Member>(current.members, recovered.members, LIMITS.members, skipped),
    cycles: appendMissing<Cycle>(current.cycles, recovered.cycles, LIMITS.cycles, skipped, (c, r) => mergeCycle(c, r, skipped), cycleWeight),
  };
}

/**
 * Merge recovered records into the current data, including nested members, cycles, and notes.
 * When the same id (or key) exists in both, the current version is kept.
 */
export function mergeAppData(current: AppData, recovered: AppData, skipped: SkipCounter = { count: 0 }): AppData {
  return {
    v: 1,
    shelf: appendMissing(current.shelf, recovered.shelf, LIMITS.shelf, skipped),
    clubs: appendMissing<Club>(current.clubs, recovered.clubs, LIMITS.clubs, skipped, (c, r) => mergeClub(c, r, skipped), clubWeight),
    bookmarks: mergeRecord(current.bookmarks, recovered.bookmarks),
  };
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
