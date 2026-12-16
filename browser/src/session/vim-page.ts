import type { WebViewHandle } from "@zenbu-labs/pixel";

export const VIM_WORLD_ID = 1014;
export const VIM_WORLD = "terminal-browser-vim";
const VIM_FOCUS_BINDING = "__terminalBrowserVimFocus";
const SCROLL_STEP_PX = 60;

const PAGE_HELPERS = `
const deepActiveElement = () => {
  let element = document.activeElement;
  while (element && element.shadowRoot && element.shadowRoot.activeElement) element = element.shadowRoot.activeElement;
  return element;
};
const NON_TEXT_INPUTS = new Set(["button", "checkbox", "color", "file", "hidden", "image", "radio", "range", "reset", "submit"]);
const isEditable = (element) => {
  if (!element || element === document.body || element === document.documentElement) return false;
  if (element.isContentEditable) return true;
  const tag = element.tagName;
  if (tag === "INPUT") return !NON_TEXT_INPUTS.has((element.getAttribute("type") || "text").toLowerCase());
  return tag === "TEXTAREA" || tag === "SELECT" || tag === "IFRAME" || tag === "EMBED" || tag === "OBJECT";
};
`;

export const VIM_FOCUS_WATCHER = `(() => {
${PAGE_HELPERS}
  let reported = null;
  const report = () => setTimeout(() => {
    const editable = isEditable(deepActiveElement());
    if (editable === reported || typeof window.${VIM_FOCUS_BINDING} !== "function") return;
    reported = editable;
    window.${VIM_FOCUS_BINDING}(editable ? "1" : "0");
  }, 0);
  document.addEventListener("focusin", report, true);
  document.addEventListener("focusout", report, true);
  window.addEventListener("focus", report);
  window.addEventListener("blur", report);
  window.addEventListener("pageshow", report);
  document.addEventListener("mousedown", (event) => { window.__vimClicked = event.target; }, true);
})();`;

const EDITABLE_NOW = `(() => {
${PAGE_HELPERS}
  return isEditable(deepActiveElement());
})()`;

const BLUR_ACTIVE = `(() => {
  const element = document.activeElement;
  if (element && element !== document.body) element.blur();
})()`;

export type ScrollRequest =
  | { kind: "by"; x: number; y: number }
  | { kind: "pages"; pages: number }
  | { kind: "edge"; edge: "top" | "bottom" };

const SCROLL = `((request) => {
  const root = document.scrollingElement || document.documentElement;
  const axis = request.kind === "by" && request.y === 0 ? "x" : "y";
  const room = (element) =>
    axis === "y" ? element.scrollHeight - element.clientHeight : element.scrollWidth - element.clientWidth;
  const scrollable = (element) => {
    if (room(element) <= 1) return false;
    if (element === root) return true;
    const overflow = getComputedStyle(element)[axis === "y" ? "overflowY" : "overflowX"];
    return overflow === "auto" || overflow === "scroll" || overflow === "overlay";
  };
  const visibleArea = (element) => {
    const rect = element.getBoundingClientRect();
    const width = Math.min(rect.right, innerWidth) - Math.max(rect.left, 0);
    const height = Math.min(rect.bottom, innerHeight) - Math.max(rect.top, 0);
    return width > 0 && height > 0 ? width * height : 0;
  };
  const fromClicked = () => {
    for (let element = window.__vimClicked; element instanceof Element; element = element.parentElement) {
      if (element.isConnected && scrollable(element)) return element;
    }
    return null;
  };
  const largest = () => {
    let best = null;
    let bestArea = 0;
    for (const element of document.querySelectorAll("*")) {
      if (!scrollable(element)) continue;
      const area = visibleArea(element);
      if (area > bestArea) {
        best = element;
        bestArea = area;
      }
    }
    return best;
  };
  const target = fromClicked() || (scrollable(root) ? root : null) || largest() || root;
  const viewHeight = target === root ? innerHeight : target.clientHeight;
  if (request.kind === "edge") {
    target.scrollTo({ top: request.edge === "top" ? 0 : target.scrollHeight, behavior: "instant" });
  } else if (request.kind === "pages") {
    target.scrollBy({ top: request.pages * viewHeight, behavior: "instant" });
  } else {
    target.scrollBy({ left: request.x, top: request.y, behavior: "instant" });
  }
})`;

