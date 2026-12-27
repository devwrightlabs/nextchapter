import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { BookMarked, CalendarDays, Home, MessageSquareText, Share2 } from 'lucide-react';
import { BrandMark } from './BrandMark';
import type { PiUser } from '../utils/piSdk';

const NAV_ITEMS = [
  { to: '/', label: 'Home', icon: Home },
  { to: '/shelf', label: 'Shelf', icon: BookMarked },
  { to: '/club', label: 'Club', icon: CalendarDays },
  { to: '/notes', label: 'Notes', icon: MessageSquareText },
  { to: '/share', label: 'Share', icon: Share2 },
];

export function AppShell({ user, children }: { user: PiUser | null; children: ReactNode }) {
  const { pathname, hash } = useLocation();
  const guestView = pathname.startsWith('/club') && hash.includes('c=');

  return (
    <div className="min-h-dvh bg-[#EDE6F3] sm:py-4">
      <div className="mx-auto flex min-h-dvh w-full max-w-[430px] flex-col bg-[#F6F1FA] text-[#241B33] shadow-[0_10px_40px_rgba(36,27,51,0.08)] sm:min-h-[calc(100dvh-2rem)] sm:rounded-[32px] sm:border sm:border-[#E1D7EA]">
        <header className="no-print sticky top-0 z-30 flex items-center justify-between gap-2 border-b border-[#E1D7EA] bg-[#F6F1FA]/95 px-4 py-3 backdrop-blur-md sm:rounded-t-[32px]">
          <Link to="/" className="inline-flex min-h-[44px] min-w-0 items-center gap-2.5 rounded-xl pr-2">
            <BrandMark size={34} />
            <div className="min-w-0 leading-tight">
              <span className="block text-base font-bold tracking-tight">NextChapter</span>
              <span className="block truncate text-xs font-semibold text-[#5B4E6B]">Book club schedule</span>
            </div>
          </Link>
          {user ? (
            <span className="inline-flex min-h-[36px] max-w-[45%] items-center truncate rounded-full border border-[#D9CCE6] bg-white px-3 text-xs font-bold text-[#3B2A5C]">
              @{user.username}
            </span>
          ) : guestView ? (
            <span className="inline-flex min-h-[36px] items-center rounded-full border border-[#E1D7EA] bg-white px-3 text-xs font-bold text-[#5B4E6B]">
              Club preview
            </span>
          ) : null}
        </header>
        <main className="flex-1 px-4 pb-28 pt-4">{children}</main>
        <nav
          aria-label="Primary navigation"
          className="no-print fixed bottom-0 left-1/2 z-30 w-full max-w-[430px] -translate-x-1/2 border-t border-[#E1D7EA] bg-[#F6F1FA]/95 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1.5 backdrop-blur-md sm:sticky sm:left-0 sm:translate-x-0 sm:rounded-b-[32px]"
        >
          <ul className="grid grid-cols-5 gap-1">
            {NAV_ITEMS.map(({ to, label, icon: Icon }) => {
              const active = to === '/' ? pathname === '/' : pathname.startsWith(to);
              return (
                <li key={to}>
                  <Link
                    to={to}
                    aria-current={active ? 'page' : undefined}
                    className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-2xl text-xs font-bold ${
                      active ? 'bg-[#3B2A5C]/12 text-[#3B2A5C]' : 'text-[#5B4E6B]'
                    }`}
                  >
                    <Icon className="h-5 w-5" aria-hidden="true" />
                    <span>{label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </div>
    </div>
  );
}
