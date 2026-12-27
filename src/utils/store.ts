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
  remember(ls, raw);
  if (!raw) return { data: emptyData(), recovered: false, dropped: 0, hasRecoveredCopy: listSavedCopies().length > 0 };
  const result = parseStored(raw);
  // Keep the original bytes. Do not replace the stored value with empty or partial data here.
  const copyFailed = result.recovered ? !keepCopy(raw) : false;
  return { ...result, hasRecoveredCopy: listSavedCopies().length > 0, copyFailed };
}

export type SaveFailure =
  /** Storage refused the write, for example because it is full. */
  | 'storage'
  /** Both saved-copy slots already hold other distinct damaged copies, so the damaged current data cannot be set aside. */
  | 'copies-full'
  /** The stored data was written by a newer version of the app. */
  | 'newer-version'
  /** Another tab changed the stored data and the two versions could not be merged safely. Nothing was written. */
  | 'conflict'
  /** Both tabs changed the same field, and this tab's version could not be kept as a recovery copy. Nothing was written. */
  | 'conflict-copy'
  /** The data to save was not valid. */
  | 'invalid';

export interface SaveResult {
  ok: boolean;
  /** The data that is now stored, including anything merged in from another tab. */
  data: AppData;
  failure?: SaveFailure;
  /** True when another tab had saved since this tab last loaded or saved, and its changes were merged in. */
  mergedFromOtherTab?: boolean;
  /** True when both tabs changed the same field and this tab's overwritten version was kept as a recovery copy. */
  conflictCopyKept?: boolean;
}

let lastFailure: SaveFailure | null = null;

/** Why the most recent save failed, or null when it succeeded. */
export function lastSaveFailure(): SaveFailure | null {
  return lastFailure;
}

/**
 * What this tab last loaded or saved, so a save can tell when another tab changed storage since.
 * Tied to the Storage object, so a fresh storage (or a test's fresh window) starts unknown.
 */
let baseline: { ls: Storage; raw: string | null } | null = null;

function remember(ls: Storage, raw: string | null) {
  baseline = { ls, raw };
}

function knownBaseline(ls: Storage): string | null | undefined {
  return baseline && baseline.ls === ls ? baseline.raw : undefined;
}

/** True when both saved-copy slots hold distinct copies and neither is this raw value. */
function copySlotsFull(ls: Storage, raw: string): boolean {
  try {
    const kept = ls.getItem(CORRUPT_KEY);
    const displaced = ls.getItem(DISPLACED_KEY);
    return Boolean(kept && kept !== raw && displaced && displaced !== raw);
  } catch {
    return false;
  }
}

function isNewerVersion(raw: string): boolean {
  const version = storedVersion(raw);
  return version !== null && version > 1;
}

export function saveData(data: AppData): boolean {
  return saveDataDetailed(data).ok;
}

export function saveDataDetailed(data: AppData): SaveResult {
  const fail = (failure: SaveFailure): SaveResult => {
    lastFailure = failure;
    return { ok: false, data, failure };
  };
  const ls = storage();
  if (!ls) return fail('storage');
  // Validate before writing so an invalid in-memory state cannot replace good stored data.
  const valid = validateAppData(data);
  if (!valid) return fail('invalid');
  try {
    const previous = ls.getItem(DATA_KEY);
    if (previous) {
      // Data written by a newer version of the app must not be replaced by this one.
      if (isNewerVersion(previous)) return fail('newer-version');
    }

    let toWrite: AppData = valid;
    let mergedFromOtherTab = false;
    let conflictCopyKept = false;
    const base = knownBaseline(ls);
    if (base !== undefined && previous !== base) {
      // Another tab saved (or cleared) since this tab last loaded or saved.
      if (previous !== null && !isStrictlyValid(previous)) {
        // Damaged data from elsewhere is handled by the protection below, which sets it aside first.
      } else {
        const baseData = base !== null && isStrictlyValid(base) ? (validateAppData(JSON.parse(base)) as AppData) : emptyData();
        const storedData = previous !== null ? (validateAppData(JSON.parse(previous)) as AppData) : emptyData();
        const conflicts: ConflictSink = { count: 0 };
        const merged = validateAppData(mergeThreeWay(baseData, valid, storedData, conflicts));
        // If the merge cannot be stored in full (for example a list would pass its limit), refuse instead of dropping records.
        if (!merged) return fail('conflict');
        if (conflicts.count > 0) {
          // Both tabs changed the same field, so this tab's version is not in the merged data.
          // Keep this tab's full version as a recovery copy before writing, and refuse if it cannot be kept.
          if (!keepCopy(JSON.stringify(valid))) return fail('conflict-copy');
          conflictCopyKept = true;
        }
        toWrite = merged;
        mergedFromOtherTab = true;
      }
    }

    if (previous) {
      let previousOk = false;
      try {
        previousOk = Boolean(validateAppData(JSON.parse(previous)));
      } catch {
        previousOk = false;
      }
      // If the unreadable previous value cannot be set aside, do not replace it.
      if (!previousOk && !keepCopy(previous)) return fail(copySlotsFull(ls, previous) ? 'copies-full' : 'storage');
    }
    const serialized = JSON.stringify(toWrite);
    ls.setItem(DATA_KEY, serialized);
    remember(ls, serialized);
    lastFailure = null;
    return { ok: true, data: toWrite, mergedFromOtherTab, conflictCopyKept };
  } catch {
    return fail('storage');
  }
}

