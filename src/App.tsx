import { useEffect, useState } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { LoadingState } from './components/StateViews';
import { HomePage } from './pages/HomePage';
import { ShelfPage } from './pages/ShelfPage';
import { ClubPage } from './pages/ClubPage';
import { NotesPage } from './pages/NotesPage';
import { SharePage } from './pages/SharePage';
import { SupportPage } from './pages/SupportPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { emptyData, type AppData } from './utils/model';
import { listSavedCopies, loadData, loadPiUser, restoreRecoveredCopy, saveData, savePiUser, type SavedCopy } from './utils/store';
import { downloadText } from './pages/ClubPage';
import { btnSecondary } from './components/StateViews';
import type { PiUser } from './utils/piSdk';

export function App() {
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState<PiUser | null>(null);
  const [data, setData] = useState<AppData>(emptyData());
  const [recovered, setRecovered] = useState(false);
  const [dropped, setDropped] = useState(0);
  const [hasCopy, setHasCopy] = useState(false);
  const [restoreNote, setRestoreNote] = useState<string | null>(null);
  const [saveError, setSaveError] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const [confirmRestore, setConfirmRestore] = useState(false);
  const [savedCopies, setSavedCopies] = useState<SavedCopy[]>([]);

  useEffect(() => {
    setUser(loadPiUser());
    const loaded = loadData();
    setData(loaded.data);
    setRecovered(loaded.recovered);
    setDropped(loaded.dropped);
    setHasCopy(loaded.hasRecoveredCopy);
    setSavedCopies(listSavedCopies());
    setCopyFailed(Boolean(loaded.copyFailed));
    setReady(true);
  }, []);

  function updateData(next: AppData): boolean {
    const ok = saveData(next);
    if (ok) setData(next);
    setSaveError(!ok);
    return ok;
  }

  function refreshSavedCopies() {
    const copies = listSavedCopies();
    setSavedCopies(copies);
    setHasCopy(copies.length > 0);
  }

  function downloadCopy(copy: SavedCopy) {
    downloadText(copy.filename, copy.raw, 'application/json');
  }

  function restoreCopy() {
    setConfirmRestore(false);
    const restored = restoreRecoveredCopy();
    if (!restored) {
      setRestoreNote('The recovered copy could not be restored, so nothing was changed. Download it instead.');
      return;
    }
    if (restored.restoreRefused) {
      const why =
        restored.restoreRefused === 'newer-version'
          ? 'The data on this device was saved by a newer version of NextChapter, so it was not replaced.'
          : restored.restoreRefused === 'preserve-failed'
            ? 'The unreadable data on this device could not be set aside first, so nothing was changed.'
            : 'This device could not save the restored data, so nothing was changed.';
      setRestoreNote(why + ' Download the recovered copy if you need it.');
      return;
    }
    setData(restored.data);
    setRecovered(false);
    refreshSavedCopies();
    const skipped = restored.skipped ?? 0;
    const unreadable = restored.dropped - skipped;
    const parts = ['Merged the recovered copy into your current data.'];
    if (unreadable > 0) parts.push(`${unreadable} unreadable record${unreadable === 1 ? '' : 's'} could not be kept.`);
    if (skipped > 0) parts.push(`${skipped} recovered record${skipped === 1 ? ' was' : 's were'} left out because a list was already full.`);
    if (unreadable <= 0 && skipped <= 0) parts.push('Anything saved since was kept.');
    setRestoreNote(parts.join(' '));
  }

  function handleSignedIn(next: PiUser) {
    setUser(next);
    savePiUser(next);
  }

  return (
    <BrowserRouter>
      <AppShell user={user}>
        {!ready ? (
          <LoadingState />
        ) : (
          <>
            {recovered && (
              <div className="mb-3 space-y-2 rounded-2xl border border-[#E7C7B4] bg-[#FFF8F4] px-3 py-3 text-sm text-[#8A3E22]" role="alert">
                <p>
                  Some saved data on this device could not be read.
                  {dropped > 0 ? ` ${dropped} unreadable record${dropped === 1 ? ' was' : 's were'} set aside.` : ''}
                  {' '}Everything else that could be read is still here.{' '}
                  {copyFailed
                    ? 'The previous data could not be copied on this device, so download a backup before making changes.'
                    : 'A copy of the previous data was kept.'}
                </p>
                {savedCopies.length > 0 && (
                  <div className="flex flex-col gap-2">
                    {savedCopies.map((copy) => (
                      <button key={copy.key} type="button" className={`${btnSecondary} w-full`} onClick={() => downloadCopy(copy)}>{copy.label}</button>
                    ))}
                    {savedCopies.some((copy) => copy.key === 'nextchapter.data.v1.corrupt') && (
                      <button type="button" className={`${btnSecondary} w-full`} onClick={() => setConfirmRestore(true)}>Restore recovered copy</button>
                    )}
                  </div>
                )}
                {hasCopy && confirmRestore && (
                  <div className="space-y-2 rounded-xl border border-[#E7C7B4] bg-white px-3 py-3" role="group" aria-label="Confirm restore">
                    <p>Restoring merges the recovered copy back in. Items you deleted after that copy was kept will come back.</p>
                    <div className="flex gap-2">
                      <button type="button" className={`${btnSecondary} flex-1`} onClick={() => setConfirmRestore(false)}>Cancel</button>
                      <button type="button" className={`${btnSecondary} flex-1`} onClick={restoreCopy}>Restore anyway</button>
                    </div>
                  </div>
                )}
              </div>
            )}
            {!recovered && savedCopies.length > 0 && (
              <div className="mb-3 flex flex-col gap-2">
                {savedCopies.map((copy) => (
                  <button key={copy.key} type="button" className={`${btnSecondary} w-full`} onClick={() => downloadCopy(copy)}>{copy.label}</button>
                ))}
              </div>
            )}
            {restoreNote && (
              <p className="mb-3 rounded-2xl border border-[#C9DDCB] bg-[#E7F3E9] px-3 py-3 text-sm font-semibold text-[#1F4D3A]" role="status">{restoreNote}</p>
            )}
            {saveError && (
              <p className="mb-3 rounded-2xl border border-[#E7C7B4] bg-[#FFF8F4] px-3 py-3 text-sm text-[#8A3E22]" role="alert">
                This device could not save your latest change. Free up storage or export a backup from Share.
              </p>
            )}
            <Routes>
              <Route path="/" element={<HomePage user={user} data={data} onSignedIn={handleSignedIn} />} />
              <Route path="/shelf" element={<ShelfPage user={user} data={data} onChange={updateData} />} />
              <Route path="/club" element={<ClubPage user={user} data={data} onChange={updateData} />} />
              <Route path="/notes" element={<NotesPage user={user} data={data} onChange={updateData} />} />
              <Route path="/share" element={<SharePage user={user} data={data} onChange={updateData} />} />
              <Route path="/support" element={<SupportPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </>
        )}
      </AppShell>
    </BrowserRouter>
  );
}
