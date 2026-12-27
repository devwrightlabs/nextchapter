import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import QRCode from 'qrcode';
import { EmptyState, SignInGate, SuccessBanner, btnPrimary, btnSecondary, inputCls, labelCls } from '../components/StateViews';
import { buildIcs, sortedCycles, type AppData } from '../utils/model';
import { createClubLink, exportBackup, parseImport } from '../utils/shareLinks';
import { downloadText } from './ClubPage';
import type { PiUser } from '../utils/piSdk';

interface Props {
  user: PiUser | null;
  data: AppData;
  onChange: (d: AppData) => boolean;
}

export function SharePage({ user, data, onChange }: Props) {
  const [clubId, setClubId] = useState<string | null>(data.clubs[0]?.id ?? null);
  const [qr, setQr] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<AppData | null>(null);
  const [tooLarge, setTooLarge] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  if (!user) return <SignInGate what="sharing and backups" />;
  const club = data.clubs.find((c) => c.id === clubId) ?? data.clubs[0] ?? null;

  async function makeLink() {
    if (!club) return;
    setError(null);
    const built = createClubLink(window.location.origin, club);
    if (!built.ok) {
      setLink(null);
      setQr(null);
      setTooLarge(true);
      setError(built.error);
      return;
    }
    setTooLarge(false);
    const url = built.url;
    setLink(url);
    try {
      const img = await QRCode.toDataURL(url, { margin: 1, width: 240, errorCorrectionLevel: 'L' });
      setQr(img);
    } catch {
      setQr(null);
      setError('The club is too large for a QR card. Copy the link instead.');
    }
  }

  async function onFile(file: File | undefined) {
    setError(null);
    setSuccess(null);
    setPending(null);
    if (!file) return;
    if (file.size > 400000) return setError('That backup is too large to import.');
    const text = await file.text();
    const result = parseImport(text);
    if (!result.ok) return setError(result.error);
    setPending(result.data);
  }

  return (
    <div className="space-y-4">
      <section>
        <h1 className="text-2xl font-bold">Share and backups</h1>
        <p className="mt-1 text-sm leading-relaxed text-[#5B4E6B]">
          Send the club schedule to members who are not in Pi Browser, put meetings on their calendars, and keep a backup of everything on this device.
        </p>
      </section>

      {success && <SuccessBanner message={success} />}
      {error && <p className="rounded-2xl border border-[#E7C7B4] bg-[#FFF8F4] px-3 py-3 text-sm text-[#8A3E22]" role="alert">{error}</p>}

      {!club ? (
        <EmptyState
          title="No club to share yet"
          body="Create a club to get a shareable link, a QR card, and a calendar file."
          action={<Link to="/club" className={`${btnPrimary} w-full`}>Go to Club</Link>}
        />
      ) : (
        <section className="space-y-3 rounded-3xl border border-[#E1D7EA] bg-white p-4">
          {data.clubs.length > 1 && (
            <label className={labelCls}>Club
              <select className={inputCls} value={club.id} onChange={(e) => { setClubId(e.target.value); setQr(null); setLink(null); }}>
                {data.clubs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
          )}
          <h2 className="break-words text-base font-bold">{club.name} link</h2>
          <p className="text-xs leading-relaxed text-[#5B4E6B]">
            Before you share: the link includes the schedule and discussion notes. Anyone who opens or decodes the link can read those notes. Individual progress and ballot votes are not included.
          </p>
          <button type="button" onClick={makeLink} className={`${btnPrimary} w-full`}>Create share link and QR card</button>
          {tooLarge && (
            <button
              type="button"
              className={`${btnSecondary} w-full`}
              onClick={() => {
                downloadText(`${club.name.replace(/[^A-Za-z0-9]+/g, '-') || 'club'}-backup.json`, exportBackup({ v: 1, shelf: [], clubs: [club], bookmarks: {} }), 'application/json');
                setSuccess('Backup file downloaded. Send the file instead of a link.');
              }}
            >Download backup file instead</button>
          )}
          {link && (
            <>
              <label className={labelCls}>Share link
                <input className={inputCls} readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label="Share link" />
              </label>
              <button
                type="button"
                className={`${btnSecondary} w-full`}
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(link);
                    setSuccess('Share link copied.');
                  } catch {
                    setSuccess('Press and hold the link to copy it.');
                  }
                }}
              >Copy link</button>
            </>
          )}
          {qr && (
            <div className="text-center">
              <img src={qr} alt={`QR code for the ${club.name} share link`} width={200} height={200} className="mx-auto rounded-xl border border-[#EDE6F3]" />
              <p className="mt-1 text-xs text-[#5B4E6B]">Scan to open the read-only club preview.</p>
            </div>
          )}
          <button
            type="button"
            className={`${btnSecondary} w-full`}
            onClick={() => {
              downloadText(`${club.name.replace(/[^A-Za-z0-9]+/g, '-') || 'club'}-schedule.ics`, buildIcs(club, sortedCycles(club).filter((c) => !c.closedAt)), 'text/calendar');
              setSuccess('Calendar file downloaded with the upcoming meetings.');
            }}
          >Export upcoming meetings (.ics)</button>
          <button type="button" className={`${btnSecondary} w-full`} onClick={() => window.print()}>Print schedule</button>
        </section>
      )}

      <section className="space-y-3 rounded-3xl border border-[#E1D7EA] bg-white p-4">
        <h2 className="text-base font-bold">Backup</h2>
        <p className="text-xs leading-relaxed text-[#5B4E6B]">
          {data.shelf.length} shelf book{data.shelf.length === 1 ? '' : 's'} · {data.clubs.length} club{data.clubs.length === 1 ? '' : 's'} on this device.
        </p>
        <button
          type="button"
          className={`${btnSecondary} w-full`}
          onClick={() => {
            downloadText('nextchapter-backup.json', exportBackup(data), 'application/json');
            setSuccess('Backup downloaded.');
          }}
        >Export backup</button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="sr-only"
          aria-label="Choose a backup file"
          onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ''; }}
        />
        <button type="button" className={`${btnSecondary} w-full`} onClick={() => fileRef.current?.click()}>Import backup</button>
        {pending && (
          <div className="space-y-2 rounded-2xl border border-[#E8A33D] bg-[#FFF9EE] p-3">
            <p className="text-sm font-semibold">
              This backup passed validation: {pending.shelf.length} shelf book{pending.shelf.length === 1 ? '' : 's'} and {pending.clubs.length} club{pending.clubs.length === 1 ? '' : 's'}. Replace what is on this device?
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                className={`${btnPrimary} flex-1`}
                onClick={() => {
                  if (!onChange(pending)) {
                    setSuccess(null);
                    setError('This device could not save the imported backup. Nothing was changed.');
                    return;
                  }
                  setPending(null);
                  setSuccess('Backup imported.');
                }}
              >Replace with backup</button>
              <button type="button" className={`${btnSecondary} flex-1`} onClick={() => setPending(null)}>Cancel</button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
