import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  addDaysIso,
  buildIcs,
  createClub,
  currentCycle,
  daysBetween,
  emptyData,
  ensureUpcoming,
  formatMeeting,
  isLocalDateTime,
  isNoteLocked,
  planPace,
  progressPulse,
  rolesForCycle,
  swapChooser,
  tallyBallot,
  upcomingCycles,
  validateAppData,
  validateClub,
  type Ballot,
} from '../utils/model.ts';
import { buildClubUrl, decodeClubShare, encodeClubShare, parseImport } from '../utils/shareLinks.ts';
import { getPiInitConfig, isPiSandbox, signInWithPi } from '../utils/piSdk.ts';
import { copyClubWithNewIds, salvageAppData } from '../utils/model.ts';
import { loadData, saveData, restoreRecoveredCopy, readRecoveredCopy, listSavedCopies } from '../utils/store.ts';
import { createClubLink, toShareClub } from '../utils/shareLinks.ts';
import { SAMPLE_CLUB } from '../data/sampleClub.ts';
import worker from '../../pages/_worker.js';

function club() {
  const c = createClub('Tuesday Readers', ['Amara', 'Ben', 'Chloe', 'Dev'], '2027-01-12T19:00');
  assert.ok(c);
  return c!;
}

describe('club creation and rotation', () => {
  it('creates a club with three planned cycles and rotating roles', () => {
    const c = club();
    assert.equal(c.cycles.length, 3);
    assert.deepEqual(c.cycles.map((x) => x.meetingAt), ['2027-01-12T19:00', '2027-02-09T19:00', '2027-03-09T19:00']);
    assert.equal(c.members[0].id, c.cycles[0].chooserId);
    assert.equal(c.members[1].id, c.cycles[1].chooserId);
    assert.equal(c.members[2].id, c.cycles[2].chooserId);
    assert.equal(c.members[1].id, c.cycles[0].hostId);
    assert.ok(validateClub(JSON.parse(JSON.stringify(c))));
  });

  it('rejects too few, too many, or unnamed members', () => {
    assert.equal(createClub('Solo', ['Only'], '2027-01-12T19:00'), null);
    assert.equal(createClub('', ['A', 'B'], '2027-01-12T19:00'), null);
    assert.equal(createClub('Bad date', ['A', 'B'], '2027-02-30T19:00'), null);
    const many = Array.from({ length: 13 }, (_, i) => 'M' + i);
    assert.equal(createClub('Big', many, '2027-01-12T19:00'), null);
  });

  it('rotates roles across the member list', () => {
    const members = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }];
    assert.deepEqual(rolesForCycle(members, 3), { chooserId: 'a', hostId: 'b', leadId: 'a' });
  });

  it('swaps the chooser turn only with a club member', () => {
    const c = club();
    const cy = c.cycles[0];
    assert.equal(swapChooser(cy, c.members[2].id, c).chooserId, c.members[2].id);
    assert.equal(swapChooser(cy, 'stranger', c).chooserId, cy.chooserId);
  });

  it('closing a cycle keeps three upcoming cycles planned', () => {
    const c = club();
    const closed = { ...c, cycles: c.cycles.map((x, i) => (i === 0 ? { ...x, closedAt: '2027-01-12T21:00:00.000Z' } : x)) };
    const next = ensureUpcoming(closed);
    const cur = currentCycle(next)!;
    assert.equal(cur.number, 2);
    assert.equal(upcomingCycles(next, 3).length, 3);
    assert.equal(next.cycles.length, 4);
  });
});

describe('progress pulse and spoilers', () => {
  it('counts aggregate progress only', () => {
    const p = progressPulse(SAMPLE_CLUB.cycles[0], SAMPLE_CLUB);
    assert.deepEqual(p, { finished: 3, halfway: 2, starting: 1, unmarked: 0 });
  });

  it('locks notes tied to chapters beyond the bookmark', () => {
    const note = SAMPLE_CLUB.cycles[0].notes[1];
    assert.equal(isNoteLocked(note, 0), true);
    assert.equal(isNoteLocked(note, 4), true);
    assert.equal(isNoteLocked(note, 5), false);
    assert.equal(isNoteLocked(SAMPLE_CLUB.cycles[0].notes[0], 0), true);
    assert.equal(isNoteLocked({ ...note, chapter: 0 }, 0), false);
  });
});

describe('ranked-choice ballot', () => {
  const base: Ballot = { titles: ['A', 'B', 'C'], votes: {}, closed: false, winner: null, tieBrokenByChooser: false };
  it('picks a majority first choice', () => {
    const r = tallyBallot({ ...base, votes: { m1: [1], m2: [1, 0], m3: [0] } });
    assert.equal(r.winner, 1);
  });
  it('redistributes eliminated choices', () => {
    const r = tallyBallot({ ...base, votes: { m1: [0, 2], m2: [0, 2], m3: [1, 2], m4: [1, 2], m5: [2, 0] } });
    assert.equal(r.winner, 0);
    assert.equal(r.rounds[0].eliminated, 2);
  });
  it('reports a tie for the chooser to break', () => {
    const r = tallyBallot({ ...base, votes: { m1: [0], m2: [1] } });
    assert.equal(r.winner, null);
    assert.deepEqual([...r.tie].sort(), [0, 1]);
  });
  it('handles no votes', () => {
    assert.equal(tallyBallot(base).votesCast, 0);
  });
});

