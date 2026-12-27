// NextChapter domain model + pure helpers. All data lives on the device.

export type Progress = 'finished' | 'halfway' | 'starting';
export type ShelfStatus = 'reading' | 'want' | 'finished';

export interface Member {
  id: string;
  name: string;
}

export interface Note {
  id: string;
  chapter: number; // 0 = before chapter 1 / general, safe for everyone
  text: string;
  author: string;
  createdAt: string;
}

export interface Ballot {
  titles: string[]; // up to 3 titles the chooser can defend
  votes: Record<string, number[]>; // voterId -> ranked title indexes (1st, 2nd, 3rd)
  closed: boolean;
  winner: number | null;
  tieBrokenByChooser: boolean;
}

export interface Cycle {
  id: string;
  number: number;
  title: string;
  author: string;
  pages: number;
  chapters: number;
  meetingAt: string; // local 'YYYY-MM-DDTHH:MM'
  chooserId: string;
  hostId: string;
  leadId: string;
  notes: Note[];
  progress: Record<string, Progress>;
  ballot: Ballot | null;
  closedAt: string | null;
}

export interface Club {
  id: string;
  name: string;
  members: Member[];
  cycles: Cycle[];
  createdAt: string;
}

export interface ShelfBook {
  id: string;
  title: string;
  author: string;
  pages: number;
  chapters: number;
  currentPage: number;
  currentChapter: number;
  status: ShelfStatus;
  addedAt: string;
  /** Pace planner "Finish by" date (YYYY-MM-DD), saved on the device. */
  finishBy?: string;
}

export interface AppData {
  v: 1;
  shelf: ShelfBook[];
  clubs: Club[];
  /** Reader's own bookmark per cycle id, used by the spoiler curtain. */
  bookmarks: Record<string, number>;
}

export const LIMITS = {
  name: 60,
  title: 120,
  author: 80,
  note: 600,
  members: 12,
  cycles: 60,
  notes: 80,
  shelf: 200,
  clubs: 10,
  pages: 20000,
  chapters: 500,
};

export function emptyData(): AppData {
  return { v: 1, shelf: [], clubs: [], bookmarks: {} };
}

