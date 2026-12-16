import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test, expect } from "testingterm";
import { Screen, screenSocketPath } from "../../../pixel/packages/pixel/test/e2e/screen.mjs";
import { MAC, page, sandbox, until } from "./harness.mjs";

const FIRST = page("first.html");
const BOOKMARK_KEY = MAC ? "cmd+d" : "ctrl+d";
const PALETTE_KEY = MAC ? "cmd+p" : "ctrl+k";

function savedBookmarks(dir) {
  const found = fs
    .readdirSync(dir, { recursive: true })
    .map((name) => path.join(dir, name))
    .find((file) => path.basename(file) === "bookmarks.json");
  return found ? JSON.parse(fs.readFileSync(found, "utf8")) : null;
}

test("a person bookmarks a page, finds it from a new tab and in the bookmarks list, then removes it", async ({ launch }) => {
  const box = sandbox();
  const screenSocket = screenSocketPath();
  const screen = new Screen(screenSocket);
  try {
    const term = box.open(launch, [FIRST], { env: { PIXEL_SCREEN_SOCKET: screenSocket } });
    await expect(term).toHaveTitle(/^first$/, { timeout: 60000 });

    await term.press(BOOKMARK_KEY);
    await screen.waitForText("Bookmarked");
    const saved = await until(() => savedBookmarks(box.dir)?.length === 1 && savedBookmarks(box.dir), "bookmarks.json");
    assert.match(saved[0].url, /first\.html$/);

    await term.press("ctrl+t");
    await term.type("first");
    await screen.node("bookmark");
    await term.press("Escape");

    await term.press(PALETTE_KEY);
    await term.type("Bookmarks");
    await term.press("Enter");
    await screen.waitForText("esc to go back");
    await term.press("Escape");
    await screen.waitForGone("esc to go back");

    await term.press(BOOKMARK_KEY);
    await screen.waitForText("Removed bookmark");
    await until(() => savedBookmarks(box.dir)?.length === 0, "an empty bookmarks.json");

    await term.press("ctrl+q");
    await expect(term).toHaveExited({ code: 0 });
  } finally {
    screen.close();
    await box.cleanup();
    fs.rmSync(path.dirname(screenSocket), { recursive: true, force: true });
  }
});
