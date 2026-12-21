// Redaction for Vast.ai pages (e-mail · money · API keys · tokens) · shared by backcheck.mjs
// Same REDACT_FN as track B's dashboard/capture.mjs (keep the two in step). Money inside [data-redact-keep]
// stays readable: backcheck.mjs marks the instance's own Billing row with it (README: start · end · amount).
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

export const expand = (p) => (p ? path.resolve(String(p).replace(/^~(?=$|[\\/])/, os.homedir())) : p);

/** Nearest folder above `p` that is a git work tree, or null. */
export function insideGitRepo(p) {
  let d = path.resolve(p);
  while (!fs.existsSync(d)) d = path.dirname(d);
  if (!fs.statSync(d).isDirectory()) d = path.dirname(d);
  const r = spawnSync("git", ["-C", d, "rev-parse", "--show-toplevel"], { encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : null;
}

/** Playwright: $PLAYWRIGHT_MODULE, else "playwright" / "@playwright/test" from `fromDir`'s node_modules (npm i). */
export async function loadPlaywright(fromDir = path.dirname(fileURLToPath(import.meta.url))) {
  const req = createRequire(path.join(fromDir, "noop.js"));
  const tries = process.env.PLAYWRIGHT_MODULE ? [path.resolve(process.env.PLAYWRIGHT_MODULE)] : [];
  for (const name of ["playwright", "@playwright/test"]) {
    try { tries.push(req.resolve(name)); } catch { /* not installed here */ }
  }
  for (const file of tries) {
    try {
      const m = await import(pathToFileURL(file).href);
      const pw = m.chromium ? m : m.default;
      if (pw?.chromium) return pw;
    } catch { /* next */ }
  }
  return null;
}

// Runs inside the page. Returns the number of overlays drawn.
export const REDACT_FN = ({ blur, extraSelectors }) => {
  const ID = "__shopsnap_redact__";
  document.getElementById(ID)?.remove();
  const layer = document.createElement("div");
  layer.id = ID;
  layer.setAttribute("aria-hidden", "true");
  layer.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483647;";
  const PATTERNS = [
    /[A-Z0-9._%+-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)*\.[A-Z]{2,}/gi,                                   // e-mail
    /(?:[-+]?\s?(?:US\s?)?[$€£¥฿]\s?-?\d[\d,]*(?:\.\d+)?(?:\s?\/\s?(?:hr|h|hour|day|mo|month|GB))?)/gi, // money
    /\b\d[\d,]*(?:\.\d+)?\s?(?:USD|credits?|THB|บาท)\b/gi,
    /\b(?:sk|pk|rk|api|key|token|secret|bearer|vast)[-_ :=]+[A-Za-z0-9._\-]{12,}/gi,           // key-like
    /\bssh-(?:rsa|ed25519|dss)\s+[A-Za-z0-9+\/=]{16,}[^\s]*/g,                                   // ssh public key
    /\b(?=[A-Za-z0-9_\-]*\d)(?=[A-Za-z0-9_\-]*[A-Za-z])[A-Za-z0-9_\-]{32,}\b/g,                   // long tokens / hex keys
  ];
  const LABEL = /\b(balance|credit|credits|billing|api[\s_-]?key|token|secret|password|e-?mail)\b/i;
  const rects = [];
  const vw = innerWidth, vh = innerHeight;
  const addRect = (r, padPx = 3) => {
    if (!r || r.width < 1 || r.height < 1) return;
    if (r.bottom < 0 || r.right < 0 || r.top > vh || r.left > vw) return;
    rects.push({ x: r.left - padPx, y: r.top - padPx, w: r.width + 2 * padPx, h: r.height + 2 * padPx });
  };
  const visible = (el) => {
    if (!el || el.closest?.(`#${ID}`)) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== "hidden" && cs.display !== "none" && cs.opacity !== "0";
  };

  // 1) text matches -> exact Range rects
  const roots = [document];
  const walkRoots = (root) => {
    const it = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
    for (let n = it.currentNode; n; n = it.nextNode()) if (n.shadowRoot) { roots.push(n.shadowRoot); walkRoots(n.shadowRoot); }
  };
  walkRoots(document);
  for (const root of roots) {
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let t = tw.nextNode(); t; t = tw.nextNode()) {
      const s = t.nodeValue;
      if (!s || s.trim().length < 3 || !visible(t.parentElement)) continue;
      if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(t.parentElement.tagName)) continue;
      // money inside [data-redact-keep] stays readable (backcheck.mjs: the instance's own charge in Billing)
      const keep = !!t.parentElement.closest("[data-redact-keep]");
      for (const [pi, re] of PATTERNS.entries()) {
        if (keep && (pi === 1 || pi === 2)) continue;
        re.lastIndex = 0;
        for (let m = re.exec(s); m; m = re.exec(s)) {
          if (!m[0].trim()) { re.lastIndex++; continue; }
          const rg = document.createRange();
          rg.setStart(t, m.index); rg.setEnd(t, m.index + m[0].length);
          for (const r of rg.getClientRects()) addRect(r);
        }
      }
      // value right after a sensitive label inside the same small element ("Balance: 12.30")
      const host = t.parentElement;
      if (LABEL.test(s) && host && (host.textContent || "").length < 80) {
        const sib = host.nextElementSibling;
        if (sib && visible(sib) && (sib.textContent || "").trim().length && (sib.textContent || "").length < 80) addRect(sib.getBoundingClientRect());
      }
    }
  }
  // 2) form fields: passwords, keys, e-mails, anything whose value looks secret
  for (const el of document.querySelectorAll("input, textarea")) {
    if (!visible(el)) continue;
    const meta = `${el.type} ${el.name} ${el.id} ${el.placeholder} ${el.getAttribute("aria-label") || ""} ${el.autocomplete}`;
    const v = el.value || "";
    const secret = el.type === "password" || el.type === "email" || LABEL.test(meta) ||
      PATTERNS.some((re) => { re.lastIndex = 0; return re.test(v); });
    if (secret && (v || el.type === "password")) addRect(el.getBoundingClientRect(), 2);
  }
  // 3) caller-supplied selectors (e.g. an account menu) and elements marked data-redact
  for (const sel of ["[data-redact]", ...(extraSelectors || [])]) {
    try { for (const el of document.querySelectorAll(sel)) if (visible(el)) addRect(el.getBoundingClientRect(), 2); } catch { /* bad selector */ }
  }

  for (const r of rects) {
    const d = document.createElement("div");
    d.style.cssText = `position:fixed;left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px;` +
      `backdrop-filter:blur(${blur}px);-webkit-backdrop-filter:blur(${blur}px);` +
      `background:rgba(128,128,128,.35);border-radius:4px;`;
    layer.appendChild(d);
  }
  document.documentElement.appendChild(layer);
  return rects.length;
};

// Hide (not answer) the cookie-consent box: no consent is given, it is only taken out of the picture.
export const HIDE_COOKIE_BANNER_JS = () => {
  for (const el of document.querySelectorAll('[class*="osano-cm-window"], [class*="osano-cm-dialog"]')) el.style.display = 'none';
  for (const el of document.querySelectorAll('body *')) {
    if (el.children.length || !/this website utilizes technologies such as cookies/i.test(el.textContent || '')) continue;
    let box = el;   // climb to the fixed/sticky box that holds the text
    while (box.parentElement && !['fixed', 'sticky'].includes(getComputedStyle(box).position)) box = box.parentElement;
    if (box !== document.body && box !== document.documentElement) box.style.display = 'none';
  }
};