export type RemoveCopyResult =
  /** The downloaded copy was removed. */
  | 'removed'
  /** The downloaded copy is no longer stored in either slot, so nothing was removed. */
  | 'missing'
  /** Storage refused the removal. */
  | 'failed';

/**
 * Remove the saved copy the user downloaded, so a free slot lets saving resume.
 * The copy is identified by the exact content that was downloaded, not by its slot:
 * another tab may have removed it and a different copy may now sit in the same slot.
 * Only the two saved-copy slots can be removed this way; current data is never touched.
 */
export function removeSavedCopy(key: string, downloadedRaw: string): RemoveCopyResult {
  const ls = storage();
  if (!ls) return 'failed';
  if (key !== CORRUPT_KEY && key !== DISPLACED_KEY) return 'failed';
  if (typeof downloadedRaw !== 'string') return 'failed';
  try {
    // Prefer the slot the copy was downloaded from, then the other slot if the copy moved there.
    const other = key === CORRUPT_KEY ? DISPLACED_KEY : CORRUPT_KEY;
    for (const slot of [key, other]) {
      if (ls.getItem(slot) !== downloadedRaw) continue;
      ls.removeItem(slot);
      return ls.getItem(slot) === null ? 'removed' : 'failed';
    }
    return 'missing';
  } catch {
    return 'failed';
  }
}

/** Current stored data as raw text, for offering a download before it is reset. */
export function readCurrentRaw(): string | null {
  const ls = storage();
  if (!ls) return null;
  try {
    return ls.getItem(DATA_KEY);
  } catch {
    return null;
  }
}

/**
 * Called when another tab changes storage. Returns the data this tab should show,
 * merging this tab's unsaved changes with what the other tab stored, or null when nothing changed.
 * Does not write.
 */
