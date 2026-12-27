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
import { loadData, loadPiUser, saveData, savePiUser } from './utils/store';
import type { PiUser } from './utils/piSdk';

export function App() {
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState<PiUser | null>(null);
  const [data, setData] = useState<AppData>(emptyData());
  const [recovered, setRecovered] = useState(false);
  const [saveError, setSaveError] = useState(false);

  useEffect(() => {
    setUser(loadPiUser());
    const loaded = loadData();
    setData(loaded.data);
    setRecovered(loaded.recovered);
    setReady(true);
  }, []);

  function updateData(next: AppData) {
    setData(next);
    setSaveError(!saveData(next));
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
              <p className="mb-3 rounded-2xl border border-[#E7C7B4] bg-[#FFF8F4] px-3 py-3 text-sm text-[#8A3E22]" role="alert">
                Saved data on this device could not be read, so NextChapter started fresh. A copy of the unreadable data was kept for support.
              </p>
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