describe('reading pace planner', () => {
  it('splits remaining pages across days left and maps chapters', () => {
    const p = planPace({ pages: 300, chapters: 30, currentPage: 100, startDate: '2027-01-02', meetingDate: '2027-01-12' });
    assert.equal(p.daysLeft, 10);
    assert.equal(p.pagesLeft, 200);
    assert.equal(p.pagesPerDay, 20);
    assert.equal(p.days.length, 10);
    assert.deepEqual(p.days[0], { date: '2027-01-02', fromPage: 101, toPage: 120, throughChapter: 12 });
    assert.equal(p.days[9].toPage, 300);
    assert.equal(p.days[9].throughChapter, 30);
  });
  it('reports finished, missing pages, and passed dates', () => {
    assert.equal(planPace({ pages: 100, chapters: 10, currentPage: 100, startDate: '2027-01-02', meetingDate: '2027-01-12' }).status, 'done');
    assert.equal(planPace({ pages: 0, chapters: 0, currentPage: 0, startDate: '2027-01-02', meetingDate: '2027-01-12' }).status, 'no_pages');
    assert.equal(planPace({ pages: 100, chapters: 10, currentPage: 10, startDate: '2027-01-12', meetingDate: '2027-01-12' }).status, 'behind');
  });
  it('handles month and year boundaries', () => {
    assert.equal(addDaysIso('2026-12-31', 1), '2027-01-01');
    assert.equal(daysBetween('2027-02-27', '2027-03-01'), 2);
    assert.equal(formatMeeting('2027-01-12T19:00'), 'Tue, Jan 12 · 7:00 PM');
  });
});

describe('calendar export', () => {
  it('builds a valid .ics with escaped text and floating local time', () => {
    const c = { ...SAMPLE_CLUB, name: 'Readers, Tuesday; Club' };
    const ics = buildIcs(c, c.cycles, new Date('2026-12-27T07:00:00Z'));
    assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
    assert.ok(ics.includes('DTSTART:20270112T190000\r\n'));
    assert.ok(ics.includes('SUMMARY:Readers\\, Tuesday\\; Club: The Time Machine'));
    assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 3);
    assert.ok(ics.trimEnd().endsWith('END:VCALENDAR'));
  });
});

describe('validation of stored, imported, and shared data', () => {
  it('accepts the sample club and a fresh state', () => {
    assert.ok(validateClub(SAMPLE_CLUB));
    assert.ok(validateAppData(emptyData()));
  });

  it('round-trips a shared club link without individual progress or votes', () => {
    const enc = encodeClubShare(SAMPLE_CLUB);
    const decoded = decodeClubShare(enc);
    assert.ok(decoded);
    assert.equal(decoded!.name, SAMPLE_CLUB.name);
    assert.deepEqual(decoded!.cycles[0].notes, SAMPLE_CLUB.cycles[0].notes);
    assert.deepEqual(decoded!.cycles[0].progress, {});
    assert.deepEqual(decoded!.cycles[1].ballot?.votes, {});
    assert.deepEqual(decoded!.cycles[1].ballot?.titles, SAMPLE_CLUB.cycles[1].ballot?.titles);
    assert.ok(buildClubUrl('https://example.test/', SAMPLE_CLUB).startsWith('https://example.test/club#c='));
  });

  it('rejects malformed, truncated, or tampered shared links', () => {
    assert.equal(decodeClubShare(''), null);
    assert.equal(decodeClubShare('!!!not-base64'), null);
    assert.equal(decodeClubShare(encodeClubShare(SAMPLE_CLUB).slice(0, 20)), null);
    assert.equal(decodeClubShare('a'.repeat(20000)), null);
    const bad = structuredClone(SAMPLE_CLUB) as unknown as { cycles: { meetingAt: string }[] };
    bad.cycles[0].meetingAt = '2027-13-40T99:99';
    assert.equal(decodeClubShare(encodeClubShare(bad as never)), null);
  });

  it('rejects invalid dates, unknown members, bad progress, and oversized notes', () => {
    assert.equal(isLocalDateTime('2027-02-29T10:00'), false);
    assert.equal(isLocalDateTime('2028-02-29T10:00'), true);
    const unknownRole = structuredClone(SAMPLE_CLUB);
    unknownRole.cycles[0].chooserId = 'ghost';
    assert.equal(validateClub(unknownRole), null);
    const badProgress = structuredClone(SAMPLE_CLUB) as unknown as { cycles: { progress: Record<string, string> }[] };
    badProgress.cycles[0].progress.sm1 = 'done';
    assert.equal(validateClub(badProgress), null);
    const longNote = structuredClone(SAMPLE_CLUB);
    longNote.cycles[0].notes[0].text = 'x'.repeat(601);
    assert.equal(validateClub(longNote), null);
    const badChapter = structuredClone(SAMPLE_CLUB);
    badChapter.cycles[0].notes[0].chapter = 501;
    assert.equal(validateClub(badChapter), null);
    const pastCount = structuredClone(SAMPLE_CLUB);
    pastCount.cycles[0].chapters = 3;
    assert.ok(validateClub(pastCount), 'notes past a lowered chapter count stay readable');
    const tooMany = structuredClone(SAMPLE_CLUB);
    tooMany.members = Array.from({ length: 13 }, (_, i) => ({ id: 'x' + i, name: 'M' + i }));
    assert.equal(validateClub(tooMany), null);
  });

  it('rejects prototype-pollution and wrong-shape imports without throwing', () => {
    assert.equal(parseImport('{"v":1,"shelf":[],"clubs":[],"bookmarks":{"__proto__":1}}').ok, false);
    assert.equal(parseImport('[]').ok, false);
    assert.equal(parseImport('not json').ok, false);
    assert.equal(parseImport('').ok, false);
    assert.equal(parseImport('{"v":2,"shelf":[],"clubs":[]}').ok, false);
    const ok = parseImport(JSON.stringify({ v: 1, shelf: [], clubs: [SAMPLE_CLUB] }));
    assert.equal(ok.ok, true);
    const dup = parseImport(JSON.stringify({ v: 1, shelf: [], clubs: [SAMPLE_CLUB, SAMPLE_CLUB] }));
    assert.equal(dup.ok, false);
  });

  it('validates shelf books', () => {
    const book = { id: 'b1', title: 'Northanger Abbey', author: 'Jane Austen', pages: 250, chapters: 31, currentPage: 20, currentChapter: 3, status: 'reading', addedAt: '2026-12-27T00:00:00.000Z' };
    assert.ok(validateAppData({ v: 1, shelf: [book], clubs: [] }));
    assert.equal(validateAppData({ v: 1, shelf: [{ ...book, status: 'lost' }], clubs: [] }), null);
    assert.equal(validateAppData({ v: 1, shelf: [{ ...book, currentPage: -1 }], clubs: [] }), null);
    assert.equal(validateAppData({ v: 1, shelf: [{ ...book, title: '' }], clubs: [] }), null);
  });
});

