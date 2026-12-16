# Plan: bookmarks and vim navigation for terminal-browser

Fork: github.com/SimoneHolosphere/terminal-browser, clone at ~/Documents/Projects/terminal-browser.
Upstream: zenbu-labs/terminal-browser. Upstream PRs need human-written descriptions.

## How it works today (what we build on)

- **Every key reaches `Session.handleKey` first** (browser/src/session/session.tsx:1017).
  - Returning `true` consumes the key. Otherwise pixel forwards it to the page (pixel/packages/pixel/src/web/input.ts `key()`, through `sendInputEvent`).
  - A vim layer goes here, before `keymap.match`.
- **Commands** live in a central table, `COMMANDS` (shared/src/config/commands.ts:13), and are matched by `Keymap` (shared/src/config/keys.ts:117).
  - Only single chords are supported: no sequences, no modes.
  - Users override them in `~/.config/terminal-browser/shortcuts.json`.
- **Existing actions:**
  - back/forward/reload/find/zoom: on `WebViewHandle`.
  - Tabs: `activateAdjacentTab(±1)`, `tabs.create(url)`.
  - Copy URL: `root.setClipboard`.
  - URL bar and new tab: `openUrlEdit`, `openNewTabModal`.
- **Missing pieces:**
  - No scroll API; only wheel input exists.
  - No way to tell whether a text field in the page has focus.
- **Page scripts:** there is one per-tab preload, `reactGrabPreloadPath()` (browser/src/grab/grab.ts:85). CDP bindings already carry page→main messages.
- **Recent URLs:** stored by `RecentUrls` (browser/src/session/recent-urls.ts) in `<session.storagePath>/recent-urls.json`. It is merged into new-tab results in `newTabResults` (session.tsx:1659). Bookmarks should copy this pattern.

## Part 1: Bookmarks (smaller, ship first)

1. `browser/src/session/bookmarks.ts`: a `Bookmarks` store (`{url, title, addedAt}[]`, kept in `bookmarks.json` next to `recent-urls.json`, atomic write). Modelled on `RecentUrls`.
2. Commands in `COMMANDS`:
   - `bookmark.toggle`: add or remove the current tab. Default `ctrl+d`.
   - `bookmark.open`: opens the new-tab modal filtered to bookmarks.
3. New-tab and URL-bar results: bookmark matches rank above history in `newTabResults`, with a marker glyph.
4. Optional: a "Bookmarks" entry in the command palette, and a way to import from the brow6el `~/.brow6el/bookmarks` file (a one-off script, not app code).
5. Tests: `browser/test/bookmarks.test.js`, modelled on `recent-urls.test.js`.

## Part 2: Vim mode

Off by default, behind a setting (`keys.vim`), so it can go upstream without changing the default behaviour.

1. **Modes:**
   - normal: keys go to vim commands, unknown keys go to the page.
   - insert: everything goes to the page.
   - hints: typed letters pick a link.
   - Show the mode in the chrome (e.g. tab strip or status corner).
2. **Automatic insert mode:** add focusin/focusout reporting to the per-tab preload (or a CDP binding). Focusing an editable element switches to insert mode, and `Esc` returns to normal and blurs the element.
3. **Key sequences:** a small pending-keys buffer with a timeout, for `gg`, `yy`, `gt`/`gT`, and counts like `5j` if cheap. It is kept separate from `Keymap`, so the chord code stays untouched.
4. **Scrolling:** add `scrollBy(dx, dy)`, `scrollTo(top|bottom)` and `scrollPage(±0.5)` to the webview handle, using `executeJavaScript` on the scrolling element. Synthetic wheel events are the fallback for sites that scroll inner elements.
5. **Command map (first slice):**
   - `j`/`k`/`h`/`l` scroll.
   - `d`/`u` scroll half a page.
   - `gg`/`G` go to top/bottom.
   - `H`/`L` go back/forward.
   - `J`/`K` (and `gT`/`gt`) switch to the previous/next tab.
   - `r` reloads.
   - `x` closes the tab.
   - `t` opens a new tab.
   - `o` opens the URL bar.
   - `/` finds; `n`/`N` go to the next/previous match.
   - `yy` copies the URL.
   - `b` opens bookmarks (ties into Part 1).
   - `i` enters insert mode.
6. **Link hints (`f` / `F`), second slice:**
   - Injected script collects clickable elements visible in the viewport.
   - It draws labels in the page (simplest; the page's own CSS can't reach a shadow-DOM overlay).
   - Typed letters narrow the choice. The script then clicks, or opens in a new tab via `tabs.create(href)`.
   - Fallback when a page blocks injection: show nothing and toast "hints unavailable".
7. **Tests:**
   - Unit: the sequence buffer and mode transitions.
   - E2E: `testingterm` `.tt.mjs` files (e.g. `j` on `pages/long.html` scrolls, `f` plus a label clicks).

## Order of work

1. Bookmarks store, commands and new-tab results. Then use it daily.
2. Vim: the mode switch, insert-mode detection and the scroll API. This is the hardest part to get right on real sites.
3. Vim command map and sequences.
4. Link hints.
5. Upstream: open an issue/discussion first (reference #438 for the shortcuts). Send bookmarks and vim as separate PRs.

## Decisions

- **`ctrl+d` toggles a bookmark.** No existing command in `COMMANDS` uses it.
- **Vim keys apply only when the page has focus.** When the URL bar, the find bar, a modal or other chrome has focus, keys behave as they do today. Global chords such as `ctrl+t` work in every mode.
- **Link hints use home-row letters** (`asdfghjkl`), as Vimium does.
