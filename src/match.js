// Fuzzy matching of an approximate person/chat name against the chat list.
// Runs locally; the chat list itself is never returned to Claude.

const AR_TO_FA = { 'ي': 'ی', 'ى': 'ی', 'ئ': 'ی', 'ك': 'ک', 'ة': 'ه', 'ۀ': 'ه', 'أ': 'ا', 'إ': 'ا', 'ٱ': 'ا', 'ؤ': 'و' };

export function normalize(s) {
  return String(s ?? '')
    .normalize('NFKC')
    .replace(/[يىئكةۀأإٱؤ]/g, (c) => AR_TO_FA[c])
    .replace(/[ً-ٰٟـ]/g, '')          // diacritics, tatweel
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[‌‍‎‏]/g, ' ')            // ZWNJ and direction marks
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')                       // punctuation, emoji
    .trim();
}

// Consonant skeleton shared by Persian script and Finglish, so "Vahid" ~ «وحید».
const FA_SKEL = {
  'ب': 'b', 'پ': 'p', 'ت': 't', 'ط': 't', 'ث': 's', 'س': 's', 'ص': 's', 'ج': 'j', 'چ': 'c', 'ح': 'h', 'ه': 'h',
  'خ': 'x', 'د': 'd', 'ذ': 'z', 'ز': 'z', 'ض': 'z', 'ظ': 'z', 'ژ': 'z', 'ر': 'r', 'ش': 'S', 'غ': 'q', 'ق': 'q',
  'ف': 'f', 'ک': 'k', 'گ': 'g', 'ل': 'l', 'م': 'm', 'ن': 'n',
};
export function skeleton(s) {
  let t = normalize(s);
  t = t.replace(/sh/g, 'S').replace(/ch/g, 'C').replace(/kh/g, 'x').replace(/gh/g, 'q').replace(/zh/g, 'z')
       .replace(/ph/g, 'f').replace(/th/g, 't').replace(/ck/g, 'k').replace(/c/g, 'k').replace(/C/g, 'c');
  let out = '';
  for (const c of t) {
    if (FA_SKEL[c]) out += FA_SKEL[c];
    else if ('bpjcdhxzrsSqfkglmnt'.includes(c)) out += c;
    else if (c === 'c') out += 'k';
    else if (c === ' ') out += ' ';
    // vowels, alef, ain, vav, ye and Latin vowels/w/v/y are dropped on both sides
  }
  return out.replace(/(.)\1+/g, '$1').replace(/\s+/g, ' ').trim();
}

function lev(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m || !n) return m || n;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}
const ratio = (a, b) => (!a || !b) ? 0 : 1 - lev(a, b) / Math.max(a.length, b.length);

// Best similarity between a hint and one name, in [0, 1].
function scorePair(hint, name) {
  const h = normalize(hint), n = normalize(name);
  if (!h || !n) return 0;
  if (h === n) return 1;
  let best = ratio(h, n);
  if (n.includes(h) || h.includes(n)) best = Math.max(best, 0.85 * Math.min(h.length, n.length) / Math.max(h.length, n.length) + 0.1);
  // token level: every hint token should match some name token
  const ht = h.split(' '), nt = n.split(' ');
  const tokenScore = ht.reduce((acc, t) => acc + Math.max(...nt.map((x) => (x.startsWith(t) && t.length >= 2 ? 0.95 : ratio(t, x)))), 0) / ht.length;
  best = Math.max(best, tokenScore * 0.95);
  // cross-script (Finglish vs Persian) via consonant skeleton
  const hs = skeleton(hint), ns = skeleton(name);
  if (hs.length >= 2 && ns.length >= 2) {
    const hst = hs.split(' '), nst = ns.split(' ');
    const sk = hst.reduce((acc, t) => acc + Math.max(...nst.map((x) => (x === t ? 1 : ratio(t, x)))), 0) / hst.length;
    best = Math.max(best, sk * 0.8);
    // spacing differs between spellings ("naad secure" vs «نادسکیور»)
    const hj = hs.replace(/ /g, ''), nj = ns.replace(/ /g, '');
    const joined = nj.includes(hj) ? Math.max(ratio(hj, nj), 0.9) : ratio(hj, nj);
    best = Math.max(best, joined * 0.8);
  }
  return best;
}

/** Ranks chats for the given hints; returns at most `limit` candidates. */
export function rankChats(chats, hints, { limit = 5, minScore = 0.55 } = {}) {
  const newest = Math.max(1, ...chats.map((c) => c.date || 0));
  return chats
    .map((c) => {
      const s = Math.max(...hints.flatMap((h) => c.names.map((n) => scorePair(h, n))));
      const recency = c.date ? 0.03 * (c.date / newest) : 0;   // tiny tie-breaker for active chats
      return { ...c, score: s + recency };
    })
    .filter((c) => c.score >= minScore)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
