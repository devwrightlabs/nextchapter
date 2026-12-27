import { Link } from 'react-router-dom';
import { btnPrimary } from '../components/StateViews';

export function NotFoundPage() {
  return (
    <section className="rounded-3xl border border-[#E1D7EA] bg-white p-5 text-center">
      <h1 className="text-lg font-bold">This page is not in NextChapter</h1>
      <p className="mt-2 text-sm text-[#5B4E6B]">The link may be old or mistyped.</p>
      <Link to="/" className={`${btnPrimary} mt-4 w-full`}>Back to NextChapter home</Link>
    </section>
  );
}
