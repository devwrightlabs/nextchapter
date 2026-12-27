import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire('/home/box/.npm/_npx/9833c18b2d85bc59/node_modules/playwright/package.json');
const { chromium } = require('playwright');

const BASE = 'http://127.0.0.1:4391';
const OUT = 'qa-screenshots/flows';
fs.mkdirSync(OUT, { recursive: true });
const results = [];
const errors = [];
function check(name, cond, detail = '') {
  results.push({ name, pass: Boolean(cond), detail });
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (detail ? ' :: ' + detail : ''));
}

async function overflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
for (const vp of [{ width: 390, height: 844 }, { width: 375, height: 812 }]) {
  const tag = vp.width + 'x' + vp.height;
  const ctx = await browser.newContext({ viewport: vp, acceptDownloads: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(tag + ' ' + e.message));

  // Homepage
  await page.goto(BASE + '/');
  await page.waitForSelector('h1');
  const signins = await page.getByRole('button', { name: 'Sign in with Pi' }).count();
  check(tag + ' homepage has one Sign in with Pi', signins === 1, String(signins));
  check(tag + ' homepage leads with problem', (await page.locator('h1').innerText()).includes('nobody settles who picks the next book'));
  await page.getByRole('button', { name: 'Sign in with Pi' }).click();
  await page.waitForSelector('[role=alert]');
  check(tag + ' sign-in outside Pi Browser shows error state', (await page.locator('[role=alert]').innerText()).includes('Pi'));
  await page.screenshot({ path: OUT + '/home-' + tag + '.png', fullPage: true });

  // Signed-out gates
  await page.goto(BASE + '/club');
  await page.waitForSelector('text=Sign in to open your club schedule');
  check(tag + ' club gated before sign-in', true);

  // Simulate a verified Pi session (Pi Browser unavailable in headless Chromium)
  await page.evaluate(() => sessionStorage.setItem('nextchapter.pi.user', JSON.stringify({ uid: 'qa-user', username: 'qa_reader' })));

  // Shelf
  await page.goto(BASE + '/shelf');
  await page.waitForSelector('text=Your shelf is empty');
  check(tag + ' shelf empty state', true);
  await page.getByRole('button', { name: 'Add a book' }).click();
  await page.getByRole('button', { name: 'Save book' }).click();
  await page.waitForSelector('text=Add a book title');
  check(tag + ' shelf rejects empty title', true);
  await page.getByLabel('Title', { exact: true }).fill('The Time Machine');
  await page.getByLabel('Author (optional)').fill('H. G. Wells');
  await page.getByLabel('Pages', { exact: true }).fill('120');
  await page.getByLabel('Chapters', { exact: true }).fill('12');
  await page.getByRole('button', { name: 'Save book' }).click();
  await page.waitForSelector('[role=status]');
  check(tag + ' shelf add shows success', (await page.locator('[role=status]').innerText()).includes('Added'));
  await page.getByLabel('Current page').fill('40');
  await page.getByLabel('Current chapter').fill('4');
  await page.getByLabel('Finish by', { exact: true }).last().fill('2027-01-12');
  await page.waitForSelector('text=Reading pace plan');
  const paceText = await page.locator('text=pages a day').first().innerText().catch(() => '');
  check(tag + ' pace planner shows daily pages', /pages a day/.test(paceText), paceText);
  await page.getByRole('button', { name: 'Show daily targets' }).click();
  check(tag + ' pace planner lists daily targets with chapters', (await page.locator('text=through ch.').count()) > 0);
  await page.screenshot({ path: OUT + '/shelf-' + tag + '.png', fullPage: true });
  check(tag + ' shelf overflow 0', (await overflow(page)) === 0);

  // Club creation
  await page.goto(BASE + '/club');
  await page.waitForSelector('text=Create your club');
  await page.getByRole('button', { name: 'Create club' }).click();
  await page.waitForSelector('text=Give your club a name');
  check(tag + ' club form validates empty input', true);
  await page.getByLabel('Club name').fill('Tuesday Readers');
  await page.getByLabel('Members (one per line)').fill('Amara\nBen\nChloe\nDev');
  await page.getByLabel('First meeting').fill('2027-01-12T19:00');
  await page.getByRole('button', { name: 'Create club' }).click();
  await page.waitForSelector('text=Next three cycles');
  check(tag + ' club created with rotating chooser', (await page.locator('text=Amara picks').count()) > 0);
  check(tag + ' three cycles visible', (await page.locator('text=/Cycle [123]/').count()) >= 3);

  // Book
  await page.getByLabel('Title', { exact: true }).fill('The Time Machine');
  await page.getByLabel('Author', { exact: true }).fill('H. G. Wells');
  await page.getByLabel('Pages', { exact: true }).fill('120');
  await page.getByLabel('Chapters', { exact: true }).fill('12');
  await page.getByRole('button', { name: 'Save this cycle’s book' }).click();
  await page.waitForSelector('text=book set to');
  check(tag + ' cycle book saved', true);

  // Swap turns
  await page.getByLabel('Swap turns with').selectOption({ label: 'Chloe' });
  await page.getByRole('button', { name: 'Swap', exact: true }).click();
  await page.waitForSelector('text=Chloe now picks');
  check(tag + ' swap turns', true);

  // Ballot with tie -> chooser breaks
  const ballotInputs = page.locator('input[maxlength="120"]');
  await ballotInputs.nth(1).fill('Frankenstein');
  await ballotInputs.nth(2).fill('Northanger Abbey');
  await ballotInputs.nth(3).fill('The War of the Worlds');
  await page.getByRole('button', { name: 'Open ballot' }).click();
  await page.waitForSelector('text=Ballot opened');
  const selects = page.locator('select');
  // member selects: swap select is first; then pairs
  const all = await selects.count();
  // vote: Amara 1st Frankenstein(0), Ben 1st Northanger(1) -> tie
  const firstSelects = page.getByLabel('1st');
  await firstSelects.nth(0).selectOption('0');
  await firstSelects.nth(1).selectOption('1');
  await page.waitForSelector('text=Tie.');
  check(tag + ' ballot tie asks chooser', true, 'selects=' + all);
  await page.getByRole('button', { name: 'Chooser picks Northanger Abbey' }).click();
  await page.waitForSelector('text=Ballot closed');
  check(tag + ' chooser tiebreak recorded', (await page.locator('text=tie broken by the chooser').count()) > 0);

  // Progress pulse
  await page.getByRole('button', { name: 'Update check-ins' }).click();
  const finished = page.getByRole('button', { name: 'Finished', exact: true });
  await finished.nth(0).click();
  await finished.nth(1).click();
  await page.getByRole('button', { name: 'Halfway', exact: true }).nth(2).click();
  await page.waitForSelector('text=2 finished · 1 halfway');
  check(tag + ' aggregate progress pulse', true);

  // Calendar export
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Add to calendar' }).click();
  const download = await dl;
  const icsPath = OUT + '/meeting-' + tag + '.ics';
  await download.saveAs(icsPath);
  const ics = fs.readFileSync(icsPath, 'utf8');
  check(tag + ' .ics export valid', ics.includes('BEGIN:VCALENDAR') && ics.includes('DTSTART:20270112T190000'), download.suggestedFilename());
  await page.screenshot({ path: OUT + '/club-' + tag + '.png', fullPage: true });
  check(tag + ' club overflow 0', (await overflow(page)) === 0);

  // Notes spoiler curtain
  await page.goto(BASE + '/notes');
  await page.waitForSelector('text=No notes yet');
  check(tag + ' notes empty state', true);
  await page.getByLabel('Tied to chapter (0 = before chapter 1)').fill('5');
  await page.locator('form textarea').fill('How does the split between the two future peoples change your view of progress?');
  await page.getByRole('button', { name: 'Save note' }).click();
  await page.waitForSelector('text=Note saved');
  await page.getByLabel('Tied to chapter (0 = before chapter 1)').fill('99');
  await page.locator('form textarea').fill('Out of range chapter');
  await page.getByRole('button', { name: 'Save note' }).click();
  await page.waitForSelector('text=Chapter must be a whole number');
  check(tag + ' note chapter validated against book chapters', true);
  await page.getByLabel('Tied to chapter (0 = before chapter 1)').fill('1');
  await page.locator('form textarea').fill('<img src=x onerror=alert(1)> What does the opening dinner tell us?');
  await page.getByRole('button', { name: 'Save note' }).click();
  await page.waitForSelector('text=Note saved under chapter 1');
  check(tag + ' chapter 1 and chapter 5 notes hidden behind curtains at bookmark 0', (await page.locator('text=Spoiler curtain').count()) === 2);
  await page.getByRole('button', { name: 'Reveal this note anyway' }).first().click();
  check(tag + ' note text rendered as text, not HTML', (await page.locator('img[src="x"]').count()) === 0 && (await page.locator('text=<img src=x').count()) === 1);
  await page.getByRole('button', { name: 'Hide again' }).click();
  check(tag + ' hide again restores curtain', (await page.locator('text=Spoiler curtain').count()) === 2);
  await page.screenshot({ path: OUT + '/notes-curtain-' + tag + '.png', fullPage: true });
  await page.getByRole('button', { name: 'Move bookmark forward one chapter' }).click();
  await page.waitForFunction(() => (document.body.innerText.match(/Spoiler curtain/g) || []).length === 1);
  check(tag + ' bookmark at chapter 1 opens chapter 1 note, chapter 5 stays curtained', (await page.locator('text=Spoiler curtain').count()) === 1);
  for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Move bookmark forward one chapter' }).click();
  await page.waitForFunction(() => !document.body.innerText.includes('Spoiler curtain'));
  check(tag + ' bookmark at chapter 5 opens all notes', (await page.locator('text=Spoiler curtain').count()) === 0);
  await page.screenshot({ path: OUT + '/notes-open-' + tag + '.png', fullPage: true });

  // Share link + QR
  await page.goto(BASE + '/share');
  await page.getByRole('button', { name: 'Create share link and QR card' }).click();
  await page.waitForSelector('img[alt^="QR code"]');
  const link = await page.getByLabel('Share link').inputValue();
  check(tag + ' share link and QR created', link.includes('/club#c='));
  await page.screenshot({ path: OUT + '/share-' + tag + '.png', fullPage: true });

  // Guest opens shared link without sign-in
  const guest = await browser.newContext({ viewport: vp });
  const gp = await guest.newPage();
  gp.on('pageerror', (e) => errors.push(tag + ' guest ' + e.message));
  await gp.goto(link);
  await gp.waitForSelector('text=Shared club preview');
  check(tag + ' shared link renders read-only preview without sign-in', (await gp.locator('h1').innerText()).includes('Tuesday Readers'));
  check(tag + ' shared preview hides note text', !(await gp.locator('body').innerText()).includes('future peoples'));
  const gdl = gp.waitForEvent('download');
  await gp.getByRole('button', { name: 'Add meetings to calendar (.ics)' }).click();
  const gd = await gdl;
  check(tag + ' guest calendar export', gd.suggestedFilename().endsWith('.ics'));
  await gp.screenshot({ path: OUT + '/shared-preview-' + tag + '.png', fullPage: true });
  check(tag + ' shared preview overflow 0', (await overflow(gp)) === 0);

  await gp.goto(BASE + '/club#c=tampered!!!');
  await gp.waitForSelector('text=This club link could not be read');
  check(tag + ' tampered shared link shows error state', true);
  await gp.screenshot({ path: OUT + '/shared-bad-' + tag + '.png', fullPage: true });
  const evil = Buffer.from(JSON.stringify({ v: 1, kind: 'club', club: { id: 'x', name: 'Evil', members: [{ id: 'a', name: 'A' }], cycles: [{ id: 'c', number: 1, meetingAt: 'nope' }], createdAt: 'x' } })).toString('base64url');
  await gp.goto(BASE + '/club#c=' + evil);
  await gp.waitForSelector('text=This club link could not be read');
  check(tag + ' shared link with invalid data rejected', true);
  await guest.close();

  // Import validation
  await page.goto(BASE + '/share');
  await page.setInputFiles('input[type=file]', { name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"v":1,"shelf":[{"id":"b"}],"clubs":[]}') });
  await page.waitForSelector('text=invalid fields');
  check(tag + ' invalid backup rejected', true);
  const good = JSON.stringify({ v: 1, shelf: [], clubs: [], bookmarks: {} });
  await page.setInputFiles('input[type=file]', { name: 'good.json', mimeType: 'application/json', buffer: Buffer.from(good) });
  await page.waitForSelector('text=This backup passed validation');
  await page.getByRole('button', { name: 'Replace with backup' }).click();
  await page.waitForSelector('text=Backup imported.');
  check(tag + ' valid backup imported after confirmation', true);

  // Closing block
  await page.goto(BASE + '/club');
  await page.waitForSelector('text=Create your club');
  await page.getByLabel('Club name').fill('Sunday Pages');
  await page.getByLabel('Members (one per line)').fill('Amara\nBen\nChloe');
  await page.getByLabel('First meeting').fill('2027-01-10T18:30');
  await page.getByRole('button', { name: 'Create club' }).click();
  await page.waitForSelector('text=Start the closing block');
  await page.getByRole('button', { name: 'Start the closing block' }).click();
  await page.getByLabel('Next meeting').fill('2027-01-05T18:30');
  await page.getByRole('button', { name: 'Close cycle and lock next meeting' }).click();
  await page.waitForSelector('text=must be after this cycle');
  check(tag + ' closing block rejects earlier next meeting', true);
  await page.getByLabel('Next meeting').fill('2027-02-07T18:30');
  await page.getByRole('button', { name: 'Close cycle and lock next meeting' }).click();
  await page.waitForSelector('text=Cycle 1 closed');
  const closedMsg = await page.locator('text=Cycle 1 closed').innerText();
  check(tag + ' closing block locks next meeting and rotates chooser', closedMsg.includes('Ben picks'), closedMsg);
  await page.screenshot({ path: OUT + '/closing-block-' + tag + '.png', fullPage: true });

  // Persistence across reload
  await page.reload();
  await page.waitForSelector('text=Past cycles');
  check(tag + ' data persists on device after reload', true);

  // Corrupt stored data does not blank the app
  await page.evaluate(() => localStorage.setItem('nextchapter.data.v1', '{"v":1,"shelf":"oops"}'));
  await page.reload();
  await page.waitForSelector('text=could not be read');
  check(tag + ' corrupt stored data recovered with notice', (await page.locator('h1').count()) > 0);

  // 404 route
  const nf = await page.goto(BASE + '/does-not-exist');
  check(tag + ' unknown route 404 + noindex', nf.status() === 404 && nf.headers()['x-robots-tag'] === 'noindex, nofollow');
  await ctx.close();
}
await browser.close();
check('no uncaught page errors', errors.length === 0, errors.join(' | '));
const failed = results.filter((r) => !r.pass);
fs.writeFileSync(OUT + '/results.json', JSON.stringify({ results, failed: failed.length }, null, 2));
console.log('TOTAL', results.length, 'FAILED', failed.length);
process.exit(failed.length ? 1 : 0);