function runInVimWorld(handle: WebViewHandle, code: string): Promise<unknown> {
  return handle.webContents.executeJavaScriptInIsolatedWorld(VIM_WORLD_ID, [{ code }]);
}

export function scrollPage(handle: WebViewHandle, request: ScrollRequest): void {
  const scaled =
    request.kind === "by"
      ? { ...request, x: request.x * SCROLL_STEP_PX, y: request.y * SCROLL_STEP_PX }
      : request;
  void runInVimWorld(handle, `${SCROLL}(${JSON.stringify(scaled)})`).catch(() => {});
}

export function blurPageFocus(handle: WebViewHandle): void {
  void runInVimWorld(handle, BLUR_ACTIVE).catch(() => {});
}

export class VimFocus {
  private listening = false;
  private readonly onMessage = (_event: unknown, method: string, params: unknown) => {
    if (method !== "Runtime.bindingCalled") return;
    const call = params as { name: string; payload: string };
    if (call.name === VIM_FOCUS_BINDING) this.hooks.changed(call.payload === "1");
  };

  constructor(
    private readonly view: WebViewHandle,
    private readonly hooks: { changed(editable: boolean): void },
  ) {}

  async enable(): Promise<void> {
    if (this.listening) return;
    this.listening = true;
    await this.view.cdp("Runtime.addBinding", { name: VIM_FOCUS_BINDING, executionContextName: VIM_WORLD });
    this.view.webContents.debugger.on("message", this.onMessage);
    const editable = await runInVimWorld(this.view, EDITABLE_NOW).catch(() => false);
    this.hooks.changed(editable === true);
  }

  dispose(): void {
    if (!this.listening) return;
    this.listening = false;
    try {
      this.view.webContents.debugger.removeListener("message", this.onMessage);
    } catch {}
  }
}

export const HINT_ALPHABET = "asdfghjkl";

const CLICKABLE = [
  "a[href]",
  "button",
  "input:not([type=hidden])",
  "textarea",
  "select",
  "summary",
  "label[for]",
  "[contenteditable]:not([contenteditable=false])",
  "[onclick]",
  "[tabindex]:not([tabindex='-1'])",
  ...["button", "link", "checkbox", "radio", "tab", "menuitem", "option", "switch", "treeitem"].map(
    (role) => `[role=${role}]`,
  ),
].join(",");

