import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { CalendarPlus, Lock } from 'lucide-react';
import { EmptyState, ErrorState, SignInGate, SuccessBanner, btnPrimary, btnSecondary, inputCls, labelCls } from '../components/StateViews';
import {
  LIMITS,
  buildIcs,
  cleanText,
  createClub,
  copyClubWithNewIds,
  currentCycle,
  ensureUpcoming,
  formatMeeting,
  highestNoteChapter,
  intIn,
  isLocalDateTime,
  memberName,
  newId,
  progressPulse,
  sortedCycles,
  swapChooser,
  tallyBallot,
  upcomingCycles,
  type AppData,
  type Club,
  type Cycle,
  type Progress,
} from '../utils/model';
import { createClubLink, decodeClubShare, exportBackup, readHashParam } from '../utils/shareLinks';
import type { PiUser } from '../utils/piSdk';

interface Props {
  user: PiUser | null;
  data: AppData;
  onChange: (d: AppData) => boolean;
}

export function downloadText(filename: string, text: string, type: string) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function safeFilename(name: string): string {
  return name.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'club';
}

function parseCount(v: string, max: number): number | null {
  if (!v.trim()) return 0;
  if (!/^\d{1,6}$/.test(v.trim())) return null;
  return intIn(Number(v.trim()), 0, max);
}

export function ClubPage({ user, data, onChange }: Props) {
  const location = useLocation();
  const sharedRaw = readHashParam(location.hash, 'c');
  const shared = useMemo(() => (sharedRaw ? decodeClubShare(sharedRaw) : null), [sharedRaw]);

  if (sharedRaw) {
    if (!shared) {
      return (
        <ErrorState
          title="This club link could not be read"
          body="The link is incomplete or was changed. Ask your club for a fresh NextChapter link."
          action={<Link to="/" className={`${btnPrimary} w-full`}>Back to NextChapter home</Link>}
        />
      );
    }
    return <SharedClubView club={shared} canSave={Boolean(user)} data={data} onChange={onChange} />;
  }

  if (!user) return <SignInGate what="your club schedule" />;
  return <MyClubs data={data} onChange={onChange} />;
}

