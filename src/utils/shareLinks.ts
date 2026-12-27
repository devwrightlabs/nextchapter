import { validateAppData, validateClub, type AppData, type Club } from './model';

const MAX_LINK_CHARS = 16000;
const MAX_IMPORT_CHARS = 400000;

function toBase64Url(json: string): string {
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(raw: string): string {
  if (!/^[A-Za-z0-9_-]+$/.test(raw)) throw new Error('bad encoding');
  const padded = raw.replace(/-/g, '+').replace(/_/g, '/');
  const pad = padded.length % 4 === 0 ? '' : '='.repeat(4 - (padded.length % 4));
  const bin = atob(padded + pad);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

export interface ClubSharePayload {
  v: 1;
  kind: 'club';
  club: Club;
}

/** Shared club links carry the schedule and notes. Notes stay behind the recipient's own spoiler curtain. */
export function encodeClubShare(club: Club): string {
  const payload: ClubSharePayload = { v: 1, kind: 'club', club };
  return toBase64Url(JSON.stringify(payload));
}

export function decodeClubShare(raw: string | null | undefined): Club | null {
  if (!raw || raw.length > MAX_LINK_CHARS) return null;
  try {
    const parsed = JSON.parse(fromBase64Url(raw)) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const p = parsed as Record<string, unknown>;
    if (p.v !== 1 || p.kind !== 'club') return null;
    return validateClub(p.club);
  } catch {
    return null;
  }
}

export function buildClubUrl(origin: string, club: Club): string {
  return `${origin.replace(/\/$/, '')}/club#c=${encodeClubShare(club)}`;
}

export function readHashParam(hash: string, key: string): string | null {
  const clean = hash.startsWith('#') ? hash.slice(1) : hash;
  try {
    const value = new URLSearchParams(clean).get(key);
    return value && value.trim() ? value.trim() : null;
  } catch {
    return null;
  }
}

export type ImportResult = { ok: true; data: AppData } | { ok: false; error: string };

/** Backup import: parse JSON and strictly validate every field before anything is stored. */
export function parseImport(text: string): ImportResult {
  if (typeof text !== 'string' || !text.trim()) return { ok: false, error: 'The backup file is empty.' };
  if (text.length > MAX_IMPORT_CHARS) return { ok: false, error: 'That backup is too large to import.' };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: 'That file is not a NextChapter backup (invalid JSON).' };
  }
  const data = validateAppData(parsed);
  if (!data) return { ok: false, error: 'That backup has missing or invalid fields, so nothing was changed.' };
  return { ok: true, data };
}

export function exportBackup(data: AppData): string {
  return JSON.stringify(data, null, 2);
}
