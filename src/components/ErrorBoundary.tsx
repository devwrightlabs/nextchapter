import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  failed: boolean;
}

/** Catches render errors so bad stored data can never leave a blank screen. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Keep details out of the UI; the recovery actions below are what the reader needs.
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="mx-auto min-h-dvh w-full max-w-[430px] bg-[#F6F1FA] px-4 py-8 text-[#241B33]">
        <section className="rounded-3xl border border-[#E7C7B4] bg-[#FFF8F4] p-5" role="alert">
          <h1 className="text-lg font-bold text-[#8A3E22]">NextChapter hit a problem showing this screen</h1>
          <p className="mt-2 text-sm leading-relaxed text-[#6A4638]">
            Your saved shelf and clubs are still on this device. Reload to try again, or reset the saved data if the problem keeps coming back.
          </p>
          <button
            type="button"
            onClick={() => window.location.assign('/')}
            className="mt-4 inline-flex min-h-[48px] w-full items-center justify-center rounded-2xl bg-[#3B2A5C] px-4 text-sm font-extrabold text-white"
          >
            Reload NextChapter
          </button>
          <button
            type="button"
            onClick={() => {
              try {
                window.localStorage.removeItem('nextchapter.data.v1');
              } catch {
                /* ignore */
              }
              window.location.assign('/');
            }}
            className="mt-2 inline-flex min-h-[48px] w-full items-center justify-center rounded-2xl border border-[#D9CCE6] bg-white px-4 text-sm font-bold"
          >
            Reset saved data and reload
          </button>
        </section>
      </main>
    );
  }
}
