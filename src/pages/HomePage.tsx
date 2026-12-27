import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, Lock, Repeat, Users } from 'lucide-react';
import { SAMPLE_CLUB } from '../data/sampleClub';
import { btnPrimary, btnSecondary } from '../components/StateViews';
import { currentCycle, formatMeeting, memberName, progressPulse, upcomingCycles, type AppData } from '../utils/model';
import { signInWithPi, type PiUser } from '../utils/piSdk';

export function HomePage({ user, data, onSignedIn }: { user: PiUser | null; data: AppData; onSignedIn: (u: PiUser) => void }) {
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const club = SAMPLE_CLUB;
  const current = currentCycle(club)!;
  const pulse = progressPulse(current, club);

  async function handleSignIn() {
    setSigningIn(true);
    setAuthError(null);
    try {
      const res = await signInWithPi();
      onSignedIn(res.user);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Pi sign-in did not finish.');
    } finally {
      setSigningIn(false);
    }
  }

  return (
    <div className="space-y-4">
      <section>
        <p className="text-xs font-bold uppercase tracking-wider text-[#3B2A5C]">For book clubs</p>
        <h1 className="mt-1 text-2xl font-bold leading-tight">Book clubs stall when nobody settles who picks the next book.</h1>
        <p className="mt-2 text-sm leading-relaxed text-[#5B4E6B]">
          NextChapter keeps the rotating chooser, the next meeting, the host, and the discussion lead on one schedule, so the next meeting never gets lost in a message thread.
        </p>
      </section>

      <section className="rounded-3xl border border-[#E1D7EA] bg-white p-4">
        {user ? (
          <>
            <Link to="/club" className={`${btnPrimary} w-full`}>
              Open your club (@{user.username})
            </Link>
            <p className="mt-2 text-center text-xs text-[#5B4E6B]">
              {data.clubs.length ? `${data.clubs.length} club${data.clubs.length === 1 ? '' : 's'} saved on this device.` : 'No club yet. Create one from the Club tab.'}
            </p>
          </>
        ) : (
          <button type="button" onClick={handleSignIn} disabled={signingIn} className={`${btnPrimary} w-full`}>
            {signingIn ? 'Connecting Pi Browser…' : 'Sign in with Pi'}
          </button>
        )}
        <p className="mt-2 text-center text-xs text-[#5B4E6B]">Pi sign-in only. No email or password. Free.</p>
        {authError && (
          <p className="mt-3 rounded-2xl border border-[#E7C7B4] bg-[#FFF8F4] px-3 py-3 text-sm text-[#8A3E22]" role="alert">
            {authError} You can still look through the sample club below.
          </p>
        )}
      </section>

      <section className="rounded-3xl border border-[#E1D7EA] bg-white p-4" aria-label="Value-first preview">
        <p className="text-xs font-bold uppercase tracking-wider text-[#B8741A]">Preview before sign-in</p>
        <h2 className="mt-1 text-lg font-bold">{club.name}</h2>
        <div className="mt-3 rounded-2xl border border-[#EDE6F3] bg-[#FBF8FD] p-3">
          <p className="text-xs font-bold uppercase tracking-wider text-[#5B4E6B]">Current book</p>
          <p className="text-base font-bold">{current.title}</p>
          <p className="text-xs text-[#5B4E6B]">{current.author} · {current.pages} pages</p>
          <p className="mt-2 flex items-center gap-1.5 text-sm font-semibold text-[#3B2A5C]">
            <CalendarDays className="h-4 w-4 shrink-0" aria-hidden="true" />
            Next meeting · {formatMeeting(current.meetingAt)}
          </p>
          <p className="mt-1 text-xs text-[#5B4E6B]">
            Host {memberName(club, current.hostId)} · Discussion lead {memberName(club, current.leadId)}
          </p>
          <p className="mt-2 text-xs font-semibold text-[#3B2A5C]">
            Progress pulse: {pulse.finished} finished · {pulse.halfway} halfway · {pulse.starting} starting
          </p>
        </div>
        <ol className="mt-3 space-y-2">
          {upcomingCycles(club, 3).map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-2 rounded-2xl border border-[#EDE6F3] bg-white p-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-bold">Cycle {c.number}: {c.title || 'Book to be chosen'}</p>
                <p className="text-xs text-[#5B4E6B]">{formatMeeting(c.meetingAt)}</p>
              </div>
              <span className="shrink-0 rounded-full bg-[#F3E8D2] px-2 py-1 text-xs font-bold text-[#7A4E0E]">
                Picks: {memberName(club, c.chooserId)}
              </span>
            </li>
          ))}
        </ol>
        <p className="mt-3 text-xs leading-relaxed text-[#5B4E6B]">This sample is read-only. Sign in with Pi to start your own club on this device.</p>
      </section>

      <section className="grid gap-2">
        {[
          { icon: Repeat, title: 'Rotating chooser, settled up front', body: 'Each cycle names who picks, who hosts, and who leads the discussion, three cycles ahead.' },
          { icon: Lock, title: 'Spoiler curtains tied to chapters', body: 'Notes stay hidden until your bookmark reaches their chapter. Reveal one only when you choose.' },
          { icon: Users, title: 'Share a club link, no account needed', body: 'Members open a read-only schedule and add meetings to their calendar, even outside Pi Browser.' },
        ].map((item) => (
          <article key={item.title} className="flex gap-3 rounded-2xl border border-[#E1D7EA] bg-white p-3">
            <item.icon className="mt-0.5 h-5 w-5 shrink-0 text-[#3B2A5C]" aria-hidden="true" />
            <div className="min-w-0">
              <h3 className="text-sm font-extrabold">{item.title}</h3>
              <p className="mt-1 text-xs leading-relaxed text-[#5B4E6B]">{item.body}</p>
            </div>
          </article>
        ))}
      </section>

      <div className="flex gap-2">
        <Link to="/support" className={`${btnSecondary} flex-1`}>Support</Link>
      </div>

      <footer className="pb-2 text-center text-xs leading-relaxed text-[#5B4E6B]">
        Independent app by DevWright Labs · Free · Data stays on your device
      </footer>
    </div>
  );
}
