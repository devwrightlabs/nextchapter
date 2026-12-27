import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Lock, Unlock } from 'lucide-react';
import { EmptyState, SignInGate, SuccessBanner, btnPrimary, btnSecondary, inputCls, labelCls } from '../components/StateViews';
import {
  LIMITS,
  cleanText,
  currentCycle,
  intIn,
  isNoteLocked,
  memberName,
  newId,
  type AppData,
  type Club,
  type Cycle,
  type Note,
} from '../utils/model';
import type { PiUser } from '../utils/piSdk';

interface Props {
  user: PiUser | null;
  data: AppData;
  onChange: (d: AppData) => boolean;
}

function chapterLabel(ch: number): string {
  return ch === 0 ? 'Before chapter 1' : `Chapter ${ch}`;
}

export function NotesPage({ user, data, onChange }: Props) {
  const [clubId, setClubId] = useState<string | null>(data.clubs[0]?.id ?? null);
  if (!user) return <SignInGate what="discussion notes" />;
  const club = data.clubs.find((c) => c.id === clubId) ?? data.clubs[0] ?? null;
  if (!club) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold">Discussion notes</h1>
        <EmptyState
          title="No club yet"
          body="Create a club first. Its discussion lead can then add questions tied to chapters, and each note stays behind a spoiler curtain."
          action={<Link to="/club" className={`${btnPrimary} w-full`}>Go to Club</Link>}
        />
      </div>
    );
  }
  const cycle = currentCycle(club);
  if (!cycle) return <EmptyState title="No cycle yet" body="This club has no planned cycle." />;
  return (
    <NotesForCycle
      club={club}
      cycle={cycle}
      clubs={data.clubs}
      onSelectClub={setClubId}
      bookmark={data.bookmarks[cycle.id] ?? 0}
      onBookmark={(n) => onChange({ ...data, bookmarks: { ...data.bookmarks, [cycle.id]: n } })}
      onNotes={(notes) =>
        onChange({
          ...data,
          clubs: data.clubs.map((c) =>
            c.id === club.id ? { ...c, cycles: c.cycles.map((cy) => (cy.id === cycle.id ? { ...cy, notes } : cy)) } : c
          ),
        })
      }
    />
  );
}