describe('pi sdk config', () => {
  it('uses sandbox only on sandbox origins', () => {
    assert.deepEqual(getPiInitConfig({ hostname: 'sandbox.minepi.com' }), { version: '2.0', sandbox: true });
    assert.equal(isPiSandbox({ hostname: 'nextchapter.pages.dev', referrer: '', ancestorOrigins: [] }), false);
  });
});

describe('worker headers, routes, and Pi auth', () => {
  const assets = {
    fetch: async (req: Request) => {
      const p = new URL(req.url).pathname;
      if (p === '/index.html') return new Response('<html>app</html>', { status: 200, headers: { 'content-type': 'text/html' } });
      if (p === '/favicon.svg') return new Response('<svg/>', { status: 200, headers: { 'content-type': 'image/svg+xml' } });
      return new Response('missing', { status: 404, headers: { 'content-type': 'text/plain' } });
    },
  };

  it('serves SPA routes with PiNet CSP and no robots tag', async () => {
    for (const route of ['/', '/shelf', '/club', '/notes', '/share', '/support']) {
      const res = await worker.fetch(new Request('https://nextchapter.test' + route), { ASSETS: assets });
      assert.equal(res.status, 200, route);
      assert.match(res.headers.get('content-security-policy') || '', /frame-ancestors 'self' https:\/\/\*\.pinet\.com/);
      assert.equal(res.headers.get('x-robots-tag'), null);
      assert.equal(res.headers.get('x-frame-options'), null);
    }
  });

  it('returns 404 with noindex for unknown pages and assets', async () => {
    const missing = await worker.fetch(new Request('https://nextchapter.test/no-such-page'), { ASSETS: assets });
    assert.equal(missing.status, 404);
    assert.equal(missing.headers.get('x-robots-tag'), 'noindex, nofollow');
    const asset = await worker.fetch(new Request('https://nextchapter.test/missing.js'), { ASSETS: assets });
    assert.equal(asset.status, 404);
    assert.equal(asset.headers.get('x-robots-tag'), 'noindex, nofollow');
  });

  it('has no payment endpoints', async () => {
    for (const p of ['/api/pegpay/approve', '/api/pegpay/complete', '/api/pegpay/verify', '/api/pegpay/quote']) {
      const res = await worker.fetch(new Request('https://nextchapter.test' + p, { method: 'POST' }), { ASSETS: assets });
      assert.equal(res.status, 404, p);
    }
    const health = await worker.fetch(new Request('https://nextchapter.test/api/health'), { ASSETS: assets });
    assert.deepEqual(await health.json(), { ok: true, app: 'nextchapter', release: 'free', payments: false });
  });

  it('rejects missing tokens and email/password sign-in', async () => {
    const missing = await worker.fetch(
      new Request('https://nextchapter.test/api/auth/pi', { method: 'POST', body: JSON.stringify({}) }),
      { ASSETS: assets }
    );
    assert.equal(missing.status, 400);
    const email = await worker.fetch(
      new Request('https://nextchapter.test/api/auth/pi', { method: 'POST', body: JSON.stringify({ email: 'a@b.c', password: 'x' }) }),
      { ASSETS: assets }
    );
    assert.equal(email.status, 400);
    const get = await worker.fetch(new Request('https://nextchapter.test/api/auth/pi'), { ASSETS: assets });
    assert.equal(get.status, 405);
  });

  it('verifies Pi tokens server-side via /v2/me', async () => {
    const original = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      assert.equal(String(input), 'https://api.minepi.com/v2/me');
      const auth = (init?.headers as Record<string, string>).Authorization;
      if (auth === 'Bearer good') return new Response(JSON.stringify({ uid: 'u1', username: 'reader' }), { status: 200 });
      return new Response('{}', { status: 401 });
    }) as typeof fetch;
    try {
      const ok = await worker.fetch(
        new Request('https://nextchapter.test/api/auth/pi', { method: 'POST', body: JSON.stringify({ accessToken: 'good' }) }),
        { ASSETS: assets }
      );
      assert.equal(ok.status, 200);
      assert.deepEqual(await ok.json(), { verified: true, user: { uid: 'u1', username: 'reader' } });
      const bad = await worker.fetch(
        new Request('https://nextchapter.test/api/auth/pi', { method: 'POST', body: JSON.stringify({ accessToken: 'bad' }) }),
        { ASSETS: assets }
      );
      assert.equal(bad.status, 401);
    } finally {
      globalThis.fetch = original;
    }
  });
});

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => { map.set(k, String(v)); },
    removeItem: (k: string) => { map.delete(k); },
    clear: () => map.clear(),
    key: (i: number) => [...map.keys()][i] ?? null,
    get length() { return map.size; },
  };
}

