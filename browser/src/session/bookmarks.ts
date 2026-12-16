import fs from "node:fs";
import path from "node:path";

import { addressOf, namedMatch, recentKey, typedAddress, words } from "./recent-urls";

const BOOKMARK_WORDS = ["bookmarks", "bookmark", "favorites", "favourites", "saved pages"];

export function bookmarksListMatch(query: string): "exact" | "partial" | null {
  return namedMatch(BOOKMARK_WORDS, query);
}

export interface Bookmark {
  url: string;
  title: string;
  favicon: string | null;
  addedAt: number;
}

const MAX_SHOWN = 3;

function matchesWords(query: string, bookmark: Bookmark): boolean {
  const tokens = words(query);
  if (tokens.length === 0) return false;
  const haystack = [...words(bookmark.title), ...words(bookmark.url)];
  return tokens.every((token) => haystack.some((word) => word.startsWith(token)));
}

function startsWithAddress(typed: string, bookmark: Bookmark): boolean {
  let url: URL;
  try {
    url = new URL(bookmark.url);
  } catch {
    return false;
  }
  const { host, rest } = addressOf(url);
  return `${host}${rest}`.startsWith(typed);
}

export function rankBookmarks(bookmarks: Iterable<Bookmark>, query: string): Bookmark[] {
  const typed = typedAddress(query);
  if (!typed) return [];
  const byAddress: Bookmark[] = [];
  const byWords: Bookmark[] = [];
  for (const bookmark of bookmarks) {
    if (startsWithAddress(typed, bookmark)) byAddress.push(bookmark);
    else if (typed.length >= 2 && matchesWords(typed, bookmark)) byWords.push(bookmark);
  }
  const newestFirst = (a: Bookmark, b: Bookmark) => b.addedAt - a.addedAt;
  return [...byAddress.sort(newestFirst), ...byWords.sort(newestFirst)].slice(0, MAX_SHOWN);
}

export class Bookmarks {
  private entries = new Map<string, Bookmark>();

  constructor(private readonly file: string | null) {
    if (file) this.load(file);
  }

  get size(): number {
    return this.entries.size;
  }

  has(url: string): boolean {
    const key = recentKey(url);
    return key !== null && this.entries.has(key);
  }

  newestFirst(): Bookmark[] {
    return [...this.entries.values()].reverse();
  }

  toggle(url: string, title: string, favicon: string | null, now = Date.now()): "added" | "removed" | null {
    const key = recentKey(url);
    if (!key) return null;
    if (this.entries.delete(key)) {
      this.save();
      return "removed";
    }
    this.entries.set(key, { url: key, title, favicon, addedAt: now });
    this.save();
    return "added";
  }

  remove(url: string) {
    const key = recentKey(url);
    if (key && this.entries.delete(key)) this.save();
  }

  describe(url: string, title: string, favicon: string | null) {
    const key = recentKey(url);
    const entry = key ? this.entries.get(key) : undefined;
    if (!entry) return;
    const nextFavicon = favicon ?? entry.favicon;
    if (entry.title === title && entry.favicon === nextFavicon) return;
    entry.title = title || entry.title;
    entry.favicon = nextFavicon;
    this.save();
  }

  match(query: string): Bookmark[] {
    return rankBookmarks(this.entries.values(), query).map((bookmark) => ({
      ...bookmark,
      favicon: bookmark.favicon && fs.existsSync(bookmark.favicon) ? bookmark.favicon : null,
    }));
  }

  private save() {
    if (!this.file) return;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 });
      const partial = `${this.file}.${process.pid}.tmp`;
      fs.writeFileSync(partial, JSON.stringify([...this.entries.values()], null, 2), { mode: 0o600 });
      fs.renameSync(partial, this.file);
    } catch {}
  }

  private load(file: string) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch {
      return;
    }
    if (!Array.isArray(parsed)) return;
    const valid = parsed.filter(
      (entry): entry is Bookmark =>
        entry &&
        typeof entry.url === "string" &&
        typeof entry.title === "string" &&
        (entry.favicon === null || typeof entry.favicon === "string") &&
        Number.isFinite(entry.addedAt),
    );
    valid.sort((a, b) => a.addedAt - b.addedAt);
    for (const entry of valid) this.entries.set(entry.url, entry);
  }
}

const stores = new Map<string, Bookmarks>();

export function bookmarksAt(dir: string | null): Bookmarks {
  if (!dir) return new Bookmarks(null);
  const file = path.join(dir, "bookmarks.json");
  let store = stores.get(file);
  if (!store) {
    store = new Bookmarks(file);
    stores.set(file, store);
  }
  return store;
}
