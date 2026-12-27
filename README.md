# NextChapter

Book club schedule, personal reading shelf, and spoiler-safe discussion notes by DevWright Labs.

Book clubs stall when nobody settles who picks the next book, and the next meeting gets lost in a message thread. NextChapter keeps the rotating chooser, host, discussion lead, and the next three cycles on one schedule.

## Features

- Personal reading shelf with page/chapter progress and a Reading Pace Planner that splits remaining pages across the days before the meeting and maps each day to a chapter
- Club schedule with rotating chooser, host, and discussion lead, next three cycles, 1-tap turn swap
- Ranked-choice ballot of up to three titles; ties go to the chooser
- Aggregate progress pulse (totals only, no individual shaming)
- Spoiler curtains: discussion notes tied to chapters stay hidden until the reader's own bookmark reaches that chapter
- Closing Block (standout): close a cycle only after the next meeting date is set, then rotate roles and keep three cycles planned
- Shareable club links with QR card, read-only preview without sign-in, validated on open
- Meeting calendar export (.ics), printable schedule
- Backup export/import with strict validation and confirmation
- Error boundary and recovery for unreadable stored data

## Stack

- React 19, Vite, TypeScript, Tailwind CSS
- Cloudflare Pages worker with PiNet framing CSP and 404 `X-Robots-Tag: noindex, nofollow`
- On-device storage only (no database, no migrations)
- Pi Auth only, verified server-side via Pi Platform `GET /v2/me`
- Free first release: no payment code

## Scripts

```bash
npm test
npm run build
```

Not deployed. Prepared for CTO Ship Gate.