describe('saved data survives a lower chapter count and partial corruption', () => {
  it('keeps the club, notes, and shelf after the chapter count is lowered and the app reloads', () => {
    const localStorage = memoryStorage();
    (globalThis as unknown as { window: unknown }).window = { localStorage };
    const c = club();
    const cycle = c.cycles[0];
    cycle.chapters = 12;
    cycle.notes = [{ id: 'nt1', chapter: 8, text: 'A late chapter question', author: 'Amara', createdAt: '2026-12-20T12:00:00.000Z' }];
    const shelf = [{ id: 'bk1', title: 'The Time Machine', author: 'H. G. Wells', pages: 118, chapters: 12, currentPage: 10, currentChapter: 2, status: 'reading' as const, addedAt: '2026-12-20T12:00:00.000Z', finishBy: '2027-01-12' }];
    assert.equal(saveData({ v: 1, shelf, clubs: [c], bookmarks: { [cycle.id]: 2 } }), true);

    // Simulate the old bug: a lower chapter count was saved while a note still points past it.
    const stored = JSON.parse(localStorage.getItem('nextchapter.data.v1')!);
    stored.clubs[0].cycles[0].chapters = 4;
    localStorage.setItem('nextchapter.data.v1', JSON.stringify(stored));

    const loaded = loadData();
    assert.equal(loaded.recovered, false);
    assert.equal(loaded.data.clubs.length, 1);
    assert.equal(loaded.data.shelf.length, 1);
    assert.equal(loaded.data.shelf[0].finishBy, '2027-01-12');
    assert.equal(loaded.data.clubs[0].cycles[0].notes[0].chapter, 8);
    assert.equal(loaded.data.clubs[0].cycles[0].chapters, 4);
  });

  it('keeps valid records when one stored record is invalid, and keeps a recoverable copy', () => {
    const localStorage = memoryStorage();
    (globalThis as unknown as { window: unknown }).window = { localStorage };
    const good = club();
    const shelf = [{ id: 'bk1', title: 'Kept book', author: '', pages: 100, chapters: 10, currentPage: 1, currentChapter: 1, status: 'reading', addedAt: '2026-12-20T12:00:00.000Z' }];
    const raw = JSON.stringify({
      v: 1,
      shelf: [...shelf, { id: 'bad', title: '', status: 'lost' }],
      clubs: [good, { id: 'broken' }],
      bookmarks: { [good.cycles[0].id]: 1, bad: 'nope' },
    });
    localStorage.setItem('nextchapter.data.v1', raw);
    const loaded = loadData();
    assert.equal(loaded.recovered, true);
    assert.equal(loaded.data.shelf.length, 1);
    assert.equal(loaded.data.shelf[0].title, 'Kept book');
    assert.equal(loaded.data.clubs.length, 1);
    assert.equal(loaded.data.clubs[0].name, good.name);
    assert.equal(localStorage.getItem('nextchapter.data.v1'), raw, 'loading must not overwrite the stored data');
    assert.equal(readRecoveredCopy(), raw);

    const restored = restoreRecoveredCopy();
    assert.ok(restored);
    assert.equal(restored!.data.shelf.length, 1);
    assert.equal(restored!.data.clubs.length, 1);
    assert.equal(readRecoveredCopy(), raw);
  });

  it('refuses to save invalid data over what is already stored', () => {
    const localStorage = memoryStorage();
    (globalThis as unknown as { window: unknown }).window = { localStorage };
    const c = club();
    assert.equal(saveData({ v: 1, shelf: [], clubs: [c], bookmarks: {} }), true);
    const before = localStorage.getItem('nextchapter.data.v1');
    assert.equal(saveData({ v: 1, shelf: 'oops', clubs: [] } as never), false);
    assert.equal(localStorage.getItem('nextchapter.data.v1'), before);
  });

  it('salvages valid notes when another note in the same cycle is invalid', () => {
    const c = club();
    c.cycles[0].notes = [
      { id: 'ok', chapter: 1, text: 'Keep me', author: 'Amara', createdAt: '2026-12-20T12:00:00.000Z' },
      { id: 'bad', chapter: 1, text: '', author: 'Amara', createdAt: '2026-12-20T12:00:00.000Z' },
    ];
    const salvaged = salvageAppData({ v: 1, shelf: [], clubs: [c], bookmarks: {} });
    assert.equal(salvaged.data.clubs.length, 1);
    assert.deepEqual(salvaged.data.clubs[0].cycles[0].notes.map((n) => n.id), ['ok']);
  });
});

