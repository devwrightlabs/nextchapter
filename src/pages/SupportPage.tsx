export function SupportPage() {
  return (
    <div className="space-y-4">
      <section>
        <h1 className="text-2xl font-bold">Support</h1>
        <p className="mt-2 text-sm leading-relaxed text-[#5B4E6B]">
          NextChapter is a free book club schedule by DevWright Labs.
        </p>
      </section>
      <section className="space-y-3 rounded-3xl border border-[#E1D7EA] bg-white p-4 text-sm leading-relaxed text-[#5B4E6B]">
        <p><strong className="text-[#241B33]">Where is my data?</strong> Your shelf, clubs, and notes are stored on this device only. Export a backup from the Share tab before switching devices.</p>
        <p><strong className="text-[#241B33]">Shared links.</strong> A club link carries the schedule and discussion notes inside the link itself. Anyone with the link can read it, so share it only with your club. Notes still open behind each reader’s own chapter curtain.</p>
        <p><strong className="text-[#241B33]">Sign-in.</strong> NextChapter uses Pi sign-in only. Open it in Pi Browser to sign in.</p>
        <p><strong className="text-[#241B33]">Books.</strong> NextChapter stores titles, authors, and your own notes. It does not include book text.</p>
        <p><strong className="text-[#241B33]">Contact.</strong> Reach DevWright Labs through the support channel listed on your Pi App Studio listing.</p>
      </section>
    </div>
  );
}
