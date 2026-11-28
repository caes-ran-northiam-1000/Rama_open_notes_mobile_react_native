import { test } from "node:test";
import assert from "node:assert/strict";
import { countWords, DAY_MS, normalizeReviewSettings, reviewCandidates, type ReviewSettings } from "./review.ts";

const now = 2_000_000_000_000;
const settings: ReviewSettings = { intervalDays: 7, minWords: 50 };
const words = (count: number) => Array.from({ length: count }, (_, index) => `word${index}`).join(" ");

function note(overrides: Record<string, unknown> = {}) {
  return {
    body: words(50),
    updatedAt: now - 7 * DAY_MS,
    deletedAt: null,
    archivedAt: null,
    locked: false,
    incognito: false,
    ...overrides,
  };
}

test("counts whitespace-delimited words and handles blank bodies", () => {
  assert.equal(countWords("  one\ntwo\tthree  "), 3);
  assert.equal(countWords(" \n\t "), 0);
});

test("includes notes at both inclusive thresholds", () => {
  assert.equal(reviewCandidates([
    note({ body: words(50) }),
    note({ updatedAt: now - 7 * DAY_MS - 1 }),
  ], settings, now).length, 2);
});

test("excludes recent, short, deleted, archived, locked, and incognito notes", () => {
  const candidates = reviewCandidates([
    note({ updatedAt: now - 7 * DAY_MS + 1 }),
    note({ body: words(49) }),
    note({ deletedAt: now - DAY_MS }),
    note({ archivedAt: now - DAY_MS }),
    note({ locked: true }),
    note({ incognito: true }),
    note({ updatedAt: Number.NaN }),
    note({ updatedAt: now + DAY_MS }),
  ], settings, now);
  assert.deepEqual(candidates, []);
});

test("sorts candidates oldest first without mutating the source", () => {
  const input = [note({ updatedAt: now - 9 * DAY_MS }), note({ updatedAt: now - 7 * DAY_MS })];
  const original = [...input];
  assert.deepEqual(reviewCandidates(input, settings, now).map((entry) => entry.updatedAt), [
    now - 9 * DAY_MS,
    now - 7 * DAY_MS,
  ]);
  assert.deepEqual(input, original);
});

test("applies custom intervals and word counts", () => {
  const candidates = reviewCandidates([
    note({ body: words(100), updatedAt: now - 14 * DAY_MS }),
    note({ body: words(99), updatedAt: now - 14 * DAY_MS }),
    note({ body: words(100), updatedAt: now - 13 * DAY_MS }),
  ], { intervalDays: 14, minWords: 100 }, now);
  assert.equal(candidates.length, 1);
});

test("normalizes invalid settings to safe defaults and bounds", () => {
  assert.deepEqual(normalizeReviewSettings({ intervalDays: Number.NaN, minWords: Number.POSITIVE_INFINITY }), { intervalDays: 7, minWords: 50 });
  assert.deepEqual(normalizeReviewSettings({ intervalDays: 0, minWords: 0 }), { intervalDays: 1, minWords: 1 });
  assert.deepEqual(normalizeReviewSettings({ intervalDays: 999, minWords: 2_000_000 }), { intervalDays: 365, minWords: 1_000_000 });
  const candidates = reviewCandidates([note()], {
    intervalDays: Number.NaN,
    minWords: Number.POSITIVE_INFINITY,
  }, now);
  assert.equal(candidates.length, 1);
  assert.equal(reviewCandidates([note()], { intervalDays: 0, minWords: 0 }, now).length, 1);
  assert.equal(reviewCandidates([note({ body: words(49) })], { intervalDays: 1, minWords: 0 }, now).length, 1);
  assert.equal(reviewCandidates([note()], { intervalDays: 999, minWords: 0 }, now).length, 0);
});
