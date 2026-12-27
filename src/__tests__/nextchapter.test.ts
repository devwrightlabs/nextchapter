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
import { getPiInitConfig, isPiSandbox } from '../utils/piSdk.ts';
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

  it('round-trips a shared club link', () => {
    const enc = encodeClubShare(SAMPLE_CLUB);
    assert.deepEqual(decodeClubShare(enc), SAMPLE_CLUB);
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
    badChapter.cycles[0].notes[0].chapter = 99;
    assert.equal(validateClub(badChapter), null);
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
