import { useState } from 'react';
import { Link } from 'react-router-dom';
import { EmptyState, SignInGate, SuccessBanner, btnPrimary, btnSecondary, inputCls, labelCls } from '../components/StateViews';
import {
  LIMITS,

  cleanText,
  daysBetween,
  formatDay,
  intIn,
  newId,
  planPace,
  todayIso,
  type AppData,
  type ShelfBook,
  type ShelfStatus,
} from '../utils/model';
import type { PiUser } from '../utils/piSdk';

interface Props {
  user: PiUser | null;
  data: AppData;
  onChange: (d: AppData) => boolean;
}

const STATUS_LABEL: Record<ShelfStatus, string> = { reading: 'Reading', want: 'Want to read', finished: 'Finished' };

function num(v: string, max: number): number | null {
  if (!v.trim()) return 0;
  if (!/^\d{1,6}$/.test(v.trim())) return null;
  return intIn(Number(v.trim()), 0, max);
}

export function ShelfPage({ user, data, onChange }: Props) {
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [pages, setPages] = useState('');
  const [chapters, setChapters] = useState('');
  const [finishBy, setFinishBy] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [paceFor, setPaceFor] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | ShelfStatus>('all');

  if (!user) return <SignInGate what="your reading shelf" />;

  function addBook() {
    setError(null);
    const t = cleanText(title, LIMITS.title);
    const a = author.trim() ? cleanText(author, LIMITS.author) : '';
    const p = num(pages, LIMITS.pages);
    const c = num(chapters, LIMITS.chapters);
    if (!t) return setError('Add a book title (up to 120 characters).');
    if (a === null) return setError('Author is too long (up to 80 characters).');
    if (p === null || c === null) return setError('Pages and chapters must be whole numbers.');
    if (data.shelf.length >= LIMITS.shelf) return setError('Your shelf is full.');
    const book: ShelfBook = {
      id: newId('bk'),
      title: t,
      author: a,
      pages: p,
      chapters: c,
      currentPage: 0,
      currentChapter: 0,
      status: 'reading',
      addedAt: new Date().toISOString(),
      ...(finishBy ? { finishBy } : {}),
    };
    if (!onChange({ ...data, shelf: [book, ...data.shelf] })) {
      setSuccess(null);
      return setError('This device could not save the book. Nothing was changed.');
    }
    setTitle('');
    setAuthor('');
    setPages('');
    setChapters('');
    setFinishBy('');
    setShowForm(false);
    setSuccess(`Added “${t}” to your shelf.`);
  }

  function updateBook(id: string, patch: Partial<ShelfBook>): boolean {
    return onChange({ ...data, shelf: data.shelf.map((b) => (b.id === id ? { ...b, ...patch } : b)) });
  }

  function removeBook(id: string) {
    if (!onChange({ ...data, shelf: data.shelf.filter((b) => b.id !== id) })) {
      setSuccess(null);
      return;
    }
    setSuccess('Removed from your shelf.');
  }

  const books = data.shelf.filter((b) => filter === 'all' || b.status === filter);
  const today = todayIso();

  return (
    <div className="space-y-4">
      <section>
        <h1 className="text-2xl font-bold">Your reading shelf</h1>
        <p className="mt-1 text-sm leading-relaxed text-[#5B4E6B]">
          Two people in a club arrive without having finished. Track your page and chapter, and see the daily pace that gets you to the meeting on time.
        </p>
      </section>

      {success && <SuccessBanner message={success} />}

      {!showForm ? (
        <button type="button" onClick={() => { setShowForm(true); setSuccess(null); }} className={`${btnPrimary} w-full`}>
          Add a book
        </button>
      ) : (
        <form
          className="space-y-3 rounded-3xl border border-[#E1D7EA] bg-white p-4"
          onSubmit={(e) => { e.preventDefault(); addBook(); }}
        >
          <label className={labelCls}>Title
            <input className={inputCls} value={title} maxLength={LIMITS.title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className={labelCls}>Author (optional)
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
          <label className={labelCls}>Finish by (optional, for the pace plan)
            <input className={inputCls} type="date" value={finishBy} min={today} onChange={(e) => setFinishBy(e.target.value)} />
          </label>
          {error && <p className="rounded-2xl border border-[#E7C7B4] bg-[#FFF8F4] px-3 py-3 text-sm text-[#8A3E22]" role="alert">{error}</p>}
          <div className="flex gap-2">
            <button type="submit" className={`${btnPrimary} flex-1`}>Save book</button>
            <button type="button" onClick={() => { setShowForm(false); setError(null); }} className={`${btnSecondary} flex-1`}>Cancel</button>
          </div>
        </form>
      )}

      {data.shelf.length > 0 && (
        <div className="grid grid-cols-4 gap-1" role="group" aria-label="Filter shelf">
          {(['all', 'reading', 'want', 'finished'] as const).map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
              className={`min-h-[44px] rounded-xl px-1 text-xs font-bold ${filter === f ? 'bg-[#3B2A5C] text-white' : 'border border-[#D9CCE6] bg-white text-[#3B2A5C]'}`}
            >
              {f === 'all' ? 'All' : STATUS_LABEL[f]}
            </button>
          ))}
        </div>
      )}

      {data.shelf.length === 0 ? (
        <EmptyState title="Your shelf is empty" body="Add the book your club is reading, with its page and chapter count, to get a daily pace plan." />
      ) : books.length === 0 ? (
        <EmptyState title="Nothing here yet" body="No books match this filter." />
      ) : (
        <ul className="space-y-3">
          {books.map((b) => {
            const pct = b.pages ? Math.round((b.currentPage / b.pages) * 100) : b.status === 'finished' ? 100 : 0;
            const target = b.finishBy ?? '';
            const plan = target ? planPace({ pages: b.pages, chapters: b.chapters, currentPage: b.currentPage, startDate: today, meetingDate: target }) : null;
            return (
              <li key={b.id} className="rounded-3xl border border-[#E1D7EA] bg-white p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="break-words text-base font-bold">{b.title}</h2>
                    {b.author && <p className="break-words text-xs text-[#5B4E6B]">{b.author}</p>}
                  </div>
                  <span className="shrink-0 rounded-full bg-[#F3E8D2] px-2 py-1 text-xs font-bold text-[#7A4E0E]">{STATUS_LABEL[b.status]}</span>
                </div>
                <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[#EDE6F3]" aria-hidden="true">
                  <div className="h-full rounded-full bg-[#E8A33D]" style={{ width: `${Math.min(100, pct)}%` }} />
                </div>
                <p className="mt-1 text-xs font-semibold text-[#5B4E6B]">
                  Page {b.currentPage}{b.pages ? ` of ${b.pages}` : ''} · Chapter {b.currentChapter}{b.chapters ? ` of ${b.chapters}` : ''} · {pct}%
                </p>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <label className={labelCls}>Current page
                    <input
                      className={inputCls}
                      inputMode="numeric"
                      value={String(b.currentPage)}
                      onChange={(e) => {
                        const n = num(e.target.value, LIMITS.pages);
                        if (n === null) return;
                        const page = b.pages ? Math.min(n, b.pages) : n;
                        updateBook(b.id, { currentPage: page, status: b.pages && page >= b.pages ? 'finished' : b.status === 'finished' ? 'reading' : b.status });
                      }}
                    />
                  </label>
                  <label className={labelCls}>Current chapter
                    <input
                      className={inputCls}
                      inputMode="numeric"
                      value={String(b.currentChapter)}
                      onChange={(e) => {
                        const n = num(e.target.value, LIMITS.chapters);
                        if (n === null) return;
                        updateBook(b.id, { currentChapter: b.chapters ? Math.min(n, b.chapters) : n });
                      }}
                    />
                  </label>
                </div>
                <div className="mt-2 grid grid-cols-3 gap-1" role="group" aria-label={`Status for ${b.title}`}>
                  {(['reading', 'want', 'finished'] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      aria-pressed={b.status === s}
                      onClick={() => updateBook(b.id, { status: s, ...(s === 'finished' && b.pages ? { currentPage: b.pages } : {}) })}
                      className={`min-h-[44px] rounded-xl px-1 text-xs font-bold ${b.status === s ? 'bg-[#3B2A5C] text-white' : 'border border-[#D9CCE6] bg-white text-[#3B2A5C]'}`}
                    >
                      {STATUS_LABEL[s]}
                    </button>
                  ))}
                </div>

                <div className="mt-3 rounded-2xl border border-[#EDE6F3] bg-[#FBF8FD] p-3">
                  <p className="text-xs font-bold uppercase tracking-wider text-[#B8741A]">Reading pace plan</p>
                  <label className={`${labelCls} mt-2`}>Finish by
                    <input
                      className={inputCls}
                      type="date"
                      value={target}
                      onChange={(e) => {
                        const value = e.target.value;
                        updateBook(b.id, { finishBy: value || undefined });
                      }}
                    />
                  </label>
                  {!target ? (
                    <p className="mt-2 text-xs text-[#5B4E6B]">Pick your meeting date to split the remaining pages across the days left.</p>
                  ) : !plan || plan.status === 'no_pages' ? (
                    <p className="mt-2 text-xs text-[#5B4E6B]">Add the page count to plan a daily pace.</p>
                  ) : plan.status === 'done' ? (
                    <p className="mt-2 text-sm font-semibold text-[#1F4D3A]">Finished. You are ready for the meeting.</p>
                  ) : plan.daysLeft <= 0 ? (
                    <p className="mt-2 text-sm font-semibold text-[#8A3E22]">{plan.pagesLeft} pages left and the date has arrived. Read what you can, and keep later notes behind the curtain.</p>
                  ) : (
                    <>
                      <p className="mt-2 text-sm font-semibold text-[#3B2A5C]">
                        {plan.pagesLeft} pages over {plan.daysLeft} day{plan.daysLeft === 1 ? '' : 's'} · about {plan.pagesPerDay} pages a day
                        {daysBetween(today, target) > 0 ? ` · due ${formatDay(target)}` : ''}
                      </p>
                      <button type="button" onClick={() => setPaceFor(paceFor === b.id ? null : b.id)} className={`${btnSecondary} mt-2 w-full`} aria-expanded={paceFor === b.id}>
                        {paceFor === b.id ? 'Hide daily targets' : 'Show daily targets'}
                      </button>
                      {paceFor === b.id && (
                        <ol className="mt-2 space-y-1">
                          {plan.days.slice(0, 14).map((d) => (
                            <li key={d.date} className="flex justify-between gap-2 text-xs text-[#5B4E6B]">
                              <span>{formatDay(d.date)}</span>
                              <span className="text-right font-semibold text-[#241B33]">
                                Pages {d.fromPage}–{d.toPage}{d.throughChapter ? ` · through ch. ${d.throughChapter}` : ''}
                              </span>
                            </li>
                          ))}
                          {plan.days.length > 14 && <li className="text-xs text-[#5B4E6B]">…and {plan.days.length - 14} more days</li>}
                        </ol>
                      )}
                    </>
                  )}
                </div>

                <div className="mt-3 flex gap-2">
                  <Link to="/notes" className={`${btnSecondary} flex-1`}>Discussion notes</Link>
                  <button type="button" onClick={() => removeBook(b.id)} className={`${btnSecondary} flex-1`}>Remove</button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

    </div>
  );
}