export function newId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${rand}`;
}

// ---------- validation ----------

function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

export function cleanText(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  // Strip control characters; React escapes the rest when rendering.
  const s = v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
  if (!s || s.length > max) return null;
  return s;
}

function optionalText(v: unknown, max: number): string | null {
  if (v === undefined || v === null || v === '') return '';
  if (typeof v !== 'string') return null;
  const s = v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
  return s.length > max ? null : s;
}

const RESERVED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function isId(v: unknown): v is string {
  return typeof v === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(v) && !RESERVED_KEYS.has(v);
}

export function intIn(v: unknown, min: number, max: number): number | null {
  return typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : null;
}

export function isIsoDate(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function isLocalDateTime(v: unknown): v is string {
  if (typeof v !== 'string') return false;
  const m = v.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/);
  if (!m) return false;
  return isIsoDate(m[1]) && Number(m[2]) <= 23 && Number(m[3]) <= 59;
}

function isIsoStamp(v: unknown): v is string {
  return typeof v === 'string' && v.length <= 30 && !Number.isNaN(Date.parse(v));
}

const PROGRESS: Progress[] = ['finished', 'halfway', 'starting'];
const SHELF: ShelfStatus[] = ['reading', 'want', 'finished'];

function validateMember(v: unknown): Member | null {
  if (!isRecord(v) || !isId(v.id)) return null;
  const name = cleanText(v.name, LIMITS.name);
  return name ? { id: v.id, name } : null;
}

function validateNote(v: unknown, chapters: number): Note | null {
  if (!isRecord(v) || !isId(v.id)) return null;
  // Notes may sit past the book's chapter count (for example after the count was lowered).
  // Rejecting them used to invalidate the whole saved state, so only the absolute limit applies.
  void chapters;
  const chapter = intIn(v.chapter, 0, LIMITS.chapters);
  const text = cleanText(v.text, LIMITS.note);
  const author = optionalText(v.author, LIMITS.name);
  if (chapter === null || !text || author === null) return null;
  if (!isIsoStamp(v.createdAt)) return null;
  return { id: v.id, chapter, text, author, createdAt: v.createdAt as string };
}

function validateBallot(v: unknown, memberIds: Set<string>): Ballot | null | undefined {
  if (v === null || v === undefined) return null;
  if (!isRecord(v) || !Array.isArray(v.titles) || v.titles.length < 2 || v.titles.length > 3) return undefined;
  const titles: string[] = [];
  for (const t of v.titles) {
    const s = cleanText(t, LIMITS.title);
    if (!s) return undefined;
    titles.push(s);
  }
  if (!isRecord(v.votes)) return undefined;
  const votes: Record<string, number[]> = {};
  for (const [voter, ranks] of Object.entries(v.votes)) {
    if (!isId(voter) || !memberIds.has(voter) || !Array.isArray(ranks)) return undefined;
    if (ranks.length < 1 || ranks.length > titles.length) return undefined;
    const seen = new Set<number>();
    for (const r of ranks) {
      const idx = intIn(r, 0, titles.length - 1);
      if (idx === null || seen.has(idx)) return undefined;
      seen.add(idx);
    }
    votes[voter] = ranks as number[];
  }
  const winner = v.winner === null || v.winner === undefined ? null : intIn(v.winner, 0, titles.length - 1);
  if (winner === null && v.winner !== null && v.winner !== undefined) return undefined;
  return {
    titles,
    votes,
    closed: v.closed === true,
    winner,
    tieBrokenByChooser: v.tieBrokenByChooser === true,
  };
}

function validateCycle(v: unknown, memberIds: Set<string>): Cycle | null {
  if (!isRecord(v) || !isId(v.id)) return null;
  const number = intIn(v.number, 1, 9999);
  const title = optionalText(v.title, LIMITS.title);
  const author = optionalText(v.author, LIMITS.author);
  const pages = intIn(v.pages, 0, LIMITS.pages);
  const chapters = intIn(v.chapters, 0, LIMITS.chapters);
  if (number === null || title === null || author === null || pages === null || chapters === null) return null;
  if (!isLocalDateTime(v.meetingAt)) return null;
  for (const role of ['chooserId', 'hostId', 'leadId'] as const) {
    if (!isId(v[role]) || !memberIds.has(v[role] as string)) return null;
  }
  if (!Array.isArray(v.notes) || v.notes.length > LIMITS.notes) return null;
  const notes: Note[] = [];
  const noteIds = new Set<string>();
  for (const n of v.notes) {
    const note = validateNote(n, chapters);
    if (!note || noteIds.has(note.id)) return null;
    noteIds.add(note.id);
    notes.push(note);
  }
  if (!isRecord(v.progress)) return null;
  const progress: Record<string, Progress> = {};
  for (const [mid, p] of Object.entries(v.progress)) {
    if (!memberIds.has(mid) || !PROGRESS.includes(p as Progress)) return null;
    progress[mid] = p as Progress;
  }
  const ballot = validateBallot(v.ballot, memberIds);
  if (ballot === undefined) return null;
  const closedAt = v.closedAt === null || v.closedAt === undefined ? null : isIsoStamp(v.closedAt) ? (v.closedAt as string) : undefined;
  if (closedAt === undefined) return null;
  return {
    id: v.id,
    number,
    title,
    author,
    pages,
    chapters,
    meetingAt: v.meetingAt,
    chooserId: v.chooserId as string,
    hostId: v.hostId as string,
    leadId: v.leadId as string,
    notes,
    progress,
    ballot,
    closedAt,
  };
}

export function validateClub(v: unknown): Club | null {
  if (!isRecord(v) || !isId(v.id)) return null;
  const name = cleanText(v.name, LIMITS.name);
  if (!name || !Array.isArray(v.members) || v.members.length < 1 || v.members.length > LIMITS.members) return null;
  const members: Member[] = [];
  const ids = new Set<string>();
  for (const m of v.members) {
    const member = validateMember(m);
    if (!member || ids.has(member.id)) return null;
    ids.add(member.id);
    members.push(member);
  }
  if (!Array.isArray(v.cycles) || v.cycles.length > LIMITS.cycles) return null;
  const cycles: Cycle[] = [];
  const cycleIds = new Set<string>();
  for (const c of v.cycles) {
    const cycle = validateCycle(c, ids);
    if (!cycle || cycleIds.has(cycle.id)) return null;
    cycleIds.add(cycle.id);
    cycles.push(cycle);
  }
  const createdAt = isIsoStamp(v.createdAt) ? (v.createdAt as string) : new Date(0).toISOString();
  return { id: v.id, name, members, cycles, createdAt };
}

function validateShelfBook(v: unknown): ShelfBook | null {
  if (!isRecord(v) || !isId(v.id)) return null;
  const title = cleanText(v.title, LIMITS.title);
  const author = optionalText(v.author, LIMITS.author);
  const pages = intIn(v.pages, 0, LIMITS.pages);
  const chapters = intIn(v.chapters, 0, LIMITS.chapters);
  const currentPage = intIn(v.currentPage, 0, LIMITS.pages);
  const currentChapter = intIn(v.currentChapter, 0, LIMITS.chapters);
  if (!title || author === null || pages === null || chapters === null || currentPage === null || currentChapter === null) return null;
  if (!SHELF.includes(v.status as ShelfStatus)) return null;
  if (!isIsoStamp(v.addedAt)) return null;
  let finishBy: string | undefined;
  if (v.finishBy !== undefined && v.finishBy !== null && v.finishBy !== '') {
    if (!isIsoDate(v.finishBy)) return null;
    finishBy = v.finishBy;
  }
  return {
    id: v.id,
    title,
    author,
    pages,
    chapters,
    currentPage: pages > 0 ? Math.min(currentPage, pages) : currentPage,
    currentChapter: chapters > 0 ? Math.min(currentChapter, chapters) : currentChapter,
    status: v.status as ShelfStatus,
    addedAt: v.addedAt as string,
    ...(finishBy ? { finishBy } : {}),
  };
}

/** Strict validation for stored, imported, and shared data. Returns null if anything is malformed. */
export function validateAppData(v: unknown): AppData | null {
  if (!isRecord(v) || v.v !== 1) return null;
  if (!Array.isArray(v.shelf) || v.shelf.length > LIMITS.shelf) return null;
  if (!Array.isArray(v.clubs) || v.clubs.length > LIMITS.clubs) return null;
  const shelf: ShelfBook[] = [];
  const bookIds = new Set<string>();
  for (const b of v.shelf) {
    const book = validateShelfBook(b);
    if (!book || bookIds.has(book.id)) return null;
    bookIds.add(book.id);
    shelf.push(book);
  }
  const clubs: Club[] = [];
  const clubIds = new Set<string>();
  for (const c of v.clubs) {
    const club = validateClub(c);
    if (!club || clubIds.has(club.id)) return null;
    clubIds.add(club.id);
    clubs.push(club);
  }
  const bookmarks: Record<string, number> = {};
  if (v.bookmarks !== undefined) {
    if (!isRecord(v.bookmarks)) return null;
    for (const [k, val] of Object.entries(v.bookmarks)) {
      const n = intIn(val, 0, LIMITS.chapters);
      if (!isId(k) || n === null) return null;
      bookmarks[k] = n;
    }
  }
  return { v: 1, shelf, clubs, bookmarks };
}

export interface SalvageResult {
  data: AppData;
  /** How many stored records were dropped because they were invalid. */
  dropped: number;
}

/**
 * Best-effort recovery for stored data that fails strict validation.
 * Keeps every shelf book, club, cycle, note, and bookmark that is valid on its own,
 * and drops only the invalid records, so one bad record never wipes the rest.
 */
export function salvageAppData(v: unknown): SalvageResult {
  if (!isRecord(v) || v.v !== 1) return { data: emptyData(), dropped: 1 };
  let dropped = 0;

  const shelf: ShelfBook[] = [];
  const bookIds = new Set<string>();
  if (Array.isArray(v.shelf)) {
    for (const raw of v.shelf) {
      let book = validateShelfBook(raw);
      if (!book && isRecord(raw) && raw.finishBy !== undefined) {
        // A bad pace date should not cost the reader the book itself.
        const { finishBy: _bad, ...rest } = raw;
        book = validateShelfBook(rest);
      }
      if (!book || bookIds.has(book.id) || shelf.length >= LIMITS.shelf) {
        dropped += 1;
        continue;
      }
      bookIds.add(book.id);
      shelf.push(book);
    }
  } else if (v.shelf !== undefined) dropped += 1;

  const clubs: Club[] = [];
  const clubIds = new Set<string>();
  if (Array.isArray(v.clubs)) {
    for (const raw of v.clubs) {
      const club = validateClub(raw) ?? salvageClub(raw);
      if (!club || clubIds.has(club.id) || clubs.length >= LIMITS.clubs) {
        dropped += 1;
        continue;
      }
      clubIds.add(club.id);
      clubs.push(club);
    }
  } else if (v.clubs !== undefined) dropped += 1;

  const bookmarks: Record<string, number> = {};
  if (isRecord(v.bookmarks)) {
    for (const [k, val] of Object.entries(v.bookmarks)) {
      const n = intIn(val, 0, LIMITS.chapters);
      if (!isId(k) || n === null) {
        dropped += 1;
        continue;
      }
      bookmarks[k] = n;
    }
  } else if (v.bookmarks !== undefined) dropped += 1;

  return { data: { v: 1, shelf, clubs, bookmarks }, dropped };
}

function salvageClub(v: unknown): Club | null {
  if (!isRecord(v) || !isId(v.id)) return null;
  const name = cleanText(v.name, LIMITS.name);
  if (!name || !Array.isArray(v.members)) return null;
  const members: Member[] = [];
  const ids = new Set<string>();
  for (const m of v.members) {
    const member = validateMember(m);
    if (!member || ids.has(member.id) || members.length >= LIMITS.members) continue;
    ids.add(member.id);
    members.push(member);
  }
  if (members.length < 1 || !Array.isArray(v.cycles)) return null;
  const cycles: Cycle[] = [];
  const cycleIds = new Set<string>();
  for (const raw of v.cycles) {
    const cycle = validateCycle(raw, ids) ?? salvageCycle(raw, ids);
    if (!cycle || cycleIds.has(cycle.id) || cycles.length >= LIMITS.cycles) continue;
    cycleIds.add(cycle.id);
    cycles.push(cycle);
  }
  const createdAt = isIsoStamp(v.createdAt) ? (v.createdAt as string) : new Date(0).toISOString();
  return { id: v.id, name, members, cycles, createdAt };
}

function salvageCycle(v: unknown, memberIds: Set<string>): Cycle | null {
  if (!isRecord(v) || !Array.isArray(v.notes)) return null;
  const chapters = typeof v.chapters === 'number' ? v.chapters : 0;
  const notes: Note[] = [];
  const noteIds = new Set<string>();
  for (const n of v.notes) {
    const note = validateNote(n, chapters);
    if (!note || noteIds.has(note.id) || notes.length >= LIMITS.notes) continue;
    noteIds.add(note.id);
    notes.push(note);
  }
  const progress: Record<string, unknown> = {};
  if (isRecord(v.progress)) {
    for (const [mid, p] of Object.entries(v.progress)) {
      if (memberIds.has(mid) && PROGRESS.includes(p as Progress)) progress[mid] = p;
    }
  }
  const repaired = { ...v, notes, progress, ballot: validateBallot(v.ballot, memberIds) === undefined ? null : v.ballot };
  return validateCycle(repaired, memberIds);
}

/** Highest chapter any note in the cycle is tied to (0 when there are none). */
export function highestNoteChapter(cycle: Pick<Cycle, 'notes'>): number {
  return cycle.notes.reduce((max, n) => Math.max(max, n.chapter), 0);
}

/** Copy a club for saving from a share link, with fresh cycle ids so bookmarks never collide. */
export function copyClubWithNewIds(club: Club): Club {
  return {
    ...club,
    id: newId('club'),
    members: club.members.map((m) => ({ ...m })),
    cycles: club.cycles.map((c) => ({ ...c, id: newId('cy'), notes: c.notes.map((n) => ({ ...n })) })),
  };
}

// ---------- dates ----------

export function todayIso(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysIso(dateIso: string, days: number): string {
  const [y, m, d] = dateIso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function daysBetween(fromIso: string, toIso: string): number {
  const a = Date.UTC(...(fromIso.split('-').map(Number) as [number, number, number]).map((n, i) => (i === 1 ? n - 1 : n)) as [number, number, number]);
  const b = Date.UTC(...(toIso.split('-').map(Number) as [number, number, number]).map((n, i) => (i === 1 ? n - 1 : n)) as [number, number, number]);
  return Math.round((b - a) / 86400000);
}

export function formatMeeting(meetingAt: string): string {
  if (!isLocalDateTime(meetingAt)) return 'Date not set';
  const [date, time] = meetingAt.split('T');
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const day = dt.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  const [hh, mm] = time.split(':').map(Number);
  const suffix = hh >= 12 ? 'PM' : 'AM';
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${day} · ${h12}:${String(mm).padStart(2, '0')} ${suffix}`;
}

