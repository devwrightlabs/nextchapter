import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  failed: boolean;
  /** Keys of stored data the reader has downloaded from this screen. */
  downloaded: string[];
  confirmReset: boolean;
  note: string | null;
}

const DATA_KEY = 'nextchapter.data.v1';
const COPY_KEYS: { key: string; filename: string; label: string }[] = [
  { key: DATA_KEY, filename: 'nextchapter-saved-data.json', label: 'Download saved data' },
  { key: DATA_KEY + '.corrupt', filename: 'nextchapter-recovered-copy.json', label: 'Download recovered copy' },
  { key: DATA_KEY + '.corrupt.displaced', filename: 'nextchapter-set-aside-copy.json', label: 'Download set-aside copy' },
];

function storedEntries(): { key: string; filename: string; label: string; raw: string }[] {
  try {
    const ls = window.localStorage;
    return COPY_KEYS.flatMap((c) => {
      const raw = ls.getItem(c.key);
      return raw === null ? [] : [{ ...c, raw }];
    });
  } catch {
    return [];
  }
}

function download(filename: string, text: string) {
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Catches render errors so bad stored data can never leave a blank screen. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false, downloaded: [], confirmReset: false, note: null };

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Keep details out of the UI; the recovery actions below are what the reader needs.
  }

  private downloadEntry(key: string, filename: string, raw: string) {
    try {
      download(filename, raw);
      this.setState((s) => ({ downloaded: s.downloaded.includes(key) ? s.downloaded : [...s.downloaded, key], note: null }));
    } catch {
      this.setState({ note: 'The download could not start, so nothing was changed.' });
    }
  }

  private reset() {
    try {
      window.localStorage.removeItem(DATA_KEY);
    } catch {
      /* ignore */
    }
    window.location.assign('/');
  }

  render() {
    if (!this.state.failed) return this.props.children;
    const entries = storedEntries();
    const current = entries.find((e) => e.key === DATA_KEY);
    const needsDownload = Boolean(current) && !this.state.downloaded.includes(DATA_KEY);
    return (
      <main className="mx-auto min-h-dvh w-full max-w-[430px] bg-[#F6F1FA] px-4 py-8 text-[#241B33]">
        <section className="rounded-3xl border border-[#E7C7B4] bg-[#FFF8F4] p-5" role="alert">
          <h1 className="text-lg font-bold text-[#8A3E22]">NextChapter hit a problem showing this screen</h1>
          <p className="mt-2 text-sm leading-relaxed text-[#6A4638]">
            Your saved shelf and clubs are still on this device. Reload to try again, or reset the saved data if the problem keeps coming back.
            {current ? ' Download your saved data before resetting, because a reset deletes it from this device.' : ''}
          </p>
          <button
            type="button"
            onClick={() => window.location.assign('/')}
            className="mt-4 inline-flex min-h-[48px] w-full items-center justify-center rounded-2xl bg-[#3B2A5C] px-4 text-sm font-extrabold text-white"
          >
            Reload NextChapter
          </button>
          {entries.map((entry) => (
            <button
              key={entry.key}
              type="button"
              onClick={() => this.downloadEntry(entry.key, entry.filename, entry.raw)}
              className="mt-2 inline-flex min-h-[48px] w-full items-center justify-center rounded-2xl border border-[#D9CCE6] bg-white px-4 text-sm font-bold"
            >
              {this.state.downloaded.includes(entry.key) ? entry.label + ' again' : entry.label}
            </button>
          ))}
          {this.state.note && <p className="mt-2 text-sm text-[#8A3E22]">{this.state.note}</p>}
          {this.state.confirmReset ? (
            <div className="mt-2 space-y-2 rounded-2xl border border-[#E7C7B4] bg-white px-3 py-3" role="group" aria-label="Confirm reset">
              <p className="text-sm">Resetting deletes the saved data on this device. Your download keeps a copy.</p>
              <div className="flex gap-2">
                <button type="button" onClick={() => this.setState({ confirmReset: false })} className="inline-flex min-h-[48px] flex-1 items-center justify-center rounded-2xl border border-[#D9CCE6] bg-white px-4 text-sm font-bold">Cancel</button>
                <button type="button" onClick={() => this.reset()} className="inline-flex min-h-[48px] flex-1 items-center justify-center rounded-2xl border border-[#D9CCE6] bg-white px-4 text-sm font-bold">Reset saved data and reload</button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              disabled={needsDownload}
              onClick={() => this.setState({ confirmReset: true })}
              className="mt-2 inline-flex min-h-[48px] w-full items-center justify-center rounded-2xl border border-[#D9CCE6] bg-white px-4 text-sm font-bold disabled:opacity-60"
            >
              {needsDownload ? 'Download saved data before resetting' : 'Reset saved data and reload'}
            </button>
          )}
        </section>
      </main>
    );
  }
}