describe('share link privacy and size', () => {
  it('decoded share links contain no individual progress or votes', () => {
    const decoded = decodeClubShare(encodeClubShare(SAMPLE_CLUB));
    assert.ok(decoded);
    const json = JSON.stringify(decoded);
    for (const cycle of decoded!.cycles) {
      assert.deepEqual(cycle.progress, {});
      if (cycle.ballot) assert.deepEqual(cycle.ballot.votes, {});
    }
    assert.equal(json.includes('finished'), false);
    assert.equal(json.includes('halfway'), false);
    assert.ok(decoded!.cycles[0].notes.length > 0, 'notes are still included');

    // An older link that embedded the whole club is stripped on decode too.
    const legacy = Buffer.from(JSON.stringify({ v: 1, kind: 'club', club: SAMPLE_CLUB })).toString('base64url');
    const fromLegacy = decodeClubShare(legacy);
    assert.ok(fromLegacy);
    assert.deepEqual(fromLegacy!.cycles[0].progress, {});
    assert.deepEqual(fromLegacy!.cycles[1].ballot?.votes, {});
    assert.deepEqual(toShareClub(SAMPLE_CLUB).cycles[0].progress, {});
  });

  it('refuses a share link longer than 16,000 characters', () => {
    const c = club();
    c.cycles[0].notes = Array.from({ length: 80 }, (_, i) => ({
      id: 'n' + i,
      chapter: 1,
      text: 'x'.repeat(600),
      author: 'Amara',
      createdAt: '2026-12-20T12:00:00.000Z',
    }));
    const result = createClubLink('https://example.test', c);
    assert.equal(result.ok, false);
    const small = createClubLink('https://example.test', club());
    assert.equal(small.ok, true);
  });

  it('gives a copied club fresh cycle ids', () => {
    const copy = copyClubWithNewIds(SAMPLE_CLUB);
    assert.notEqual(copy.id, SAMPLE_CLUB.id);
    const original = new Set(SAMPLE_CLUB.cycles.map((c) => c.id));
    for (const cycle of copy.cycles) assert.equal(original.has(cycle.id), false);
    assert.equal(new Set(copy.cycles.map((c) => c.id)).size, copy.cycles.length);
  });
});

describe('Pi sign-in fails closed', () => {
  async function attempt(fetchImpl: typeof fetch) {
    const original = globalThis.fetch;
    globalThis.fetch = fetchImpl;
    (globalThis as unknown as { window: unknown }).window = {
      Pi: {
        init: () => {},
        authenticate: async () => ({ user: { uid: 'sdk-user', username: 'sdkname' }, accessToken: 'token' }),
      },
      setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
      location: { hostname: 'nextchapter.test' },
    };
    try {
      return await signInWithPi();
    } finally {
      globalThis.fetch = original;
    }
  }

  it('rejects sign-in when verification is unavailable', async () => {
    await assert.rejects(() => attempt(async () => { throw new Error('offline'); }), /could not be verified/);
    await assert.rejects(() => attempt(async () => new Response('missing', { status: 404 })), /could not be verified/);
    await assert.rejects(() => attempt(async () => new Response('no', { status: 405 })), /could not be verified/);
  });

  it('accepts only the server-verified user', async () => {
    const res = await attempt(async () => new Response(JSON.stringify({ verified: true, user: { uid: 'server-user', username: 'servername' } }), { status: 200, headers: { 'content-type': 'application/json' } }));
    assert.deepEqual(res.user, { uid: 'server-user', username: 'servername' });
    await assert.rejects(() => attempt(async () => new Response(JSON.stringify({ verified: false }), { status: 401 })), /could not verify/);
  });
});

