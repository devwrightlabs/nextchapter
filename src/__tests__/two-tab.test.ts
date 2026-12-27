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
    assert.equal(removeSavedCopy(DATA), false, 'current data cannot be removed as a saved copy');
    assert.equal(removeSavedCopy(DISPLACED), true);
    assert.equal(ls.getItem(DISPLACED), null);
    assert.equal(saveData(emptyData()), true);
    assert.equal(ls.getItem(CORRUPT), '{first damaged');
    assert.equal(ls.getItem(DISPLACED), '{third damaged', 'the damaged current data was set aside in the freed slot');
    assert.deepEqual(listSavedCopies().map((c) => c.raw).sort(), ['{first damaged', '{third damaged']);
  });
});
