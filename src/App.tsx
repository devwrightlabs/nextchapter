import { useEffect, useRef, useState } from 'react';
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
import { lastSaveFailure, listSavedCopies, loadData, loadPiUser, removeSavedCopy, restoreRecoveredCopy, saveDataDetailed, savePiUser, syncFromOtherTab, type SaveFailure, type SavedCopy } from './utils/store';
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
  const [saveFailure, setSaveFailure] = useState<SaveFailure | null>(null);
  /** Exact contents of the saved copies downloaded from this screen, so removal matches content, not slot. */
  const [downloadedCopies, setDownloadedCopies] = useState<string[]>([]);
  const [otherTabNote, setOtherTabNote] = useState<string | null>(null);
  /** Content of the downloaded copy awaiting removal confirmation. */
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const dataRef = useRef<AppData>(data);
  dataRef.current = data;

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

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.storageArea && event.storageArea !== window.localStorage) return;
      if (event.key !== null && event.key !== 'nextchapter.data.v1') return;
      const synced = syncFromOtherTab(dataRef.current);
      refreshSavedCopies();
      if (!synced) return;
      setData(synced.data);
      if (synced.recovered) setRecovered(true);
      if (synced.conflictCopyFailed) {
        setOtherTabNote('Another tab changed the same thing you changed here, and this tab\'s version could not be kept as a recovery copy. This screen still shows your version. Download a saved copy, remove it, and save again.');
        return;
      }
      if (synced.conflictCopyKept) {
        setOtherTabNote('Another tab changed the same thing you changed here. This screen now shows the other tab\'s version, and your version was kept as a recovery copy you can download.');
        return;
      }
      setOtherTabNote('Another tab changed the saved data. This screen now shows those changes too.');
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  function updateData(next: AppData): boolean {
    const result = saveDataDetailed(next);
    if (result.ok) {
      setData(result.data);
      setSaveFailure(null);
      if (result.conflictCopyKept) {
        setOtherTabNote('Another tab had changed the same thing you changed. The other tab\'s version was kept in your saved data, and your version was kept as a recovery copy you can download.');
        refreshSavedCopies();
      } else if (result.mergedFromOtherTab) {
        setOtherTabNote('Another tab had saved changes. They were merged with yours, and both are kept.');
        refreshSavedCopies();
      }
    } else {
      setSaveFailure(result.failure ?? lastSaveFailure());
    }
    setSaveError(!result.ok);
    return result.ok;
  }

  function refreshSavedCopies() {
    const copies = listSavedCopies();
    setSavedCopies(copies);
    setHasCopy(copies.length > 0);
  }

  function downloadCopy(copy: SavedCopy) {
    downloadText(copy.filename, copy.raw, 'application/json');
    setDownloadedCopies((raws) => (raws.includes(copy.raw) ? raws : [...raws, copy.raw]));
  }

  function removeCopy(copy: SavedCopy) {
    setConfirmRemove(null);
    if (!downloadedCopies.includes(copy.raw)) {
      refreshSavedCopies();
      setRestoreNote('That saved copy is no longer stored as you downloaded it, so nothing was removed. Another tab may have replaced it. Download the copy shown now before removing it.');
      return;
    }
    const removed = removeSavedCopy(copy.key, copy.raw);
    if (removed !== 'removed') {
      refreshSavedCopies();
      setRestoreNote(
        removed === 'missing'
          ? 'That saved copy is no longer stored as you downloaded it, so nothing was removed. Another tab may have replaced it. Download the copy shown now before removing it.'
          : 'That saved copy could not be removed. Nothing was changed.',
      );
      return;
    }
    setDownloadedCopies((raws) => raws.filter((raw) => raw !== copy.raw));
    refreshSavedCopies();
    setSaveError(false);
    setSaveFailure(null);
    setRestoreNote('Removed that saved copy. You can save changes again.');
  }

  function copyButtons(copies: SavedCopy[]) {
    return copies.map((copy) => (
      <div key={copy.key} className="flex flex-col gap-2">
        <button type="button" className={`${btnSecondary} w-full`} onClick={() => downloadCopy(copy)}>{copy.label}</button>
        {(copy.key === 'nextchapter.data.v1.corrupt' || copy.key === 'nextchapter.data.v1.corrupt.displaced') && downloadedCopies.includes(copy.raw) && (
          confirmRemove === copy.raw ? (
            <div className="space-y-2 rounded-xl border border-[#E7C7B4] bg-white px-3 py-3" role="group" aria-label="Confirm removal">
              <p>Remove this saved copy from this device? Keep the download if you still need it.</p>
              <div className="flex gap-2">
                <button type="button" className={`${btnSecondary} flex-1`} onClick={() => setConfirmRemove(null)}>Keep it</button>
                <button type="button" className={`${btnSecondary} flex-1`} onClick={() => removeCopy(copy)}>Remove saved copy</button>
              </div>
            </div>
          ) : (
            <button type="button" className={`${btnSecondary} w-full`} onClick={() => setConfirmRemove(copy.raw)}>Remove this saved copy</button>
          )
        )}
      </div>
    ));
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
                    {copyButtons(savedCopies)}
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
                {copyButtons(savedCopies)}
              </div>
            )}
            {restoreNote && (
              <p className="mb-3 rounded-2xl border border-[#C9DDCB] bg-[#E7F3E9] px-3 py-3 text-sm font-semibold text-[#1F4D3A]" role="status">{restoreNote}</p>
            )}
            {otherTabNote && (
              <p className="mb-3 rounded-2xl border border-[#C9DDCB] bg-[#E7F3E9] px-3 py-3 text-sm font-semibold text-[#1F4D3A]" role="status">{otherTabNote}</p>
            )}
            {saveError && (
              <p className="mb-3 rounded-2xl border border-[#E7C7B4] bg-[#FFF8F4] px-3 py-3 text-sm text-[#8A3E22]" role="alert">
                {saveFailure === 'copies-full'
                  ? 'This device could not save your latest change. Both places for saved copies already hold different damaged copies, so the unreadable data could not be set aside and nothing was changed. Download a saved copy, then remove it, and try again.'
                  : saveFailure === 'newer-version'
                    ? 'This device could not save your latest change. The data on this device was saved by a newer version of NextChapter, so it was not replaced.'
                    : saveFailure === 'conflict'
                      ? 'This device could not save your latest change. Another tab changed the saved data, and the two versions could not be merged safely, so nothing was changed. Reload to see the latest data.'
                      : saveFailure === 'conflict-copy'
                        ? 'This device could not save your latest change. Another tab changed the same thing you changed, and your version could not be kept as a recovery copy, so nothing was changed and your version is still on this screen. Download a saved copy, remove it, and try again.'
                      : 'This device could not save your latest change. Free up storage or export a backup from Share.'}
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