describe('restoring the recovered copy merges instead of overwriting', () => {
  const book = (id: string, title: string) => ({ id, title, author: '', pages: 100, chapters: 10, currentPage: 1, currentChapter: 1, status: 'reading' as const, addedAt: '2026-12-20T12:00:00.000Z' });

  function damagedWithCopy() {
    const localStorage = memoryStorage();
    (globalThis as unknown as { window: unknown }).window = { localStorage };
    const c = club();
    c.cycles[0].notes = [{ id: 'nt_old', chapter: 1, text: 'Recovered note', author: 'Amara', createdAt: '2026-12-20T12:00:00.000Z' }];
    const raw = JSON.stringify({ v: 1, shelf: [book('bk_old', 'Recovered book')], clubs: [c, { id: 'broken' }], bookmarks: {} });
    localStorage.setItem('nextchapter.data.v1', raw);
    const loaded = loadData();
    assert.equal(loaded.recovered, true);
    assert.equal(readRecoveredCopy(), raw);
    return { localStorage, c, loaded };
  }

  it('a book added after recovery survives a restore, and recovered records are merged back', () => {
    const { localStorage, c, loaded } = damagedWithCopy();
    // The user keeps working and adds a new book and a new note after recovery.
    const after = structuredClone(loaded.data);
    after.shelf.push(book('bk_new', 'Added after recovery'));
    after.clubs[0].cycles[0].notes.push({ id: 'nt_new', chapter: 1, text: 'Note after recovery', author: 'Ben', createdAt: '2026-12-21T12:00:00.000Z' });
    assert.equal(saveData(after), true);

    const restored = restoreRecoveredCopy();
    assert.ok(restored);
    const stored = JSON.parse(localStorage.getItem('nextchapter.data.v1')!);
    assert.deepEqual(stored.shelf.map((b: { id: string }) => b.id).sort(), ['bk_new', 'bk_old']);
    assert.deepEqual(restored!.data.shelf.map((b) => b.id).sort(), ['bk_new', 'bk_old']);
    assert.deepEqual(stored.clubs[0].cycles[0].notes.map((n: { id: string }) => n.id).sort(), ['nt_new', 'nt_old']);
    assert.equal(stored.clubs[0].id, c.id);
    assert.ok(readRecoveredCopy(), 'the recovered copy stays downloadable');
    assert.equal(loadData().recovered, false);
  });

  it('keeps the current version when a recovered record has the same id', () => {
    const { loaded } = damagedWithCopy();
    const after = structuredClone(loaded.data);
    after.shelf[0].title = 'Edited after recovery';
    after.shelf[0].currentPage = 42;
    after.clubs[0].cycles[0].notes[0].text = 'Edited note';
    assert.equal(saveData(after), true);
    const restored = restoreRecoveredCopy();
    assert.ok(restored);
    assert.equal(restored!.data.shelf.length, 1);
    assert.equal(restored!.data.shelf[0].title, 'Edited after recovery');
    assert.equal(restored!.data.shelf[0].currentPage, 42);
    assert.equal(restored!.data.clubs[0].cycles[0].notes[0].text, 'Edited note');
  });

  it('an unreadable recovered copy changes nothing', () => {
    const { localStorage, loaded } = damagedWithCopy();
    const after = structuredClone(loaded.data);
    after.shelf.push(book('bk_new', 'Added after recovery'));
    assert.equal(saveData(after), true);
    const before = localStorage.getItem('nextchapter.data.v1');

    for (const bad of ['{not json', '[1,2,3]', '"text"', 'null', JSON.stringify({ v: 2, shelf: [], clubs: [] })]) {
      localStorage.setItem('nextchapter.data.v1.corrupt', bad);
      assert.equal(restoreRecoveredCopy(), null, bad);
      assert.equal(localStorage.getItem('nextchapter.data.v1'), before, bad);
      assert.equal(localStorage.getItem('nextchapter.data.v1.corrupt'), bad);
    }
    const kept = JSON.parse(localStorage.getItem('nextchapter.data.v1')!);
    assert.ok(kept.shelf.some((b: { id: string }) => b.id === 'bk_new'));
  });
});

