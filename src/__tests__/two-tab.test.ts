import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { emptyData, type AppData } from '../utils/model.ts';
import { loadData, saveData, saveDataDetailed, lastSaveFailure, listSavedCopies, removeSavedCopy, syncFromOtherTab } from '../utils/store.ts';

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => { map.set(k, String(v)); },
    removeItem: (k: string) => { map.delete(k); },
    clear: () => map.clear(),
    key: (i: number) => [...map.keys()][i] ?? null,
    get length() { return map.size; },
  };
}

const DATA = 'nextchapter.data.v1';
const CORRUPT = 'nextchapter.data.v1.corrupt';
const DISPLACED = 'nextchapter.data.v1.corrupt.displaced';
const book = (id: string, title: string) => ({ id, title, author: '', pages: 100, chapters: 10, currentPage: 1, currentChapter: 1, status: 'reading' as const, addedAt: '2026-12-20T12:00:00.000Z' });
const withShelf = (...books: ReturnType<typeof book>[]): AppData => ({ ...emptyData(), shelf: books });

describe('two tabs: a save does not lose what another tab saved', () => {
  function fresh() {
    const localStorage = memoryStorage();
    (globalThis as unknown as { window: unknown }).window = { localStorage };
    return localStorage;
  }

  it('keeps a book added in the second tab when the first tab saves afterwards', () => {
    const ls = fresh();
    ls.setItem(DATA, JSON.stringify(withShelf(book('bk_start', 'Starting book'))));
    // Tab A loads.
    const tabA = loadData().data;
    // Tab B saves a new book straight into storage, as the other tab would.
    const tabBData = withShelf(book('bk_b', 'Book from tab B'), book('bk_start', 'Starting book'));
    ls.setItem(DATA, JSON.stringify(tabBData));
    // Tab A, still holding its old copy, adds its own book and saves.
    const tabANext = { ...tabA, shelf: [book('bk_a', 'Book from tab A'), ...tabA.shelf] };
    const result = saveDataDetailed(tabANext);
    assert.equal(result.ok, true);
    assert.equal(result.mergedFromOtherTab, true);
    const stored = JSON.parse(ls.getItem(DATA)!) as AppData;
    const ids = stored.shelf.map((b) => b.id);
    assert.ok(ids.includes('bk_b'), 'the book added in the second tab is kept');
    assert.ok(ids.includes('bk_a'), 'the book added in this tab is kept');
    assert.ok(ids.includes('bk_start'));
    assert.deepEqual(result.data.shelf.map((b) => b.id).sort(), ids.sort(), 'the saving tab is told what was stored');
  });

  it('a later save in the same tab does not undo the merge', () => {
    const ls = fresh();
    ls.setItem(DATA, JSON.stringify(withShelf(book('bk_start', 'Starting book'))));
    const tabA = loadData().data;
    ls.setItem(DATA, JSON.stringify(withShelf(book('bk_b', 'Book from tab B'), book('bk_start', 'Starting book'))));
    const merged = saveDataDetailed({ ...tabA, shelf: [book('bk_a', 'Book from tab A'), ...tabA.shelf] });
    assert.equal(saveData({ ...merged.data, shelf: [book('bk_c', 'Third book'), ...merged.data.shelf] }), true);
    const ids = (JSON.parse(ls.getItem(DATA)!) as AppData).shelf.map((b) => b.id);
    assert.deepEqual(ids.sort(), ['bk_a', 'bk_b', 'bk_c', 'bk_start']);
  });

  it('keeps a deletion made in the other tab instead of bringing the book back', () => {
    const ls = fresh();
    ls.setItem(DATA, JSON.stringify(withShelf(book('bk_1', 'One'), book('bk_2', 'Two'))));
    const tabA = loadData().data;
    ls.setItem(DATA, JSON.stringify(withShelf(book('bk_1', 'One'))));
    assert.equal(saveData({ ...tabA, shelf: [...tabA.shelf, book('bk_3', 'Three')] }), true);
    const ids = (JSON.parse(ls.getItem(DATA)!) as AppData).shelf.map((b) => b.id).sort();
    assert.deepEqual(ids, ['bk_1', 'bk_3']);
  });

  it('adopts another tab\'s save through a storage event without writing', () => {
    const ls = fresh();
    ls.setItem(DATA, JSON.stringify(withShelf(book('bk_start', 'Starting book'))));
    const tabA = loadData().data;
    const other = JSON.stringify(withShelf(book('bk_b', 'Book from tab B'), book('bk_start', 'Starting book')));
    ls.setItem(DATA, other);
    const synced = syncFromOtherTab(tabA);
    assert.ok(synced);
    assert.ok(synced!.data.shelf.some((b) => b.id === 'bk_b'));
    assert.equal(ls.getItem(DATA), other, 'syncing does not write');
    assert.equal(syncFromOtherTab(synced!.data), null, 'nothing new to adopt');
  });

  it('still refuses to overwrite newer-version data written by another tab', () => {
    const ls = fresh();
    ls.setItem(DATA, JSON.stringify(withShelf(book('bk_start', 'Starting book'))));
    const tabA = loadData().data;
    const newer = JSON.stringify({ v: 2, shelf: [], clubs: [], bookmarks: {}, future: true });
    ls.setItem(DATA, newer);
    assert.equal(saveData({ ...tabA, shelf: [book('bk_a', 'A'), ...tabA.shelf] }), false);
    assert.equal(lastSaveFailure(), 'newer-version');
    assert.equal(ls.getItem(DATA), newer);
  });

  it('still sets aside damaged data written since this tab loaded, and refuses when both copy slots are full', () => {
    const ls = fresh();
    ls.setItem(DATA, JSON.stringify(withShelf(book('bk_start', 'Starting book'))));
    const tabA = loadData().data;
    ls.setItem(CORRUPT, '{first damaged');
    ls.setItem(DISPLACED, '{second damaged');
    ls.setItem(DATA, '{third damaged from elsewhere');
    assert.equal(saveData({ ...tabA, shelf: [book('bk_a', 'A'), ...tabA.shelf] }), false);
    assert.equal(lastSaveFailure(), 'copies-full');
    assert.equal(ls.getItem(DATA), '{third damaged from elsewhere');
    assert.equal(ls.getItem(CORRUPT), '{first damaged');
    assert.equal(ls.getItem(DISPLACED), '{second damaged');
  });

  it('removing a downloaded saved copy frees a slot so saving can resume', () => {
    const ls = fresh();
    ls.setItem(CORRUPT, '{first damaged');
    ls.setItem(DISPLACED, '{second damaged');
    ls.setItem(DATA, '{third damaged');
    loadData();
    assert.equal(saveData(emptyData()), false);
    assert.equal(lastSaveFailure(), 'copies-full');
    assert.equal(removeSavedCopy(DATA, '{third damaged'), 'failed', 'current data cannot be removed as a saved copy');
    assert.equal(removeSavedCopy(DISPLACED, '{second damaged'), 'removed');
    assert.equal(ls.getItem(DISPLACED), null);
    assert.equal(saveData(emptyData()), true);
    assert.equal(ls.getItem(CORRUPT), '{first damaged');
    assert.equal(ls.getItem(DISPLACED), '{third damaged', 'the damaged current data was set aside in the freed slot');
    assert.deepEqual(listSavedCopies().map((c) => c.raw).sort(), ['{first damaged', '{third damaged']);
  });
});

