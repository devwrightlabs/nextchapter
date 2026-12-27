import type { ReactNode } from 'react';

export function EmptyState({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <section className="rounded-3xl border border-dashed border-[#CFC1DE] bg-white p-5 text-center">
      <h2 className="text-lg font-bold text-[#241B33]">{title}</h2>
      <p className="mt-2 text-sm leading-relaxed text-[#5B4E6B]">{body}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </section>
  );
}

export function LoadingState({ label = 'Loading your club…' }: { label?: string }) {
  return (
    <section className="rounded-3xl border border-[#E1D7EA] bg-white p-5" aria-live="polite">
      <p className="text-sm font-bold text-[#3B2A5C]">{label}</p>
      <div className="mt-3 h-3 w-2/3 animate-pulse rounded-full bg-[#E1D7EA]" />
      <div className="mt-2 h-3 w-1/2 animate-pulse rounded-full bg-[#EDE6F3]" />
    </section>
  );
}

export function ErrorState({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <section className="rounded-3xl border border-[#E7C7B4] bg-[#FFF8F4] p-5" role="alert">
      <h2 className="text-lg font-bold text-[#8A3E22]">{title}</h2>
      <p className="mt-2 text-sm leading-relaxed text-[#6A4638]">{body}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </section>
  );
}

export function SuccessBanner({ message }: { message: string }) {
  return (
    <p className="rounded-2xl border border-[#C9DDCB] bg-[#E7F3E9] px-3 py-3 text-sm font-semibold text-[#1F4D3A]" role="status">
      {message}
    </p>
  );
}

export function SignInGate({ what }: { what: string }) {
  return (
    <EmptyState
      title={`Sign in to open ${what}`}
      body="NextChapter uses Pi sign-in only. Your shelf and clubs stay on this device."
      action={
        <a href="/" className="inline-flex min-h-[48px] w-full items-center justify-center rounded-2xl bg-[#3B2A5C] px-4 text-sm font-extrabold text-white">
          Go to the homepage
        </a>
      }
    />
  );
}

export const btnPrimary =
  'inline-flex min-h-[48px] items-center justify-center gap-2 rounded-2xl bg-[#3B2A5C] px-4 text-sm font-extrabold text-white disabled:opacity-60';
export const btnSecondary =
  'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#D9CCE6] bg-white px-3 text-sm font-bold text-[#3B2A5C] disabled:opacity-60';
export const inputCls =
  'mt-1 block min-h-[48px] w-full rounded-xl border border-[#D9CCE6] bg-white px-3 text-base text-[#241B33]';
export const labelCls = 'block text-xs font-bold uppercase tracking-wider text-[#5B4E6B]';
