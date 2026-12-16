const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");

const { Bookmarks, bookmarksListMatch, rankBookmarks } = require("../dist/session/bookmarks.js");

function bookmark(url, { title = "", addedAt = 0 } = {}) {
  return { url, title, favicon: null, addedAt };
}

const urls = (matches) => matches.map((match) => match.url);

test("toggling adds a page and toggling again removes it", () => {
  const store = new Bookmarks(null);
  assert.equal(store.toggle("https://github.com/", "GitHub", null, 1), "added");
  assert.equal(store.has("https://github.com/"), true);
  assert.equal(store.toggle("https://github.com/", "GitHub", null, 2), "removed");
  assert.equal(store.has("https://github.com/"), false);
  assert.equal(store.size, 0);
});

test("internal pages cannot be bookmarked", () => {
  const store = new Bookmarks(null);
  assert.equal(store.toggle("terminal-browser://history", "History", null), null);
  assert.equal(store.size, 0);
});

test("a page is the same bookmark with or without a plain fragment", () => {
  const store = new Bookmarks(null);
  store.toggle("https://a.com/doc#intro", "Doc", null);
  assert.equal(store.has("https://a.com/doc"), true);
  assert.equal(store.toggle("https://a.com/doc#usage", "Doc", null), "removed");
});

test("newest bookmarks come first", () => {
  const store = new Bookmarks(null);
  store.toggle("https://a.com/", "A", null, 1);
  store.toggle("https://b.com/", "B", null, 2);
  assert.deepEqual(urls(store.newestFirst()), ["https://b.com/", "https://a.com/"]);
});

test("bookmarks match by address and by title words", () => {
  const entries = [
    bookmark("https://github.com/SimoneHolosphere/terminal-browser", { title: "terminal-browser fork", addedAt: 1 }),
    bookmark("https://docs.rs/tokio", { title: "Tokio docs", addedAt: 2 }),
  ];
  assert.deepEqual(urls(rankBookmarks(entries, "gith")), ["https://github.com/SimoneHolosphere/terminal-browser"]);
  assert.deepEqual(urls(rankBookmarks(entries, "https://www.github.com/simone")), [
    "https://github.com/SimoneHolosphere/terminal-browser",
  ]);
  assert.deepEqual(urls(rankBookmarks(entries, "tokio")), ["https://docs.rs/tokio"]);
  assert.deepEqual(urls(rankBookmarks(entries, "terminal fork")), ["https://github.com/SimoneHolosphere/terminal-browser"]);
  assert.deepEqual(rankBookmarks(entries, "erminal"), []);
  assert.deepEqual(rankBookmarks(entries, "  "), []);
});

test("address matches rank above title matches, then newest first, at most three", () => {
  const entries = [
    bookmark("https://rust-lang.org/", { addedAt: 1 }),
    bookmark("https://blog.com/a", { title: "Rust tips", addedAt: 5 }),
    bookmark("https://rustup.rs/", { addedAt: 2 }),
    bookmark("https://rust.docs.com/", { addedAt: 3 }),
  ];
  assert.deepEqual(urls(rankBookmarks(entries, "rust")), [
    "https://rust.docs.com/",
    "https://rustup.rs/",
    "https://rust-lang.org/",
  ]);
});

test("a title change is saved, an empty title keeps the old one", () => {
  const store = new Bookmarks(null);
  store.toggle("https://a.com/", "Old", null);
  store.describe("https://a.com/", "New", "/tmp/icon.png");
  assert.deepEqual(store.newestFirst()[0], { url: "https://a.com/", title: "New", favicon: "/tmp/icon.png", addedAt: store.newestFirst()[0].addedAt });
  store.describe("https://a.com/", "", null);
  assert.equal(store.newestFirst()[0].title, "New");
});

test("bookmarks save to disk at once and reload", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bookmarks-"));
  const file = path.join(dir, "bookmarks.json");
  const store = new Bookmarks(file);
  store.toggle("https://a.com/", "A", null, 1);
  store.toggle("https://b.com/", "B", null, 2);
  const reloaded = new Bookmarks(file);
  assert.deepEqual(urls(reloaded.newestFirst()), ["https://b.com/", "https://a.com/"]);
  reloaded.remove("https://b.com/");
  assert.deepEqual(urls(new Bookmarks(file).newestFirst()), ["https://a.com/"]);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("a broken bookmarks file loads as empty", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bookmarks-"));
  const file = path.join(dir, "bookmarks.json");
  fs.writeFileSync(file, "{not json");
  assert.equal(new Bookmarks(file).size, 0);
  fs.writeFileSync(file, JSON.stringify([{ url: "https://a.com/" }, bookmark("https://b.com/", { addedAt: 1 })]));
  assert.deepEqual(urls(new Bookmarks(file).newestFirst()), ["https://b.com/"]);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("typing bookmarks, or the start of it, offers the bookmarks list", () => {
  assert.equal(bookmarksListMatch("Bookmarks"), "exact");
  assert.equal(bookmarksListMatch("favourites"), "exact");
  assert.equal(bookmarksListMatch("book"), "partial");
  assert.equal(bookmarksListMatch("bo"), null);
  assert.equal(bookmarksListMatch("github"), null);
});