describe('two tabs: removing a replaced recovery copy and conflicting edits', () => {
  function fresh() {
    const localStorage = memoryStorage();
    (globalThis as unknown as { window: unknown }).window = { localStorage };
    return localStorage;
  }

  it('does not delete a different copy that replaced the downloaded one in the same slot', () => {
    const ls = fresh();
    ls.setItem(CORRUPT, '{copy A');
    ls.setItem(DATA, JSON.stringify(withShelf(book('bk_start', 'Starting book'))));
    loadData();
    const downloaded = '{copy A';
    // Another tab removes copy A, and a different copy takes the same slot.
    ls.removeItem(CORRUPT);
    ls.setItem(CORRUPT, '{copy B, the only one left');
    assert.equal(removeSavedCopy(CORRUPT, downloaded), 'missing');
    assert.equal(ls.getItem(CORRUPT), '{copy B, the only one left', 'the replacement copy is kept');
  });

  it('removes the downloaded copy if it moved to the other slot, and leaves a replacement alone', () => {
    const ls = fresh();
    ls.setItem(CORRUPT, '{copy B');
    ls.setItem(DISPLACED, '{copy A');
    assert.equal(removeSavedCopy(CORRUPT, '{copy A'), 'removed');
    assert.equal(ls.getItem(DISPLACED), null);
    assert.equal(ls.getItem(CORRUPT), '{copy B');
  });

  it('keeps the overwritten edit as a recovery copy when both tabs change the same field', () => {
    const ls = fresh();
    ls.setItem(DATA, JSON.stringify(withShelf(book('bk_start', 'Starting book'))));
    const tabB = loadData().data;
    // Tab A changes the title and saves.
    const tabAData = withShelf({ ...book('bk_start', 'Title from tab A') });
    ls.setItem(DATA, JSON.stringify(tabAData));
    // Tab B, which has not seen that save, changes the same title.
    const result = saveDataDetailed(withShelf({ ...book('bk_start', 'Title from tab B') }));
    assert.equal(result.ok, true);
    assert.equal(result.conflictCopyKept, true);
    const stored = JSON.parse(ls.getItem(DATA)!) as AppData;
    assert.equal(stored.shelf[0].title, 'Title from tab A');
    assert.equal(result.data.shelf[0].title, 'Title from tab A');
    const copies = listSavedCopies().map((c) => c.raw);
    assert.ok(copies.some((raw) => raw.includes('Title from tab B')), 'tab B version is kept as a recovery copy');
    void tabB;
  });

  it('refuses the save when the overwritten edit cannot be kept as a recovery copy', () => {
    const ls = fresh();
    ls.setItem(DATA, JSON.stringify(withShelf(book('bk_start', 'Starting book'))));
    loadData();
    ls.setItem(CORRUPT, '{first damaged');
    ls.setItem(DISPLACED, '{second damaged');
    const other = JSON.stringify(withShelf(book('bk_start', 'Title from tab A')));
    ls.setItem(DATA, other);
    const result = saveDataDetailed(withShelf(book('bk_start', 'Title from tab B')));
    assert.equal(result.ok, false);
    assert.equal(result.failure, 'conflict-copy');
    assert.equal(ls.getItem(DATA), other, 'nothing was written');
    assert.equal(ls.getItem(CORRUPT), '{first damaged');
    assert.equal(ls.getItem(DISPLACED), '{second damaged');
  });

  it('does not call a merge of different fields a conflict', () => {
    const ls = fresh();
    ls.setItem(DATA, JSON.stringify(withShelf(book('bk_start', 'Starting book'))));
    const tabA = loadData().data;
    ls.setItem(DATA, JSON.stringify(withShelf(book('bk_b', 'Book from tab B'), book('bk_start', 'Starting book'))));
    const result = saveDataDetailed({ ...tabA, shelf: [book('bk_a', 'Book from tab A'), ...tabA.shelf] });
    assert.equal(result.ok, true);
    assert.ok(!result.conflictCopyKept);
    assert.equal(ls.getItem(CORRUPT), null);
  });

  it('keeps this tab\'s version as a recovery copy when another tab\'s save arrives for the same field', () => {
    const ls = fresh();
    ls.setItem(DATA, JSON.stringify(withShelf(book('bk_start', 'Starting book'))));
    loadData();
    ls.setItem(DATA, JSON.stringify(withShelf(book('bk_start', 'Title from tab A'))));
    const synced = syncFromOtherTab(withShelf(book('bk_start', 'Title from tab B')));
    assert.ok(synced);
    assert.equal(synced!.conflictCopyKept, true);
    assert.equal(synced!.data.shelf[0].title, 'Title from tab A');
    assert.ok(listSavedCopies().some((c) => c.raw.includes('Title from tab B')));
  });
});