function CycleCard({ club, cycle, highlight }: { club: Club; cycle: Cycle; highlight?: boolean }) {
  return (
    <li className={`rounded-2xl border p-3 ${highlight ? 'border-[#E8A33D] bg-[#FFF9EE]' : 'border-[#EDE6F3] bg-white'}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-wider text-[#5B4E6B]">Cycle {cycle.number}{cycle.closedAt ? ' · closed' : ''}</p>
          <p className="break-words text-sm font-bold">{cycle.title || 'Book to be chosen'}{cycle.author ? ` · ${cycle.author}` : ''}</p>
          <p className="text-xs text-[#5B4E6B]">{formatMeeting(cycle.meetingAt)}</p>
        </div>
      </div>
      <dl className="mt-2 grid grid-cols-3 gap-1 text-xs">
        {[
          ['Picks', cycle.chooserId],
          ['Hosts', cycle.hostId],
          ['Leads', cycle.leadId],
        ].map(([label, id]) => (
          <div key={label} className="min-w-0 rounded-xl bg-[#F6F1FA] px-2 py-1.5">
            <dt className="font-semibold text-[#5B4E6B]">{label}</dt>
            <dd className="truncate font-bold text-[#3B2A5C]">{memberName(club, id)}</dd>
          </div>
        ))}
      </dl>
    </li>
  );
}

function SharedClubView({ club, canSave, data, onChange }: { club: Club; canSave: boolean; data: AppData; onChange: (d: AppData) => boolean }) {
  const current = currentCycle(club);
  const [saved, setSaved] = useState<string | null>(null);
  const pulse = current ? progressPulse(current, club) : null;
  const lockedNotes = current ? current.notes.length : 0;

  function saveCopy() {
    if (data.clubs.length >= LIMITS.clubs) return setSaved('You already have the maximum number of clubs on this device.');
    const copy = copyClubWithNewIds(club);
    if (!onChange({ ...data, clubs: [...data.clubs, copy] })) {
      setSaved(null);
      return;
    }
    setSaved(`Saved a copy of ${club.name} to this device.`);
  }

  return (
    <div className="space-y-4">
      <section>
        <p className="text-xs font-bold uppercase tracking-wider text-[#B8741A]">Shared club preview · read-only</p>
        <h1 className="mt-1 break-words text-2xl font-bold">{club.name}</h1>
        <p className="mt-1 text-sm text-[#5B4E6B]">{club.members.length} members · {club.cycles.length} planned cycles</p>
      </section>
      {current && (
        <section className="rounded-3xl border border-[#E1D7EA] bg-white p-4">
          <p className="text-xs font-bold uppercase tracking-wider text-[#5B4E6B]">Current book</p>
          <p className="break-words text-lg font-bold">{current.title || 'Book to be chosen'}</p>
          {current.author && <p className="text-xs text-[#5B4E6B]">{current.author}</p>}
          <p className="mt-2 text-sm font-semibold text-[#3B2A5C]">Next meeting · {formatMeeting(current.meetingAt)}</p>
          {pulse && (
            <p className="mt-1 text-xs font-semibold text-[#3B2A5C]">
              Progress pulse: {pulse.finished} finished · {pulse.halfway} halfway · {pulse.starting} starting
            </p>
          )}
          <p className="mt-2 flex items-center gap-1.5 text-xs text-[#5B4E6B]">
            <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
            {lockedNotes} discussion note{lockedNotes === 1 ? '' : 's'} · each opens only past your own chapter bookmark
          </p>
        </section>
      )}
      <section>
        <h2 className="text-base font-bold">Schedule and roles</h2>
        <ol className="mt-2 space-y-2">
          {sortedCycles(club).map((c) => <CycleCard key={c.id} club={club} cycle={c} highlight={current?.id === c.id} />)}
        </ol>
      </section>
      <section className="space-y-2 rounded-3xl border border-[#E1D7EA] bg-white p-4">
        <button
          type="button"
          className={`${btnPrimary} w-full`}
          onClick={() => downloadText(`${safeFilename(club.name)}-meetings.ics`, buildIcs(club, sortedCycles(club).filter((c) => !c.closedAt)), 'text/calendar')}
        >
          <CalendarPlus className="h-5 w-5" aria-hidden="true" /> Add meetings to calendar (.ics)
        </button>
        {canSave ? (
          <button type="button" onClick={saveCopy} className={`${btnSecondary} w-full`}>Save a copy to my clubs</button>
        ) : (
          <Link to="/" className={`${btnSecondary} w-full`}>Open NextChapter home</Link>
        )}
        {saved && <SuccessBanner message={saved} />}
      </section>
    </div>
  );
}

function MyClubs({ data, onChange }: { data: AppData; onChange: (d: AppData) => boolean }) {
  const [activeId, setActiveId] = useState<string | null>(data.clubs[0]?.id ?? null);
  const [creating, setCreating] = useState(data.clubs.length === 0);
  const club = data.clubs.find((c) => c.id === activeId) ?? data.clubs[0] ?? null;

  function saveClub(next: Club): boolean {
    return onChange({ ...data, clubs: data.clubs.map((c) => (c.id === next.id ? next : c)) });
  }

  return (
    <div className="space-y-4">
      <section>
        <h1 className="text-2xl font-bold">Club schedule</h1>
        <p className="mt-1 text-sm leading-relaxed text-[#5B4E6B]">
          Who picks the next book, when you meet, who hosts, and who leads. The next three cycles stay visible so anyone who misses a meeting can catch up.
        </p>
      </section>

      {data.clubs.length > 1 && (
        <label className={labelCls}>Club
          <select className={inputCls} value={club?.id ?? ''} onChange={(e) => setActiveId(e.target.value)}>
            {data.clubs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
      )}

      {creating || !club ? (
        <CreateClubForm
          onCancel={data.clubs.length ? () => setCreating(false) : undefined}
          onCreate={(c) => {
            if (!onChange({ ...data, clubs: [...data.clubs, c] })) return;
            setActiveId(c.id);
            setCreating(false);
          }}
          full={data.clubs.length >= LIMITS.clubs}
        />
      ) : (
        <>
          <ClubDashboard club={club} onSave={saveClub} />
          <button type="button" onClick={() => setCreating(true)} className={`${btnSecondary} w-full`}>Start another club</button>
        </>
      )}
    </div>
  );
}

function CreateClubForm({ onCreate, onCancel, full }: { onCreate: (c: Club) => void; onCancel?: () => void; full: boolean }) {
  const [name, setName] = useState('');
  const [members, setMembers] = useState('');
  const [meeting, setMeeting] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (full) return <EmptyState title="Club limit reached" body="This device already holds the maximum number of clubs." />;

  function submit() {
    setError(null);
    const names = members.split(/[\n,]/).map((s) => s.trim()).filter(Boolean);
    if (!cleanText(name, LIMITS.name)) return setError('Give your club a name (up to 60 characters).');
    if (names.length < 2) return setError('Add at least two members, one per line, so turns can rotate.');
    if (names.length > LIMITS.members) return setError('Keep the club to 12 members so everyone gets a turn.');
    if (!isLocalDateTime(meeting)) return setError('Pick the date and time of the first meeting.');
    const club = createClub(name, names, meeting);
    if (!club) return setError('Check the club details and try again.');
    onCreate(club);
  }

  return (
    <form className="space-y-3 rounded-3xl border border-[#E1D7EA] bg-white p-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <h2 className="text-lg font-bold">Create your club</h2>
      <p className="text-sm text-[#5B4E6B]">List members in the order they take turns choosing.</p>
      <label className={labelCls}>Club name
        <input className={inputCls} value={name} maxLength={LIMITS.name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className={labelCls}>Members (one per line)
        <textarea className={`${inputCls} min-h-[120px] py-2`} value={members} onChange={(e) => setMembers(e.target.value)} />
      </label>
      <label className={labelCls}>First meeting
        <input className={inputCls} type="datetime-local" value={meeting} onChange={(e) => setMeeting(e.target.value)} />
      </label>
      {error && <p className="rounded-2xl border border-[#E7C7B4] bg-[#FFF8F4] px-3 py-3 text-sm text-[#8A3E22]" role="alert">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" className={`${btnPrimary} flex-1`}>Create club</button>
        {onCancel && <button type="button" onClick={onCancel} className={`${btnSecondary} flex-1`}>Cancel</button>}
      </div>
    </form>
  );
}

function ClubDashboard({ club, onSave }: { club: Club; onSave: (c: Club) => boolean }) {
  const current = currentCycle(club);
  const [success, setSuccess] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);

  if (!current) return <EmptyState title="No cycles yet" body="This club has no planned cycles." />;

  const pulse = progressPulse(current, club);
  const upcoming = upcomingCycles(club, 3);

  const [tooLarge, setTooLarge] = useState(false);

  function updateCycle(id: string, fn: (c: Cycle) => Cycle): boolean {
    return onSave({ ...club, cycles: club.cycles.map((c) => (c.id === id ? fn(c) : c)) });
  }

  async function copyLink() {
    setError(null);
    setSuccess(null);
    setTooLarge(false);
    const built = createClubLink(window.location.origin, club);
    if (!built.ok) {
      setLink(null);
      setTooLarge(true);
      setError(built.error);
      return;
    }
    setLink(built.url);
    try {
      await navigator.clipboard.writeText(built.url);
      setSuccess('Club link copied. Anyone with it can view the schedule and read the discussion notes. Individual progress and ballot votes are not included.');
    } catch {
      setSuccess('Club link ready below. Copy it to share. It includes discussion notes, which anyone who decodes the link can read.');
    }
  }

  return (
    <div className="space-y-4">
      {success && <SuccessBanner message={success} />}
      {error && <p className="rounded-2xl border border-[#E7C7B4] bg-[#FFF8F4] px-3 py-3 text-sm text-[#8A3E22]" role="alert">{error}</p>}

      <section className="rounded-3xl border border-[#E1D7EA] bg-white p-4">
        <p className="break-words text-xs font-bold uppercase tracking-wider text-[#B8741A]">{club.name} · cycle {current.number}</p>
        <h2 className="mt-1 break-words text-xl font-bold">{current.title || 'Book to be chosen'}</h2>
        {current.author && <p className="text-xs text-[#5B4E6B]">{current.author}{current.pages ? ` · ${current.pages} pages` : ''}{current.chapters ? ` · ${current.chapters} chapters` : ''}</p>}
        <p className="mt-2 text-sm font-semibold text-[#3B2A5C]">
          {current.closedAt ? 'Last meeting' : 'Next meeting'} · {formatMeeting(current.meetingAt)}
        </p>
        <dl className="mt-3 grid grid-cols-3 gap-1 text-xs">
          {[['Picks', current.chooserId], ['Hosts', current.hostId], ['Leads', current.leadId]].map(([label, id]) => (
            <div key={label} className="min-w-0 rounded-xl bg-[#F6F1FA] px-2 py-1.5">
              <dt className="font-semibold text-[#5B4E6B]">{label}</dt>
              <dd className="truncate font-bold text-[#3B2A5C]">{memberName(club, id)}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            className={btnSecondary}
            onClick={() => {
              downloadText(`${safeFilename(club.name)}-cycle-${current.number}.ics`, buildIcs(club, [current]), 'text/calendar');
              setSuccess('Calendar file downloaded for the next meeting.');
            }}
          >
            <CalendarPlus className="h-4 w-4" aria-hidden="true" /> Add to calendar
          </button>
          <button type="button" className={btnSecondary} onClick={copyLink}>Share club link</button>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-[#5B4E6B]">
          Before you share: the link includes the schedule and discussion notes. Anyone who opens or decodes the link can read those notes. Individual progress and ballot votes are not included.
        </p>
        {tooLarge && (
          <button
            type="button"
            className={`${btnSecondary} mt-2 w-full`}
            onClick={() => {
              downloadText(`${safeFilename(club.name)}-backup.json`, exportBackup({ v: 1, shelf: [], clubs: [club], bookmarks: {} }), 'application/json');
              setSuccess('Backup file downloaded. Send the file instead of a link.');
            }}
          >Download backup file instead</button>
        )}
        {link && (
          <label className={`${labelCls} mt-2 block`}>Club link
            <input className={inputCls} readOnly value={link} onFocus={(e) => e.currentTarget.select()} />
          </label>
        )}
        <Link to="/notes" className={`${btnSecondary} mt-2 w-full`}>Discussion notes ({current.notes.length})</Link>
      </section>

      {!current.closedAt && <BookPicker club={club} cycle={current} onUpdate={(fn) => updateCycle(current.id, fn)} onMessage={setSuccess} onError={setError} />}

      <ProgressPulse club={club} cycle={current} pulse={pulse} onUpdate={(fn) => updateCycle(current.id, fn)} />

      <section>
        <h2 className="text-base font-bold">Next three cycles</h2>
        <ol className="mt-2 space-y-2">
          {upcoming.map((c) => <CycleCard key={c.id} club={club} cycle={c} highlight={c.id === current.id} />)}
        </ol>
      </section>

      {!current.closedAt && (
        <section className="rounded-3xl border border-[#E8A33D] bg-[#FFF9EE] p-4">
          <p className="text-xs font-bold uppercase tracking-wider text-[#B8741A]">Closing block</p>
          <h2 className="mt-1 text-lg font-bold">Settle the next meeting before everyone leaves</h2>
          <p className="mt-1 text-sm leading-relaxed text-[#5B4E6B]">
            Clubs that skip the closing block end up arranging the next meeting by message thread. Close this cycle in one step: confirm the next date, rotate the roles, and carry over the ballot winner.
          </p>
          {!closing ? (
            <button type="button" onClick={() => setClosing(true)} className={`${btnPrimary} mt-3 w-full`}>Start the closing block</button>
          ) : (
            <ClosingBlock
              club={club}
              cycle={current}
              onCancel={() => setClosing(false)}
              onDone={(next, message) => {
                if (!onSave(next)) {
                  setSuccess(null);
                  setError('This device could not save the closing block. Nothing was changed.');
                  return;
                }
                setClosing(false);
                setSuccess(message);
              }}
            />
          )}
        </section>
      )}

      {sortedCycles(club).some((c) => c.closedAt) && (
        <section>
          <h2 className="text-base font-bold">Past cycles</h2>
          <ol className="mt-2 space-y-2">
            {sortedCycles(club).filter((c) => c.closedAt).map((c) => <CycleCard key={c.id} club={club} cycle={c} />)}
          </ol>
        </section>
      )}
    </div>
  );
}

function BookPicker({ club, cycle, onUpdate, onMessage, onError }: {
  club: Club;
  cycle: Cycle;
  onUpdate: (fn: (c: Cycle) => Cycle) => boolean;
  onMessage: (m: string | null) => void;
  onError: (m: string | null) => void;
}) {
  const [title, setTitle] = useState(cycle.title);
  const [author, setAuthor] = useState(cycle.author);
  const [pages, setPages] = useState(cycle.pages ? String(cycle.pages) : '');
  const [chapters, setChapters] = useState(cycle.chapters ? String(cycle.chapters) : '');
  useEffect(() => {
    setTitle(cycle.title);
    setAuthor(cycle.author);
  }, [cycle.id, cycle.title, cycle.author]);
  const [ballotTitles, setBallotTitles] = useState(['', '', '']);
  const [swapTo, setSwapTo] = useState('');
  const ballot = cycle.ballot;
  const result = ballot ? tallyBallot(ballot) : null;

  function saveBook() {
    onError(null);
    const t = cleanText(title, LIMITS.title);
    const a = author.trim() ? cleanText(author, LIMITS.author) : '';
    const p = parseCount(pages, LIMITS.pages);
    const c = parseCount(chapters, LIMITS.chapters);
    if (!t) return onError('Add the title the chooser picked.');
    if (a === null) return onError('Author is too long.');
    if (p === null || c === null) return onError('Pages and chapters must be whole numbers.');
    const highest = highestNoteChapter(cycle);
    if (c > 0 && highest > c) {
      return onError(
        `This cycle has notes tied to chapter ${highest}. Keep at least ${highest} chapters, or move those notes to an earlier chapter first. Nothing was changed.`
      );
    }
    if (!onUpdate((cy) => ({ ...cy, title: t, author: a, pages: p, chapters: c }))) {
      onMessage(null);
      return onError('This device could not save the book. Nothing was changed.');
    }
    onMessage(`Cycle ${cycle.number} book set to “${t}”.`);
  }

  function startBallot() {
    onError(null);
    const titles = ballotTitles.map((t) => cleanText(t, LIMITS.title)).filter((t): t is string => Boolean(t));
    if (titles.length < 2) return onError('Add two or three titles the chooser can defend.');
    if (new Set(titles.map((t) => t.toLowerCase())).size !== titles.length) return onError('Ballot titles must be different.');
    if (!onUpdate((cy) => ({ ...cy, ballot: { titles, votes: {}, closed: false, winner: null, tieBrokenByChooser: false } }))) {
      onMessage(null);
      return onError('This device could not save the ballot. Nothing was changed.');
    }
    onMessage('Ballot opened. Record each member’s ranked picks.');
  }

  function vote(memberId: string, rank: number, value: string) {
    if (!ballot) return;
    const idx = value === '' ? null : Number(value);
    const ranks = [...(ballot.votes[memberId] ?? [])];
    if (idx === null) ranks.splice(rank);
    else ranks[rank] = idx;
    const cleaned = ranks.filter((r, i) => Number.isInteger(r) && ranks.indexOf(r) === i);
    const votes = { ...ballot.votes };
    if (cleaned.length) votes[memberId] = cleaned;
    else delete votes[memberId];
    onUpdate((cy) => ({ ...cy, ballot: cy.ballot ? { ...cy.ballot, votes, winner: null, closed: false } : null }));
  }

  function chooseWinner(idx: number, byChooser: boolean) {
    if (!ballot) return;
    if (!onUpdate((cy) => ({
      ...cy,
      title: ballot.titles[idx],
      ballot: { ...ballot, closed: true, winner: idx, tieBrokenByChooser: byChooser },
    }))) {
      onMessage(null);
      return onError('This device could not save the ballot result. Nothing was changed.');
    }
    onMessage(`“${ballot.titles[idx]}” is the pick for cycle ${cycle.number}.`);
  }

  return (
    <section className="space-y-3 rounded-3xl border border-[#E1D7EA] bg-white p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-wider text-[#5B4E6B]">This cycle’s chooser</p>
          <h2 className="truncate text-lg font-bold">{memberName(club, cycle.chooserId)} picks</h2>
        </div>
      </div>
      <div className="flex gap-2">
        <label className={`${labelCls} min-w-0 flex-1`}>Swap turns with
          <select className={inputCls} value={swapTo} onChange={(e) => setSwapTo(e.target.value)}>
            <option value="">Choose a member</option>
            {club.members.filter((m) => m.id !== cycle.chooserId).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </label>
        <button
          type="button"
          className={`${btnSecondary} mt-5 shrink-0`}
          disabled={!swapTo}
          onClick={() => {
            if (!onUpdate((cy) => swapChooser(cy, swapTo, club))) {
              onMessage(null);
              onError('This device could not save the turn swap. Nothing was changed.');
              return;
            }
            onMessage(`${memberName(club, swapTo)} now picks for cycle ${cycle.number}.`);
            setSwapTo('');
          }}
        >
          Swap
        </button>
      </div>

      <div className="space-y-2 border-t border-[#EDE6F3] pt-3">
        <label className={labelCls}>Title
          <input className={inputCls} value={title} maxLength={LIMITS.title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className={labelCls}>Author
          <input className={inputCls} value={author} maxLength={LIMITS.author} onChange={(e) => setAuthor(e.target.value)} />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className={labelCls}>Pages
            <input className={inputCls} inputMode="numeric" value={pages} onChange={(e) => setPages(e.target.value)} />
          </label>
          <label className={labelCls}>Chapters
            <input className={inputCls} inputMode="numeric" value={chapters} onChange={(e) => setChapters(e.target.value)} />
          </label>
        </div>
        <button type="button" onClick={saveBook} className={`${btnPrimary} w-full`}>Save this cycle’s book</button>
      </div>

      <div className="space-y-2 border-t border-[#EDE6F3] pt-3">
        <h3 className="text-sm font-extrabold">Ranked-choice ballot (optional)</h3>
        <p className="text-xs leading-relaxed text-[#5B4E6B]">The chooser offers up to three titles they can defend. Members rank them, and the chooser breaks any tie.</p>
        {!ballot ? (
          <>
            {[0, 1, 2].map((i) => (
              <label key={i} className={labelCls}>Title {i + 1}{i === 2 ? ' (optional)' : ''}
                <input
                  className={inputCls}
                  maxLength={LIMITS.title}
                  value={ballotTitles[i]}
                  onChange={(e) => setBallotTitles((prev) => prev.map((t, j) => (j === i ? e.target.value : t)))}
                />
              </label>
            ))}
            <button type="button" onClick={startBallot} className={`${btnSecondary} w-full`}>Open ballot</button>
          </>
        ) : (
          <>
            <ol className="space-y-1">
              {ballot.titles.map((t, i) => (
                <li key={i} className="flex items-center justify-between gap-2 rounded-xl bg-[#F6F1FA] px-3 py-2 text-sm">
                  <span className="min-w-0 break-words font-semibold">{t}</span>
                  {result && <span className="shrink-0 text-xs font-bold text-[#3B2A5C]">{result.rounds[0]?.counts[i] ?? 0} first picks</span>}
                </li>
              ))}
            </ol>
            {!ballot.closed && (
              <div className="space-y-2">
                {club.members.map((m) => (
                  <div key={m.id} className="rounded-2xl border border-[#EDE6F3] p-2">
                    <p className="truncate text-xs font-bold">{m.name}</p>
                    <div className={`mt-1 grid gap-2 ${ballot.titles.length >= 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
                      {(ballot.titles.length >= 3 ? [0, 1, 2] : [0, 1]).map((rank) => (
                        <label key={rank} className={labelCls}>{rank === 0 ? '1st' : rank === 1 ? '2nd' : '3rd'}
                          <select
                            className={inputCls}
                            value={ballot.votes[m.id]?.[rank] ?? ''}
                            onChange={(e) => vote(m.id, rank, e.target.value)}
                          >
                            <option value="">—</option>
                            {ballot.titles.map((t, i) => <option key={i} value={i}>{t}</option>)}
                          </select>
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
                <p className="text-xs font-semibold text-[#3B2A5C]">{result?.votesCast ?? 0} ranked vote{result?.votesCast === 1 ? '' : 's'} recorded</p>
                {result && result.winner !== null && (
                  <button type="button" onClick={() => chooseWinner(result.winner!, false)} className={`${btnPrimary} w-full`}>
                    Confirm winner: {ballot.titles[result.winner]}
                  </button>
                )}
                {result && result.winner === null && result.tie.length > 0 && (
                  <div className="space-y-2 rounded-2xl border border-[#E8A33D] bg-[#FFF9EE] p-3">
                    <p className="text-sm font-bold">Tie. {memberName(club, cycle.chooserId)} breaks it.</p>
                    {result.tie.map((i) => (
                      <button key={i} type="button" onClick={() => chooseWinner(i, true)} className={`${btnSecondary} w-full`}>
                        Chooser picks {ballot.titles[i]}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {ballot.closed && ballot.winner !== null && (
              <p className="rounded-2xl border border-[#C9DDCB] bg-[#E7F3E9] px-3 py-3 text-sm font-semibold text-[#1F4D3A]" role="status">
                Ballot closed: {ballot.titles[ballot.winner]}{ballot.tieBrokenByChooser ? ' (tie broken by the chooser)' : ''}.
              </p>
            )}
          </>
        )}
      </div>
    </section>
  );
}

const PROGRESS_LABEL: Record<Progress, string> = { finished: 'Finished', halfway: 'Halfway', starting: 'Starting' };

function ProgressPulse({ club, cycle, pulse, onUpdate }: {
  club: Club;
  cycle: Cycle;
  pulse: ReturnType<typeof progressPulse>;
  onUpdate: (fn: (c: Cycle) => Cycle) => boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <section className="rounded-3xl border border-[#E1D7EA] bg-white p-4">
      <p className="text-xs font-bold uppercase tracking-wider text-[#5B4E6B]">Progress pulse · totals only</p>
      <p className="mt-1 text-base font-bold">{pulse.finished} finished · {pulse.halfway} halfway · {pulse.starting} starting</p>
      <p className="mt-1 text-xs text-[#5B4E6B]">{pulse.unmarked} not marked yet. Nobody’s individual progress is shown on the shared schedule.</p>
      {!cycle.closedAt && (
        <button type="button" onClick={() => setOpen(!open)} className={`${btnSecondary} mt-2 w-full`} aria-expanded={open}>
          {open ? 'Hide my check-in list' : 'Update check-ins'}
        </button>
      )}
      {open && !cycle.closedAt && (
        <ul className="mt-2 space-y-2">
          {club.members.map((m) => (
            <li key={m.id} className="rounded-2xl border border-[#EDE6F3] p-2">
              <p className="truncate text-xs font-bold">{m.name}</p>
              <div className="mt-1 grid grid-cols-3 gap-1">
                {(['finished', 'halfway', 'starting'] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    aria-pressed={cycle.progress[m.id] === p}
                    onClick={() => onUpdate((cy) => ({ ...cy, progress: { ...cy.progress, [m.id]: p } }))}
                    className={`min-h-[44px] rounded-xl px-1 text-xs font-bold ${cycle.progress[m.id] === p ? 'bg-[#3B2A5C] text-white' : 'border border-[#D9CCE6] bg-white text-[#3B2A5C]'}`}
                  >
                    {PROGRESS_LABEL[p]}
                  </button>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ClosingBlock({ club, cycle, onCancel, onDone }: {
  club: Club;
  cycle: Cycle;
  onCancel: () => void;
  onDone: (club: Club, message: string) => void;
}) {
  const sorted = sortedCycles(club);
  const next = sorted.find((c) => c.number === cycle.number + 1) ?? null;
  const [meeting, setMeeting] = useState(next?.meetingAt ?? '');
  const [error, setError] = useState<string | null>(null);

  function close() {
    setError(null);
    if (!isLocalDateTime(meeting)) return setError('Set the next meeting’s date and time before closing.');
    if (meeting <= cycle.meetingAt) return setError('The next meeting must be after this cycle’s meeting.');
    let cycles = club.cycles.map((c) => (c.id === cycle.id ? { ...c, closedAt: new Date().toISOString() } : c));
    if (next) {
      cycles = cycles.map((c) => (c.id === next.id ? { ...c, meetingAt: meeting } : c));
    } else {
      const fresh: Cycle = {
        id: newId('cy'),
        number: cycle.number + 1,
        title: '',
        author: '',
        pages: 0,
        chapters: 0,
        meetingAt: meeting,
        chooserId: club.members[cycle.number % club.members.length].id,
        hostId: club.members[(cycle.number + 1) % club.members.length].id,
        leadId: club.members[(cycle.number + 2) % club.members.length].id,
        notes: [],
        progress: {},
        ballot: null,
        closedAt: null,
      };
      cycles = [...cycles, fresh];
    }
    const updated = ensureUpcoming({ ...club, cycles });
    const nextCycle = updated.cycles.find((c) => c.number === cycle.number + 1)!;
    onDone(updated, `Cycle ${cycle.number} closed. Next meeting ${formatMeeting(nextCycle.meetingAt)}, and ${memberName(updated, nextCycle.chooserId)} picks.`);
  }

  return (
    <div className="mt-3 space-y-2">
      <label className={labelCls}>Next meeting
        <input className={inputCls} type="datetime-local" value={meeting} onChange={(e) => setMeeting(e.target.value)} />
      </label>
      {next && (
        <p className="text-xs text-[#5B4E6B]">
          Cycle {next.number}: {memberName(club, next.chooserId)} picks · {memberName(club, next.hostId)} hosts · {memberName(club, next.leadId)} leads
          {next.ballot?.winner !== null && next.ballot?.winner !== undefined ? ` · ballot pick: ${next.ballot.titles[next.ballot.winner]}` : ''}
        </p>
      )}
      {error && <p className="rounded-2xl border border-[#E7C7B4] bg-[#FFF8F4] px-3 py-3 text-sm text-[#8A3E22]" role="alert">{error}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={close} className={`${btnPrimary} flex-1`}>Close cycle and lock next meeting</button>
        <button type="button" onClick={onCancel} className={`${btnSecondary} flex-1`}>Not yet</button>
      </div>
    </div>
  );
}
