import assert from "node:assert/strict";
import { test } from "node:test";

import { moveVisibleEntry, sortEntries } from "../static/queue.mjs";

function entry(name, lastModified = 0) {
  return { file: { name, lastModified } };
}

function names(entries) {
  return entries.map(item => item.file.name);
}

test("name sorting compares digit groups numerically", () => {
  const entries = ["scan10.JPG", "scan2.png", "scan1.pdf"].map(name => entry(name));
  sortEntries(entries, "name");
  assert.deepEqual(names(entries), ["scan1.pdf", "scan2.png", "scan10.JPG"]);
});

test("time sorting breaks ties by natural filename order", () => {
  const entries = [entry("scan10.jpg", 200), entry("scan2.jpg", 200), entry("old.pdf", 100)];
  sortEntries(entries, "time");
  assert.deepEqual(names(entries), ["old.pdf", "scan2.jpg", "scan10.jpg"]);
});

test("first-number sorting uses the first group and places unnumbered files last", () => {
  const entries = ["scan3-1.jpg", "cover.pdf", "scan2-10.png", "scan2-2.png"].map(name => entry(name));
  sortEntries(entries, "first-number");
  assert.deepEqual(names(entries), ["scan2-2.png", "scan2-10.png", "scan3-1.jpg", "cover.pdf"]);
});

test("parenthesized sorting ignores digits outside parentheses", () => {
  const entries = ["scan2 (10).png", "scan10 (2).jpg", "scan1.pdf"].map(name => entry(name));
  sortEntries(entries, "parenthesized-number");
  assert.deepEqual(names(entries), ["scan10 (2).jpg", "scan2 (10).png", "scan1.pdf"]);
});

test("moving to a visible position preserves the slots of filtered files", () => {
  const [first, hidden, middle, last] = ["a.jpg", "old.jpg", "b.png", "c.pdf"].map(name => entry(name));
  const entries = [first, hidden, middle, last];
  assert.equal(moveVisibleEntry(entries, [first, middle, last], 2, 0), true);
  assert.deepEqual(entries, [last, hidden, first, middle]);
  assert.equal(moveVisibleEntry(entries, [last, first, middle], 0, 2), true);
  assert.deepEqual(entries, [first, hidden, middle, last]);
});

test("invalid or unchanged positions leave the queue intact", () => {
  const first = entry("same.jpg");
  const second = entry("same.jpg");
  const entries = [first, second];
  for (const [from, to] of [[-1, 0], [0, 2], [0, 0], [0, NaN]]) {
    assert.equal(moveVisibleEntry(entries, entries, from, to), false);
  }
  assert.equal(entries[0], first);
  assert.equal(moveVisibleEntry(entries, entries, 1, 0), true);
  assert.equal(entries[0], second);
});