describe('restore follow-ups: preserve unreadable current data, count skipped records, keep full copies', () => {
  const book = (id: string, title: string) => ({ id, title, author: '', pages: 100, chapters: 10, currentPage: 1, currentChapter: 1, status: 'reading' as const, addedAt: '2026-12-20T12:00:00.000Z' });

  function damagedWithCopy() {
    const localStorage = memoryStorage();
    (globalThis as unknown as { window: unknown }).window = { localStorage };
    const c = club();
    c.cycles[0].notes = [{ id: 'nt_old', chapter: 1, text: 'Recovered note', author: 'Amara', createdAt: '2026-12-20T12:00:00.000Z' }];
    const raw = JSON.stringify({ v: 1, shelf: [book('bk_old', 'Recovered book')], clubs: [c, { id: 'broken' }], bookmarks: {} });
    localStorage.setItem('nextchapter.data.v1', raw);
    const loaded = loadData();
    assert.equal(loaded.recovered, true);
    assert.equal(readRecoveredCopy(), raw);
    return { localStorage, c, loaded, raw };
  }

  function storedCopies(ls: ReturnType<typeof memoryStorage>) {
    return [
      ls.getItem('nextchapter.data.v1'),
      ls.getItem('nextchapter.data.v1.corrupt'),
      ls.getItem('nextchapter.data.v1.corrupt.displaced'),
    ];
  }

  it('keeps unreadable current data that differs from the recovered copy', () => {
    const { localStorage, raw } = damagedWithCopy();
    const unreadableNow = '{"v":1,"shelf":[{"id":"bk_later","title":"Written later but damaged"';
    assert.notEqual(unreadableNow, raw);
    localStorage.setItem('nextchapter.data.v1', unreadableNow);
    const restored = restoreRecoveredCopy();
    assert.ok(restored);
    assert.equal(restored!.restoreRefused, undefined);
    assert.ok(storedCopies(localStorage).includes(unreadableNow), 'the unreadable current data is preserved');
    assert.equal(readRecoveredCopy(), raw, 'the recovered copy is still downloadable');
    const stored = JSON.parse(localStorage.getItem('nextchapter.data.v1')!);
    assert.ok(stored.shelf.some((b: { id: string }) => b.id === 'bk_old'));
  });

  it('refuses to overwrite data saved by a newer version', () => {
    const { localStorage } = damagedWithCopy();
    const newer = JSON.stringify({ v: 2, shelf: [], clubs: [], bookmarks: {}, futureField: true });
    localStorage.setItem('nextchapter.data.v1', newer);
    const restored = restoreRecoveredCopy();
    assert.ok(restored);
    assert.equal(restored!.restoreRefused, 'newer-version');
    assert.equal(localStorage.getItem('nextchapter.data.v1'), newer);
  });

  it('refuses the restore when the unreadable current data cannot be preserved', () => {
    const { localStorage } = damagedWithCopy();
    const unreadableNow = '{broken later data';
    localStorage.setItem('nextchapter.data.v1', unreadableNow);
    const originalSet = localStorage.setItem;
    localStorage.setItem = (k: string, v: string) => {
      if (k !== 'nextchapter.data.v1') throw new Error('quota');
      originalSet(k, v);
    };
    const restored = restoreRecoveredCopy();
    localStorage.setItem = originalSet;
    assert.ok(restored);
    assert.equal(restored!.restoreRefused, 'preserve-failed');
    assert.equal(localStorage.getItem('nextchapter.data.v1'), unreadableNow);
  });

  it('counts recovered books left out because the shelf is full', () => {
    const localStorage = memoryStorage();
    (globalThis as unknown as { window: unknown }).window = { localStorage };
    const recoveredShelf = Array.from({ length: 5 }, (_, i) => book('bk_rec_' + i, 'Recovered ' + i));
    const raw = JSON.stringify({ v: 1, shelf: [...recoveredShelf, { id: 'broken' }], clubs: [], bookmarks: {} });
    localStorage.setItem('nextchapter.data.v1', raw);
    const loaded = loadData();
    assert.equal(loaded.recovered, true);
    const full = structuredClone(loaded.data);
    full.shelf = Array.from({ length: 200 }, (_, i) => book('bk_cur_' + i, 'Current ' + i));
    assert.equal(saveData(full), true);
    const restored = restoreRecoveredCopy();
    assert.ok(restored);
    assert.equal(restored!.data.shelf.length, 200);
    assert.equal(restored!.skipped, 5);
    assert.ok(restored!.dropped >= 5, 'skipped records are included in the dropped count');
    assert.equal(restored!.data.shelf.some((b) => b.id.startsWith('bk_rec_')), false);
  });

  it('counts recovered notes left out because a cycle already has the maximum', () => {
    const localStorage = memoryStorage();
    (globalThis as unknown as { window: unknown }).window = { localStorage };
    const c = club();
    const note = (id: string) => ({ id, chapter: 1, text: 'Note ' + id, author: 'Amara', createdAt: '2026-12-20T12:00:00.000Z' });
    c.cycles[0].notes = [note('nt_rec_1'), note('nt_rec_2')];
    const raw = JSON.stringify({ v: 1, shelf: [], clubs: [c, { id: 'broken' }], bookmarks: {} });
    localStorage.setItem('nextchapter.data.v1', raw);
    const loaded = loadData();
    assert.equal(loaded.recovered, true);
    const full = structuredClone(loaded.data);
    full.clubs[0].cycles[0].notes = Array.from({ length: 80 }, (_, i) => note('nt_cur_' + i));
    assert.equal(saveData(full), true);
    const restored = restoreRecoveredCopy();
    assert.ok(restored);
    assert.equal(restored!.data.clubs[0].cycles[0].notes.length, 80);
    assert.equal(restored!.skipped, 2);
  });

  it('stores a recovered copy longer than 400,000 characters in full', () => {
    const localStorage = memoryStorage();
    (globalThis as unknown as { window: unknown }).window = { localStorage };
    const big = '{"v":1,"shelf":"oops","pad":"' + 'x'.repeat(450000) + '"}';
    assert.ok(big.length > 400000);
    localStorage.setItem('nextchapter.data.v1', big);
    const loaded = loadData();
    assert.equal(loaded.recovered, true);
    assert.equal(loaded.copyFailed, false);
    assert.equal(readRecoveredCopy(), big);
  });

  it('reports when the recovered copy cannot be stored', () => {
    const localStorage = memoryStorage();
    (globalThis as unknown as { window: unknown }).window = { localStorage };
    const originalSet = localStorage.setItem;
    localStorage.setItem('nextchapter.data.v1', '{"v":1,"shelf":"oops"}');
    localStorage.setItem = (k: string, v: string) => {
      if (k.startsWith('nextchapter.data.v1.corrupt')) throw new Error('quota');
      originalSet(k, v);
    };
    const loaded = loadData();
    localStorage.setItem = originalSet;
    assert.equal(loaded.recovered, true);
    assert.equal(loaded.copyFailed, true);
    // The unreadable data is still on the device, so it is offered for download.
    assert.equal(loaded.hasRecoveredCopy, true);
    assert.deepEqual(listSavedCopies().map((c) => c.raw), ['{"v":1,"shelf":"oops"}']);
  });
});