const HINTS = `((request) => {
  const state = window.__vimHints;
  const clear = () => {
    if (state) state.host.remove();
    window.__vimHints = null;
  };
  if (request.kind === "clear") return clear();
  if (request.kind === "show") {
    clear();
    const selector = ${JSON.stringify(CLICKABLE)};
    const found = [];
    const visit = (root) => {
      for (const element of root.querySelectorAll("*")) {
        if (element.shadowRoot) visit(element.shadowRoot);
        if (!element.matches(selector)) continue;
        if (element.disabled || element.getAttribute("aria-hidden") === "true") continue;
        const rect = [...element.getClientRects()].find((box) => box.width > 2 && box.height > 2);
        if (!rect || rect.bottom <= 0 || rect.right <= 0 || rect.top >= innerHeight || rect.left >= innerWidth) continue;
        const style = getComputedStyle(element);
        if (style.visibility === "hidden" || Number(style.opacity) === 0) continue;
        const x = Math.min(Math.max(rect.left + Math.min(rect.width / 2, 8), 0), innerWidth - 1);
        const y = Math.min(Math.max(rect.top + rect.height / 2, 0), innerHeight - 1);
        const hit = element.getRootNode().elementFromPoint?.(x, y);
        if (hit && hit !== element && !element.contains(hit) && !hit.contains(element)) continue;
        if (found.some((entry) => entry.element.matches("a, button") && entry.element.contains(element))) continue;
        found.push({ element, rect });
      }
    };
    visit(document);
    if (found.length === 0) return 0;
    const alphabet = request.alphabet;
    let length = 1;
    while (alphabet.length ** length < found.length) length++;
    const labelFor = (index) => {
      let label = "";
      for (let at = 0; at < length; at++) {
        label = alphabet[index % alphabet.length] + label;
        index = Math.floor(index / alphabet.length);
      }
      return label;
    };
    const host = document.createElement("div");
    host.style.cssText = "all: initial; position: fixed; inset: 0; pointer-events: none; z-index: 2147483647;";
    const shadow = host.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = \`
      span { position: fixed; padding: 1px 3px; font: bold 12px/1.2 ui-monospace, monospace; text-transform: uppercase;
        color: #302505; background: linear-gradient(#fff785, #ffc542); border: 1px solid #c38a22; border-radius: 3px;
        box-shadow: 0 2px 6px rgba(0, 0, 0, 0.3); }
      b { color: #d4ac3a; }
    \`;
    shadow.append(style);
    const entries = found.map((entry, index) => {
      const node = document.createElement("span");
      node.style.left = Math.max(entry.rect.left, 0) + "px";
      node.style.top = Math.max(entry.rect.top, 0) + "px";
      node.textContent = labelFor(index);
      shadow.append(node);
      return { label: labelFor(index), element: entry.element, node };
    });
    document.documentElement.append(host);
    window.__vimHints = { host, entries, typed: "" };
    return entries.length;
  }
  if (!state || !state.host.isConnected) {
    clear();
    return { kind: "gone" };
  }
  const typed = request.kind === "back" ? state.typed.slice(0, -1) : state.typed + request.key;
  const matching = state.entries.filter((entry) => entry.label.startsWith(typed));
  if (matching.length === 0) return { kind: "waiting" };
  state.typed = typed;
  for (const entry of state.entries) {
    const shown = entry.label.startsWith(typed);
    entry.node.style.display = shown ? "" : "none";
    if (shown) {
      entry.node.textContent = "";
      const done = document.createElement("b");
      done.textContent = typed;
      entry.node.append(done, entry.label.slice(typed.length));
    }
  }
  const chosen = matching.length === 1 && matching[0].label === typed ? matching[0].element : null;
  if (!chosen) return { kind: "waiting" };
  clear();
  window.__vimClicked = chosen;
  const link = chosen.closest("a[href]");
  if (request.newTab && link) return { kind: "open", url: link.href };
  const textual =
    chosen.isContentEditable ||
    chosen.tagName === "TEXTAREA" ||
    (chosen.tagName === "INPUT" && !["button", "checkbox", "color", "file", "image", "radio", "range", "reset", "submit"].includes(chosen.type));
  if (textual || chosen.tagName === "SELECT") {
    chosen.focus();
    return { kind: "done" };
  }
  const box = chosen.getBoundingClientRect();
  const at = { bubbles: true, cancelable: true, composed: true, view: window, button: 0,
    clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 };
  const fire = (type) => chosen.dispatchEvent(type.startsWith("pointer") ? new PointerEvent(type, { ...at, pointerType: "mouse", isPrimary: true }) : new MouseEvent(type, at));
  for (const type of ["pointerover", "mouseover", "pointerdown", "mousedown"]) fire(type);
  if (typeof chosen.focus === "function") chosen.focus({ preventScroll: true });
  for (const type of ["pointerup", "mouseup"]) fire(type);
  chosen.click();
  return { kind: "done" };
})`;

export type HintStep = { kind: "gone" } | { kind: "waiting" } | { kind: "done" } | { kind: "open"; url: string };

function runHints(handle: WebViewHandle, request: Record<string, unknown>): Promise<unknown> {
  return handle.webContents.executeJavaScriptInIsolatedWorld(
    VIM_WORLD_ID,
    [{ code: `${HINTS}(${JSON.stringify(request)})` }],
    true,
  );
}

export async function showHints(handle: WebViewHandle): Promise<number> {
  return (await runHints(handle, { kind: "show", alphabet: HINT_ALPHABET })) as number;
}

export async function typeHint(handle: WebViewHandle, key: string, newTab: boolean): Promise<HintStep> {
  return (await runHints(handle, { kind: "type", key, newTab })) as HintStep;
}

export async function eraseHint(handle: WebViewHandle): Promise<HintStep> {
  return (await runHints(handle, { kind: "back" })) as HintStep;
}

export function clearHints(handle: WebViewHandle): void {
  void runHints(handle, { kind: "clear" }).catch(() => {});
}