function NotesForCycle({ club, cycle, clubs, onSelectClub, bookmark, onBookmark, onNotes }: {
  club: Club;
  cycle: Cycle;
  clubs: Club[];
  onSelectClub: (id: string) => void;
  bookmark: number;
  onBookmark: (n: number) => boolean;
  onNotes: (notes: Note[]) => boolean;
}) {
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [text, setText] = useState('');
  const [chapter, setChapter] = useState('0');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const maxChapter = cycle.chapters || LIMITS.chapters;
  const safeBookmark = Math.max(0, Math.min(bookmark, maxChapter));

  const sorted = [...cycle.notes].sort((a, b) => a.chapter - b.chapter || a.createdAt.localeCompare(b.createdAt));
  const lockedCount = sorted.filter((n) => isNoteLocked(n, safeBookmark) && !revealed[n.id]).length;

  function addNote() {
    setError(null);
    setSuccess(null);
    const t = cleanText(text, LIMITS.note);
    const ch = /^\d{1,3}$/.test(chapter.trim()) ? intIn(Number(chapter.trim()), 0, maxChapter) : null;
    if (!t) return setError('Write a note or question (up to 600 characters).');
    if (ch === null) return setError(`Chapter must be a whole number from 0 to ${maxChapter}.`);
    if (cycle.notes.length >= LIMITS.notes) return setError('This cycle already has the maximum number of notes.');
    if (!onNotes([...cycle.notes, { id: newId('nt'), chapter: ch, text: t, author: memberName(club, cycle.leadId), createdAt: new Date().toISOString() }])) {
      return setError('This device could not save the note. Nothing was changed.');
    }
    setText('');
    setSuccess(`Note saved under ${chapterLabel(ch).toLowerCase()}.`);
  }

  return (
    <div className="space-y-4">
      <section>
        <h1 className="text-2xl font-bold">Discussion notes</h1>
        <p className="mt-1 text-sm leading-relaxed text-[#5B4E6B]">
          Spoilers ruin the meeting for whoever is behind. Every note is tied to a chapter and stays behind a curtain until your bookmark reaches it.
        </p>
      </section>

      {clubs.length > 1 && (
        <label className={labelCls}>Club
          <select className={inputCls} value={club.id} onChange={(e) => onSelectClub(e.target.value)}>
            {clubs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
      )}

      <section className="rounded-3xl border border-[#E1D7EA] bg-white p-4">
        <p className="break-words text-xs font-bold uppercase tracking-wider text-[#B8741A]">{club.name} · cycle {cycle.number}</p>
        <h2 className="break-words text-lg font-bold">{cycle.title || 'Book to be chosen'}</h2>
        <p className="text-xs text-[#5B4E6B]">Discussion lead: {memberName(club, cycle.leadId)}</p>
        <div className="mt-3">
          <label className={labelCls} htmlFor="bookmark">My bookmark: read through chapter</label>
          <div className="mt-1 flex items-center gap-2">
            <button
              type="button"
              aria-label="Move bookmark back one chapter"
              className={`${btnSecondary} w-[52px] shrink-0 text-lg`}
              onClick={() => onBookmark(Math.max(0, safeBookmark - 1))}
            >−</button>
            <input
              id="bookmark"
              className={`${inputCls} mt-0 text-center`}
              inputMode="numeric"
              value={String(safeBookmark)}
              onChange={(e) => {
                const v = e.target.value.trim();
                if (v === '') return onBookmark(0);
                if (!/^\d{1,3}$/.test(v)) return;
                onBookmark(Math.min(Number(v), maxChapter));
              }}
            />
            <button
              type="button"
              aria-label="Move bookmark forward one chapter"
              className={`${btnSecondary} w-[52px] shrink-0 text-lg`}
              onClick={() => onBookmark(Math.min(maxChapter, safeBookmark + 1))}
            >+</button>
          </div>
          <p className="mt-2 text-xs text-[#5B4E6B]">
            {cycle.chapters ? `of ${cycle.chapters} chapters · ` : ''}{lockedCount} note{lockedCount === 1 ? '' : 's'} still behind the curtain
          </p>
        </div>
      </section>

      {success && <SuccessBanner message={success} />}

      {sorted.length === 0 ? (
        <EmptyState title="No notes yet" body="Add 6 to 8 questions for the meeting, each tied to the chapter it belongs to." />
      ) : (
        <ul className="space-y-2">
          {sorted.map((n) => {
            const locked = isNoteLocked(n, safeBookmark) && !revealed[n.id];
            return (
              <li key={n.id} className={`rounded-2xl border p-3 ${locked ? 'border-[#E8A33D] bg-[#FFF9EE]' : 'border-[#E1D7EA] bg-white'}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#5B4E6B]">{chapterLabel(n.chapter)}</span>
                  {locked ? <Lock className="h-4 w-4 text-[#B8741A]" aria-hidden="true" /> : <Unlock className="h-4 w-4 text-[#3B2A5C]" aria-hidden="true" />}
                </div>
                {locked ? (
                  <>
                    <p className="mt-2 text-sm font-semibold text-[#7A4E0E]">Spoiler curtain · opens when your bookmark reaches chapter {n.chapter}</p>
                    <button type="button" onClick={() => setRevealed((r) => ({ ...r, [n.id]: true }))} className={`${btnSecondary} mt-2 w-full`}>
                      Reveal this note anyway
                    </button>
                  </>
                ) : (
                  <>
                    <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed">{n.text}</p>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <span className="truncate text-xs text-[#5B4E6B]">{n.author ? `From ${n.author}` : ''}</span>
                      <div className="flex shrink-0 gap-1">
                        {isNoteLocked(n, safeBookmark) && (
                          <button type="button" onClick={() => setRevealed((r) => ({ ...r, [n.id]: false }))} className={`${btnSecondary} px-3 text-xs`}>Hide again</button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            if (!onNotes(cycle.notes.filter((x) => x.id !== n.id))) {
                              setSuccess(null);
                              setError('This device could not remove the note. Nothing was changed.');
                              return;
                            }
                            setSuccess('Note removed.');
                          }}
                          className={`${btnSecondary} px-3 text-xs`}
                          aria-label={`Delete note from ${chapterLabel(n.chapter).toLowerCase()}`}
                        >Delete</button>
                      </div>
                    </div>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <form className="space-y-3 rounded-3xl border border-[#E1D7EA] bg-white p-4" onSubmit={(e) => { e.preventDefault(); addNote(); }}>
        <h2 className="text-base font-bold">Add a note or question</h2>
        <label className={labelCls}>Tied to chapter (0 = before chapter 1)
          <input className={inputCls} inputMode="numeric" value={chapter} onChange={(e) => setChapter(e.target.value)} />
        </label>
        <label className={labelCls}>Note
          <textarea className={`${inputCls} min-h-[96px] py-2`} maxLength={LIMITS.note} value={text} onChange={(e) => setText(e.target.value)} />
        </label>
        {error && <p className="rounded-2xl border border-[#E7C7B4] bg-[#FFF8F4] px-3 py-3 text-sm text-[#8A3E22]" role="alert">{error}</p>}
        <button type="submit" className={`${btnPrimary} w-full`}>Save note</button>
      </form>
    </div>
  );
}