describe('recovery copies: keep every distinct copy, download each, and refuse newer data on save', () => {
  const CORRUPT = 'nextchapter.data.v1.corrupt';
  const DISPLACED = 'nextchapter.data.v1.corrupt.displaced';
  const DATA = 'nextchapter.data.v1';

  function fresh() {
    const localStorage = memoryStorage();
    (globalThis as unknown as { window: unknown }).window = { localStorage };
    return localStorage;
  }

  function copies(ls: ReturnType<typeof memoryStorage>) {
    return [ls.getItem(DATA), ls.getItem(CORRUPT), ls.getItem(DISPLACED)];
  }

  it('keeps the earlier recovered copy when a different, longer damaged copy arrives', () => {
    const ls = fresh();
    const earlier = '{earlier damaged';
    const longer = '{"v":1,"shelf":[{"id":"bk_later","title":"A different and longer damaged copy"';
    assert.ok(longer.length > earlier.length);
    ls.setItem(CORRUPT, earlier);
    ls.setItem(DATA, longer);
    const loaded = loadData();
    assert.equal(loaded.recovered, true);
    assert.equal(loaded.copyFailed, false);
    assert.ok(copies(ls).includes(earlier), 'the earlier copy is kept');
    assert.ok(copies(ls).includes(longer), 'the longer copy is kept');
    assert.equal(ls.getItem(CORRUPT), earlier, 'the earlier copy stays in its slot');
    assert.equal(ls.getItem(DISPLACED), longer, 'the different longer copy is kept beside it');
    const downloads = listSavedCopies();
    assert.deepEqual(downloads.map((c) => c.raw).sort(), [earlier, longer].sort());
    assert.ok(downloads.some((c) => c.key === DISPLACED && c.filename === 'nextchapter-set-aside-copy.json'));
    assert.ok(downloads.some((c) => c.key === CORRUPT));
  });

  it('still keeps a different shorter damaged copy beside the earlier one', () => {
    const ls = fresh();
    const earlier = '{"v":1,"shelf":[{"id":"bk_first","title":"Earlier and longer damaged copy"';
    const shorter = '{short';
    ls.setItem(CORRUPT, earlier);
    ls.setItem(DATA, shorter);
    loadData();
    assert.equal(ls.getItem(CORRUPT), earlier);
    assert.equal(ls.getItem(DISPLACED), shorter);
    assert.deepEqual(listSavedCopies().map((c) => c.raw).sort(), [earlier, shorter].sort());
  });

  it('does not replace either saved copy when a third distinct damaged copy arrives', () => {
    const ls = fresh();
    const first = '{first damaged copy';
    const second = '{second damaged copy, different';
    const third = '{"v":1,"shelf":"third distinct damaged copy that is longer than both"';
    ls.setItem(CORRUPT, first);
    ls.setItem(DISPLACED, second);
    ls.setItem(DATA, third);
    const loaded = loadData();
    assert.equal(loaded.copyFailed, true);
    assert.equal(ls.getItem(CORRUPT), first);
    assert.equal(ls.getItem(DISPLACED), second);
    assert.equal(ls.getItem(DATA), third, 'the third copy stays where it was stored');
    const downloads = listSavedCopies().map((c) => c.raw);
    assert.ok(downloads.includes(first));
    assert.ok(downloads.includes(second));
    assert.ok(downloads.includes(third));
    assert.equal(saveData(emptyData()), false, 'a save must not drop the third copy');
    assert.equal(ls.getItem(DATA), third);
    assert.equal(ls.getItem(CORRUPT), first);
    assert.equal(ls.getItem(DISPLACED), second);
  });

  it('lists the set-aside copy for download even after the current data is readable again', () => {
    const ls = fresh();
    const recovered = '{recovered damaged';
    const displaced = '{set aside damaged copy';
    ls.setItem(DATA, JSON.stringify(emptyData()));
    ls.setItem(CORRUPT, recovered);
    ls.setItem(DISPLACED, displaced);
    const loaded = loadData();
    assert.equal(loaded.recovered, false);
    assert.equal(loaded.hasRecoveredCopy, true);
    assert.deepEqual(listSavedCopies().map((c) => c.key), [CORRUPT, DISPLACED]);
  });

  it('normal saves refuse to overwrite data saved by a newer version', () => {
    const ls = fresh();
    const newer = JSON.stringify({ v: 2, shelf: [], clubs: [], bookmarks: {}, futureField: true });
    ls.setItem(DATA, newer);
    assert.equal(saveData(emptyData()), false);
    assert.equal(ls.getItem(DATA), newer);
    assert.equal(ls.getItem(CORRUPT), null);
  });
});
