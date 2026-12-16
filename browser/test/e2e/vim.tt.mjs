import fs from "node:fs";
import path from "node:path";
import { test, expect } from "testingterm";
import { Screen, screenSocketPath } from "../../../pixel/packages/pixel/test/e2e/screen.mjs";
import { page, sandbox } from "./harness.mjs";

const LONG = page("long.html");
const HINTS = page("hints.html");

function vimSandbox() {
  const box = sandbox();
  const configDir = path.join(box.dir, "config");
  fs.mkdirSync(configDir);
  fs.writeFileSync(path.join(configDir, "settings.json"), JSON.stringify({ "keys.vim": "on" }));
  box.env.TERMINAL_BROWSER_CONFIG_DIR = configDir;
  return box;
}

test("with vim keys on, a person types into a focused field, leaves it with escape, then scrolls with j, G and gg", async ({ launch }) => {
  const box = vimSandbox();
  const screenSocket = screenSocketPath();
  const screen = new Screen(screenSocket);
  try {
    const term = box.open(launch, [LONG], { env: { PIXEL_SCREEN_SOCKET: screenSocket } });
    await expect(term).toHaveTitle(/^loaded /, { timeout: 60000 });
    await screen.waitForText("-- INSERT --");

    await term.type("j");
    await expect(term).toHaveTitle(/^input:j$/);

    await term.press("Escape");
    await screen.waitForGone("-- INSERT --");

    await term.type("j");
    await expect(term).toHaveTitle(/^scroll:60 /);

    await term.type("G");
    await expect(term).toHaveTitle(/^scroll:[1-9]\d{2,} /);

    await term.type("gg");
    await expect(term).toHaveTitle(/^scroll:0 /);

    await term.press("ctrl+q");
    await expect(term).toHaveExited({ code: 0 });
  } finally {
    screen.close();
    await box.cleanup();
    fs.rmSync(path.dirname(screenSocket), { recursive: true, force: true });
  }
});

test("with vim keys on, a person follows link hints to fill a field, open a link in the background and follow another", async ({ launch }) => {
  const box = vimSandbox();
  const screenSocket = screenSocketPath();
  const screen = new Screen(screenSocket);
  try {
    const term = box.open(launch, [HINTS], { env: { PIXEL_SCREEN_SOCKET: screenSocket } });
    await expect(term).toHaveTitle(/^hints$/, { timeout: 60000 });

    await term.type("f");
    await screen.waitForText("-- HINTS --");
    await term.type("a");
    await screen.waitForText("-- INSERT --");
    await term.type("x");
    await expect(term).toHaveTitle(/^input:x$/);
    await term.press("Escape");
    await screen.waitForGone("-- INSERT --");

    await term.type("F");
    await screen.waitForText("-- HINTS: new tab --");
    await term.type("d");
    await screen.waitForGone("-- HINTS");
    await screen.waitForText("second");
    await expect(term).toHaveTitle(/^input:x$/);

    await term.type("f");
    await term.type("s");
    await expect(term).toHaveTitle(/^first$/);

    await term.press("ctrl+q");
    await expect(term).toHaveExited({ code: 0 });
  } finally {
    screen.close();
    await box.cleanup();
    fs.rmSync(path.dirname(screenSocket), { recursive: true, force: true });
  }
});
