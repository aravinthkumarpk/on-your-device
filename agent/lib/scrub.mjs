// Query scrubber for web search. Removes things that identify you before a
// search query leaves the Mac. Pure functions, unit tested in test/scrub.test.mjs.

const PATTERNS = [
  ["email", /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g],
  ["url-with-credentials", /\b[a-z][a-z0-9+.-]*:\/\/[^\s/@]+:[^\s/@]+@\S+/gi],
  ["token", /\b(?:sk|pk|ghp|gho|ghs|xox[abprs]|AKIA|AIza)[-_A-Za-z0-9]{12,}\b/g],
  ["long-secret", /\b[A-Za-z0-9_-]{32,}\b/g],
  ["path", /(?:~|\/Users|\/home|\/Volumes|\/private|[A-Za-z]:\\)[^\s"']*/g],
  ["phone", /(?<![\w-])\+?\d[\d ().-]{7,}\d(?![\w-])/g],
  ["ip", /\b(?:\d{1,3}\.){3}\d{1,3}\b/g],
];

/** Words the user listed as private (names, employer, projects), one per line. */
export function parsePrivateWords(text) {
  return String(text || "")
    .split(/\r?\n/)
    .map((l) => l.replace(/#.*/, "").trim())
    .filter((l) => l.length >= 2);
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Returns { query, removed } where removed lists the kinds of things taken out.
 * Never returns the removed values themselves.
 */
export function scrubQuery(input, privateWords = []) {
  let q = String(input || "");
  const removed = [];
  for (const [kind, re] of PATTERNS) {
    if (re.test(q)) {
      removed.push(kind);
      q = q.replace(re, " ");
    }
    re.lastIndex = 0;
  }
  for (const w of privateWords) {
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(w)}(?![\\p{L}\\p{N}])`, "giu");
    if (re.test(q)) {
      removed.push("private-word");
      q = q.replace(re, " ");
    }
  }
  q = q.replace(/\s+/g, " ").trim();
  return { query: q, removed: [...new Set(removed)] };
}

/** True when what is left is too thin to be a useful search. */
export function tooThin(original, scrubbed) {
  const words = (s) => s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
  return words(scrubbed) === 0 || (words(original) >= 3 && words(scrubbed) < Math.ceil(words(original) / 3));
}
