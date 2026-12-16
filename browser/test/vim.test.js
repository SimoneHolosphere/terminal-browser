const assert = require("node:assert/strict");
const { test } = require("node:test");

const { VimKeys, VIM_SEQUENCE_TIMEOUT_MS } = require("../dist/session/vim.js");

function keys() {
  let now = 0;
  const vim = new VimKeys(() => now);
  return {
    vim,
    press: (...typed) => typed.map((key) => vim.press(key)),
    wait: (ms) => {
      now += ms;
    },
  };
}

test("a single key runs its action at once", () => {
  const { press } = keys();
  const [result] = press("j");
  assert.deepEqual(result, { kind: "action", action: { kind: "scroll", x: 0, y: 1 }, count: 1 });
});

test("gg waits for its second key, then goes to the top", () => {
  const { vim, press } = keys();
  const [first, second] = press("g", "g");
  assert.equal(first.kind, "pending");
  assert.equal(vim.buffered, "");
  assert.deepEqual(second.action, { kind: "scrollTo", edge: "top" });
});

test("gt and gT switch tabs, and shifted keys keep their case", () => {
  const { press } = keys();
  assert.deepEqual(press("g", "t")[1].action, { kind: "command", id: "tab.next" });
  assert.deepEqual(press("g", "T")[1].action, { kind: "command", id: "tab.previous" });
  assert.deepEqual(press("G")[0].action, { kind: "scrollTo", edge: "bottom" });
});

test("a count multiplies the next action", () => {
  const { vim, press } = keys();
  press("1", "2");
  assert.equal(vim.buffered, "12");
  const [result] = press("j");
  assert.equal(result.count, 12);
  assert.equal(vim.buffered, "");
});

test("zero alone is not a count", () => {
  const { press } = keys();
  assert.equal(press("0")[0].kind, "pass");
});

test("an unbound key passes through to the page", () => {
  const { press } = keys();
  assert.equal(press("z")[0].kind, "pass");
});

test("a key that breaks a sequence starts a new one", () => {
  const { vim, press } = keys();
  const [, result] = press("g", "j");
  assert.deepEqual(result.action, { kind: "scroll", x: 0, y: 1 });
  assert.equal(vim.buffered, "");
});

test("an unbound key after a count drops the count and passes", () => {
  const { vim, press } = keys();
  const [, result] = press("3", "z");
  assert.equal(result.kind, "pass");
  assert.equal(vim.buffered, "");
});

test("a sequence left too long is forgotten", () => {
  const { press, wait } = keys();
  press("g");
  wait(VIM_SEQUENCE_TIMEOUT_MS + 1);
  assert.equal(press("g")[0].kind, "pending");
});

test("yy copies the link", () => {
  const { press } = keys();
  assert.deepEqual(press("y", "y")[1].action, { kind: "command", id: "tab.copyLink" });
});

test("f and F start link hints, F for a new tab", () => {
  const { press } = keys();
  assert.deepEqual(press("f")[0].action, { kind: "hints", newTab: false });
  assert.deepEqual(press("F")[0].action, { kind: "hints", newTab: true });
});
