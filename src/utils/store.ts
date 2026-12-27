import { emptyData, validateAppData, type AppData } from './model';
import type { PiUser } from './piSdk';

const DATA_KEY = 'nextchapter.data.v1';
const SESSION_KEY = 'nextchapter.pi.user';

export interface LoadResult {
  data: AppData;
  /** Set when stored data existed but failed validation and was set aside. */
  recovered: boolean;
}

export function loadData(): LoadResult {
  if (typeof window === 'undefined') return { data: emptyData(), recovered: false };
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(DATA_KEY);
  } catch {
    return { data: emptyData(), recovered: false };
  }
  if (!raw) return { data: emptyData(), recovered: false };
  try {
    const valid = validateAppData(JSON.parse(raw));
    if (valid) return { data: valid, recovered: false };
  } catch {
    /* fall through */
  }
  try {
    window.localStorage.setItem(DATA_KEY + '.corrupt', raw.slice(0, 400000));
  } catch {
    /* ignore */
  }
  return { data: emptyData(), recovered: true };
}

export function saveData(data: AppData): boolean {
  if (typeof window === 'undefined') return false;
  try {
    window.localStorage.setItem(DATA_KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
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
