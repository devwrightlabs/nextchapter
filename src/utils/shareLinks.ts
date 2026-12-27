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

export const SHARE_LINK_LIMIT = MAX_LINK_CHARS;

/**
 * Allowlisted share payload. Copies only schedule fields, member names, roles, and notes.
 * Individual progress and ballot votes are never included, and unknown fields are dropped.
 */
export function toShareClub(club: Club): Club {
  return {
    id: club.id,
    name: club.name,
    createdAt: club.createdAt,
    members: club.members.map((m) => ({ id: m.id, name: m.name })),
    cycles: club.cycles.map((c) => ({
      id: c.id,
      number: c.number,
      title: c.title,
      author: c.author,
      pages: c.pages,
      chapters: c.chapters,
      meetingAt: c.meetingAt,
      chooserId: c.chooserId,
      hostId: c.hostId,
      leadId: c.leadId,
      notes: c.notes.map((n) => ({ id: n.id, chapter: n.chapter, text: n.text, author: n.author, createdAt: n.createdAt })),
      progress: {},
      ballot: c.ballot
        ? {
            titles: [...c.ballot.titles],
            votes: {},
            closed: c.ballot.closed,
            winner: c.ballot.winner,
            tieBrokenByChooser: c.ballot.tieBrokenByChooser,
          }
        : null,
      closedAt: c.closedAt,
    })),
  };
}

/** Shared club links carry the schedule and notes. Notes stay behind the recipient's own spoiler curtain. */
export function encodeClubShare(club: Club): string {
  const payload: ClubSharePayload = { v: 1, kind: 'club', club: toShareClub(club) };
  return toBase64Url(JSON.stringify(payload));
}

export function decodeClubShare(raw: string | null | undefined): Club | null {
  if (!raw || raw.length > MAX_LINK_CHARS) return null;
  try {
    const parsed = JSON.parse(fromBase64Url(raw)) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const p = parsed as Record<string, unknown>;
    if (p.v !== 1 || p.kind !== 'club') return null;
    const club = validateClub(p.club);
    // Older links may still carry progress or votes. Strip them before anything is shown or saved.
    return club ? toShareClub(club) : null;
  } catch {
    return null;
  }
}

export function buildClubUrl(origin: string, club: Club): string {
  return `${origin.replace(/\/$/, '')}/club#c=${encodeClubShare(club)}`;
}

export type ClubLinkResult =
  | { ok: true; url: string }
  | { ok: false; error: string; chars: number };

/** Build a share link, refusing links longer than the 16,000-character limit the decoder accepts. */
export function createClubLink(origin: string, club: Club): ClubLinkResult {
  const encoded = encodeClubShare(club);
  if (encoded.length > MAX_LINK_CHARS) {
    return {
      ok: false,
      chars: encoded.length,
      error: 'This club is too large for a share link. Download a backup file and send that instead.',
    };
  }
  return { ok: true, url: `${origin.replace(/\/$/, '')}/club#c=${encoded}` };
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