export function formatDay(dateIso: string): string {
  if (!isIsoDate(dateIso)) return '';
  const [y, m, d] = dateIso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

// ---------- club helpers ----------

export function memberName(club: Club, id: string): string {
  return club.members.find((m) => m.id === id)?.name ?? 'Unassigned';
}

export function sortedCycles(club: Club): Cycle[] {
  return [...club.cycles].sort((a, b) => a.number - b.number);
}

/** Current cycle = first cycle not closed; otherwise the last cycle. */
export function currentCycle(club: Club): Cycle | null {
  const sorted = sortedCycles(club);
  return sorted.find((c) => !c.closedAt) ?? sorted[sorted.length - 1] ?? null;
}

export function upcomingCycles(club: Club, count = 3): Cycle[] {
  const sorted = sortedCycles(club);
  const current = currentCycle(club);
  if (!current) return [];
  const start = sorted.findIndex((c) => c.id === current.id);
  return sorted.slice(start, start + count);
}

/** Rotate roles so every member takes a turn: chooser, host, and discussion lead are offset. */
export function rolesForCycle(members: Member[], cycleNumber: number): { chooserId: string; hostId: string; leadId: string } {
  const n = members.length;
  const i = (cycleNumber - 1) % n;
  return {
    chooserId: members[i].id,
    hostId: members[(i + 1) % n].id,
    leadId: members[(i + 2) % n].id,
  };
}

export function makeCycle(club: Club, number: number, meetingAt: string): Cycle {
  return {
    id: newId('cy'),
    number,
    title: '',
    author: '',
    pages: 0,
    chapters: 0,
    meetingAt,
    ...rolesForCycle(club.members, number),
    notes: [],
    progress: {},
    ballot: null,
    closedAt: null,
  };
}

/** Keep the next three cycles planned so a missed meeting is easy to catch up on. */
export function ensureUpcoming(club: Club, count = 3): Club {
  const sorted = sortedCycles(club);
  const current = currentCycle(club);
  if (!current) return club;
  const cycles = [...club.cycles];
  let last = sorted[sorted.length - 1];
  const startIdx = sorted.findIndex((c) => c.id === current.id);
  while (sorted.length - startIdx < count && cycles.length < LIMITS.cycles) {
    const nextDate = addDaysIso(last.meetingAt.slice(0, 10), 28) + 'T' + last.meetingAt.slice(11);
    const next = makeCycle({ ...club, cycles }, last.number + 1, nextDate);
    cycles.push(next);
    sorted.push(next);
    last = next;
  }
  return { ...club, cycles };
}

export function createClub(name: string, memberNames: string[], firstMeetingAt: string, now = new Date()): Club | null {
  const cleanName = cleanText(name, LIMITS.name);
  if (!cleanName || !isLocalDateTime(firstMeetingAt)) return null;
  const names = memberNames.map((n) => cleanText(n, LIMITS.name)).filter((n): n is string => Boolean(n));
  const unique = [...new Set(names)];
  if (unique.length < 2 || unique.length > LIMITS.members) return null;
  const members = unique.map((n) => ({ id: newId('m'), name: n }));
  let club: Club = { id: newId('club'), name: cleanName, members, cycles: [], createdAt: now.toISOString() };
  club = { ...club, cycles: [makeCycle(club, 1, firstMeetingAt)] };
  return ensureUpcoming(club);
}

export function progressPulse(cycle: Cycle, club: Club): { finished: number; halfway: number; starting: number; unmarked: number } {
  const counts = { finished: 0, halfway: 0, starting: 0, unmarked: 0 };
  for (const m of club.members) {
    const p = cycle.progress[m.id];
    if (p) counts[p] += 1;
    else counts.unmarked += 1;
  }
  return counts;
}

/** Swap the chooser of a cycle with another member (1-tap turn swap when a chooser travels). */
export function swapChooser(cycle: Cycle, withMemberId: string, club: Club): Cycle {
  if (!club.members.some((m) => m.id === withMemberId) || withMemberId === cycle.chooserId) return cycle;
  return { ...cycle, chooserId: withMemberId };
}

// ---------- ranked-choice ballot ----------

export interface BallotResult {
  winner: number | null;
  tie: number[];
  rounds: { counts: number[]; eliminated: number | null }[];
  votesCast: number;
}

/** Instant-runoff count. Ties for elimination or a final tie are reported so the chooser breaks them. */
export function tallyBallot(ballot: Ballot): BallotResult {
  const n = ballot.titles.length;
  const ballots = Object.values(ballot.votes).map((r) => [...r]);
  const active = new Set(Array.from({ length: n }, (_, i) => i));
  const rounds: BallotResult['rounds'] = [];
  if (ballots.length === 0) return { winner: null, tie: [], rounds, votesCast: 0 };
  for (let guard = 0; guard < n + 1; guard++) {
    const counts = Array.from({ length: n }, () => 0);
    let counted = 0;
    for (const ranks of ballots) {
      const top = ranks.find((r) => active.has(r));
      if (top !== undefined) {
        counts[top] += 1;
        counted += 1;
      }
    }
    const live = [...active];
    if (counted === 0) {
      rounds.push({ counts, eliminated: null });
      return { winner: null, tie: live, rounds, votesCast: ballots.length };
    }
    const best = Math.max(...live.map((i) => counts[i]));
    const leaders = live.filter((i) => counts[i] === best);
    if (best * 2 > counted) {
      rounds.push({ counts, eliminated: null });
      return { winner: leaders[0], tie: [], rounds, votesCast: ballots.length };
    }
    if (live.length <= 2 || leaders.length === live.length) {
      rounds.push({ counts, eliminated: null });
      return { winner: null, tie: leaders, rounds, votesCast: ballots.length };
    }
    const worst = Math.min(...live.map((i) => counts[i]));
    const losers = live.filter((i) => counts[i] === worst);
    if (losers.length > 1) {
      // Tie for last place: let the chooser decide rather than eliminate arbitrarily.
      rounds.push({ counts, eliminated: null });
      return { winner: null, tie: leaders.length > 1 ? leaders : live, rounds, votesCast: ballots.length };
    }
    active.delete(losers[0]);
    rounds.push({ counts, eliminated: losers[0] });
  }
  return { winner: null, tie: [...active], rounds, votesCast: ballots.length };
}

// ---------- pace planner (standout feature) ----------

export interface PaceDay {
  date: string;
  fromPage: number;
  toPage: number;
  throughChapter: number | null;
}

export interface PacePlan {
  daysLeft: number;
  pagesLeft: number;
  pagesPerDay: number;
  status: 'ahead' | 'on_track' | 'behind' | 'done' | 'no_meeting' | 'no_pages';
  expectedPage: number;
  days: PaceDay[];
}

/**
 * Reading Pace Planner: splits the remaining pages across the days left before the meeting,
 * and maps each day's target page to the chapter it reaches so spoiler curtains line up.
 */
export function planPace(input: {
  pages: number;
  chapters: number;
  currentPage: number;
  startDate: string;
  meetingDate: string;
  planStartPage?: number;
}): PacePlan {
  const { pages, chapters, meetingDate } = input;
  const currentPage = Math.max(0, Math.min(input.currentPage, pages || input.currentPage));
  const empty = { daysLeft: 0, pagesLeft: 0, pagesPerDay: 0, expectedPage: currentPage, days: [] as PaceDay[] };
  if (!pages) return { ...empty, status: 'no_pages' };
  if (currentPage >= pages) return { ...empty, status: 'done', expectedPage: pages };
  if (!isIsoDate(input.startDate) || !isIsoDate(meetingDate)) return { ...empty, status: 'no_meeting' };
  const daysLeft = daysBetween(input.startDate, meetingDate);
  if (daysLeft <= 0) return { ...empty, status: 'behind', pagesLeft: pages - currentPage };
  const pagesLeft = pages - currentPage;
  const pagesPerDay = Math.ceil(pagesLeft / daysLeft);
  const days: PaceDay[] = [];
  for (let i = 0; i < daysLeft && i < 120; i++) {
    const from = currentPage + i * pagesPerDay + 1;
    const to = Math.min(pages, currentPage + (i + 1) * pagesPerDay);
    if (from > pages) break;
    days.push({
      date: addDaysIso(input.startDate, i),
      fromPage: from,
      toPage: to,
      throughChapter: chapters > 0 ? Math.max(1, Math.min(chapters, Math.ceil((to / pages) * chapters))) : null,
    });
  }
  return { daysLeft, pagesLeft, pagesPerDay, status: 'on_track', expectedPage: currentPage, days };
}

// ---------- spoiler curtain ----------

/** A note is hidden when it is tied to a chapter beyond the reader's bookmark. */
export function isNoteLocked(note: Note, bookmarkChapter: number): boolean {
  return note.chapter > bookmarkChapter;
}

// ---------- calendar export ----------

function icsEscape(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

function foldLine(line: string): string {
  const out: string[] = [];
  let rest = line;
  while (rest.length > 73) {
    out.push(rest.slice(0, 73));
    rest = ' ' + rest.slice(73);
  }
  out.push(rest);
  return out.join('\r\n');
}

function stampUtc(d: Date): string {
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

/** Floating local time so the meeting shows at the club's own clock time. */
function icsLocal(meetingAt: string, addMinutes = 0): string {
  const [date, time] = meetingAt.split('T');
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, hh, mm + addMinutes));
  return dt.toISOString().slice(0, 19).replace(/[-:]/g, '');
}

export function buildIcs(club: Club, cycles: Cycle[], now = new Date()): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//DevWright Labs//NextChapter//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  for (const c of cycles) {
    if (!isLocalDateTime(c.meetingAt)) continue;
    const book = c.title || 'Book to be chosen';
    lines.push(
      'BEGIN:VEVENT',
      `UID:${club.id}-${c.id}@nextchapter.devwrightlabs`,
      `DTSTAMP:${stampUtc(now)}`,
      `DTSTART:${icsLocal(c.meetingAt)}`,
      `DTEND:${icsLocal(c.meetingAt, 120)}`,
      foldLine(`SUMMARY:${icsEscape(`${club.name}: ${book}`)}`),
      foldLine(
        `DESCRIPTION:${icsEscape(
          `Cycle ${c.number}. Chooser: ${memberName(club, c.chooserId)}. Host: ${memberName(club, c.hostId)}. Discussion lead: ${memberName(club, c.leadId)}.`
        )}`
      ),
      foldLine(`LOCATION:${icsEscape('Host: ' + memberName(club, c.hostId))}`),
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      foldLine(`DESCRIPTION:${icsEscape(`${club.name} meets tomorrow`)}`),
      'TRIGGER:-P1D',
      'END:VALARM',
      'END:VEVENT'
    );
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}
