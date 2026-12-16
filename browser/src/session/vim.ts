import type { CommandId } from "shared";

export type VimAction =
  | { kind: "scroll"; x: number; y: number }
  | { kind: "scrollPages"; pages: number }
  | { kind: "scrollTo"; edge: "top" | "bottom" }
  | { kind: "command"; id: CommandId }
  | { kind: "findNext"; forward: boolean }
  | { kind: "insert" }
  | { kind: "hints"; newTab: boolean };

export type VimResult =
  | { kind: "action"; action: VimAction; count: number }
  | { kind: "pending" }
  | { kind: "pass" };

const command = (id: CommandId): VimAction => ({ kind: "command", id });

export const VIM_BINDINGS: Record<string, VimAction> = {
  j: { kind: "scroll", x: 0, y: 1 },
  k: { kind: "scroll", x: 0, y: -1 },
  h: { kind: "scroll", x: -1, y: 0 },
  l: { kind: "scroll", x: 1, y: 0 },
  d: { kind: "scrollPages", pages: 0.5 },
  u: { kind: "scrollPages", pages: -0.5 },
  gg: { kind: "scrollTo", edge: "top" },
  G: { kind: "scrollTo", edge: "bottom" },
  H: command("page.back"),
  L: command("page.forward"),
  J: command("tab.previous"),
  K: command("tab.next"),
  gT: command("tab.previous"),
  gt: command("tab.next"),
  r: command("page.reload"),
  x: command("tab.close"),
  t: command("tab.new"),
  o: command("url.edit"),
  b: command("bookmark.open"),
  yy: command("tab.copyLink"),
  "/": command("find"),
  n: { kind: "findNext", forward: true },
  N: { kind: "findNext", forward: false },
  i: { kind: "insert" },
  f: { kind: "hints", newTab: false },
  F: { kind: "hints", newTab: true },
};

export const VIM_SEQUENCE_TIMEOUT_MS = 1500;

export class VimKeys {
  private count = "";
  private sequence = "";
  private lastPressAt = 0;

  constructor(private readonly now: () => number = Date.now) {}

  get buffered(): string {
    return this.count + this.sequence;
  }

  reset() {
    this.count = "";
    this.sequence = "";
  }

  press(key: string): VimResult {
    const at = this.now();
    if (at - this.lastPressAt > VIM_SEQUENCE_TIMEOUT_MS) this.reset();
    this.lastPressAt = at;
    const result = this.continueWith(key);
    if (result.kind !== "pass" || !this.buffered) return result;
    this.reset();
    return this.continueWith(key);
  }

  private continueWith(key: string): VimResult {
    if (!this.sequence && (/^[1-9]$/.test(key) || (this.count && key === "0"))) {
      this.count += key;
      return { kind: "pending" };
    }
    const sequence = this.sequence + key;
    const action = VIM_BINDINGS[sequence];
    if (action) {
      const count = Number(this.count) || 1;
      this.reset();
      return { kind: "action", action, count };
    }
    if (Object.keys(VIM_BINDINGS).some((keys) => keys.startsWith(sequence))) {
      this.sequence = sequence;
      return { kind: "pending" };
    }
    return { kind: "pass" };
  }
}