export function syncFromOtherTab(local: AppData): { data: AppData; recovered: boolean; conflictCopyKept?: boolean; conflictCopyFailed?: boolean } | null {
  const ls = storage();
  if (!ls) return null;
  let current: string | null;
  try {
    current = ls.getItem(DATA_KEY);
  } catch {
    return null;
  }
  const base = knownBaseline(ls);
  if (base !== undefined && current === base) return null;
  if (current !== null && isNewerVersion(current)) return null;
  if (current !== null && !isStrictlyValid(current)) {
    const loaded = loadData();
    return { data: loaded.data, recovered: loaded.recovered };
  }
  const storedData = current !== null ? (validateAppData(JSON.parse(current)) as AppData) : emptyData();
  const baseData = base !== undefined && base !== null && isStrictlyValid(base) ? (validateAppData(JSON.parse(base)) as AppData) : storedData;
  const localValid = validateAppData(local) ?? storedData;
  const conflicts: ConflictSink = { count: 0 };
  const merged = validateAppData(mergeThreeWay(baseData, localValid, storedData, conflicts)) ?? storedData;
  if (conflicts.count > 0 && !sameJson(localValid, merged)) {
    // This tab changed the same field as the other tab. Keep this tab's version as a recovery copy.
    if (!keepCopy(JSON.stringify(localValid))) {
      // Could not keep it: leave this tab showing its own version, and do not move the baseline,
      // so the next save tries again and reports the problem.
      return { data: localValid, recovered: false, conflictCopyFailed: true };
    }
    remember(ls, current);
    return { data: merged, recovered: false, conflictCopyKept: true };
  }
  remember(ls, current);
  return { data: merged, recovered: false };
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Counts fields that both tabs changed differently, where one version has to give way. */
interface ConflictSink {
  count: number;
}

/**
 * Pick one version of a record that exists in this tab and in storage.
 * A side that still matches the baseline did not change it, so the other side wins.
 * If both changed it differently, the stored version is kept.
 */
function pickChanged<T>(base: T | undefined, local: T, stored: T, conflicts?: ConflictSink): T {
  if (base !== undefined && sameJson(local, base)) return stored;
  if (base !== undefined && sameJson(stored, base)) return local;
  if (sameJson(local, stored)) return local;
  // Both changed it differently (or both added it differently): the stored version is kept.
  if (conflicts) conflicts.count += 1;
  return stored;
}

/**
 * Three-way merge of a list by id.
 * Records added on either side are kept. A record deleted on one side stays deleted
 * unless the other side changed it after the baseline.
 */
function mergeList3<T extends { id: string }>(
  base: T[],
  local: T[],
  stored: T[],
  mergeSame?: (base: T | undefined, local: T, stored: T) => T,
  conflicts?: ConflictSink,
): T[] {
  const baseMap = new Map(base.map((x) => [x.id, x]));
  const localMap = new Map(local.map((x) => [x.id, x]));
  const storedMap = new Map(stored.map((x) => [x.id, x]));
  const order: string[] = [];
  const seen = new Set<string>();
  for (const x of [...stored, ...local]) {
    if (seen.has(x.id)) continue;
    seen.add(x.id);
    order.push(x.id);
  }
  const out: T[] = [];
  for (const id of order) {
    const b = baseMap.get(id);
    const l = localMap.get(id);
    const s = storedMap.get(id);
    if (l && s) {
      out.push(mergeSame ? mergeSame(b, l, s) : pickChanged(b, l, s, conflicts));
    } else if (l && !s) {
      if (!b) out.push(l); // added in this tab
      else if (!sameJson(l, b)) out.push(l); // changed here, deleted elsewhere: keep the change
      // otherwise deleted in the other tab
    } else if (!l && s) {
      if (!b) out.push(s); // added in the other tab
      else if (!sameJson(s, b)) out.push(s); // changed elsewhere, deleted here: keep the change
      // otherwise deleted in this tab
    }
  }
  return out;
}

function mergeRecord3<T>(base: Record<string, T>, local: Record<string, T>, stored: Record<string, T>, conflicts?: ConflictSink): Record<string, T> {
  const out: Record<string, T> = {};
  const keys = new Set([...Object.keys(stored), ...Object.keys(local), ...Object.keys(base)]);
  for (const key of keys) {
    const bHas = Object.prototype.hasOwnProperty.call(base, key);
    const lHas = Object.prototype.hasOwnProperty.call(local, key);
    const sHas = Object.prototype.hasOwnProperty.call(stored, key);
    if (lHas && sHas) out[key] = pickChanged(bHas ? base[key] : undefined, local[key], stored[key], conflicts);
    else if (lHas) {
      if (!bHas) out[key] = local[key];
      else if (!sameJson(local[key], base[key])) out[key] = local[key];
    } else if (sHas) {
      if (!bHas) out[key] = stored[key];
      else if (!sameJson(stored[key], base[key])) out[key] = stored[key];
    }
  }
  return out;
}

function mergeCycle3(base: Cycle | undefined, local: Cycle, stored: Cycle, conflicts?: ConflictSink): Cycle {
  const b = base ?? { ...stored, notes: [], progress: {}, ballot: null };
  const scalars = pickChanged(
    base ? { ...base, notes: [], progress: {}, ballot: null } : undefined,
    { ...local, notes: [], progress: {}, ballot: null },
    { ...stored, notes: [], progress: {}, ballot: null },
    conflicts,
  );
  return {
    ...scalars,
    notes: mergeList3<Note>(b.notes, local.notes, stored.notes, undefined, conflicts),
    progress: mergeRecord3(b.progress, local.progress, stored.progress, conflicts),
    ballot: pickChanged(base ? base.ballot : undefined, local.ballot, stored.ballot, conflicts),
  };
}

function mergeClub3(base: Club | undefined, local: Club, stored: Club, conflicts?: ConflictSink): Club {
  const b = base ?? { ...stored, members: [], cycles: [] };
  const scalars = pickChanged(
    base ? { ...base, members: [], cycles: [] } : undefined,
    { ...local, members: [], cycles: [] },
    { ...stored, members: [], cycles: [] },
    conflicts,
  );
  return {
    ...scalars,
    members: mergeList3<Member>(b.members, local.members, stored.members, undefined, conflicts),
    cycles: mergeList3<Cycle>(b.cycles, local.cycles, stored.cycles, (bb, l, s) => mergeCycle3(bb, l, s, conflicts), conflicts),
  };
}

/** Merge this tab's data with another tab's stored data, relative to what this tab last loaded or saved. */
export function mergeThreeWay(base: AppData, local: AppData, stored: AppData, conflicts?: ConflictSink): AppData {
  return {
    v: 1,
    shelf: mergeList3(base.shelf, local.shelf, stored.shelf, undefined, conflicts),
    clubs: mergeList3<Club>(base.clubs, local.clubs, stored.clubs, (b, l, s) => mergeClub3(b, l, s, conflicts), conflicts),
    bookmarks: mergeRecord3(base.bookmarks, local.bookmarks, stored.bookmarks, conflicts),
  };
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
    const serialized = JSON.stringify(merged);
    ls.setItem(DATA_KEY, serialized);
    remember(ls, serialized);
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
