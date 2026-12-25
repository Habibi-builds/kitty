/**
 * Member names: the rules for what a name may be.
 *
 * Names are chosen by a circle's organizer when creating it and shown
 * wherever a member is named (website and Telegram). They're plain text:
 * React and the Telegram adapter escape them, and the rules below keep out
 * anything that could pass for a link, markup, or another member.
 */

export const NAME_MAX = 20;

/** Letters in any language, combining marks, digits, spaces and ' - . only. */
const ALLOWED = /^[\p{L}\p{M}\p{N} '’.\-]+$/u;
/** Names that would read as someone else: "Member 3", "Helper A", "You". */
const RESERVED = /^(member\s*\d+|helper\s*[ab]|you|me|organizer|kitty)$/i;
/** Anything link-shaped, even without "http". */
const LINKISH = /(www\.|\.[a-z]{2,}(\s|$)|\.\.)/i;

/** Tidy what someone typed: trim, single spaces. */
export function normalizeName(raw: string): string {
  return raw.normalize("NFC").replace(/\s+/g, " ").trim();
}

/** Why a name can't be used, or null if it's fine. Empty means "no name" and is fine. */
export function nameProblem(raw: string): string | null {
  const name = normalizeName(raw);
  if (!name) return null;
  if ([...name].length > NAME_MAX) return `Keep it to ${NAME_MAX} characters.`;
  if (!ALLOWED.test(name)) return "Use letters, numbers and spaces only.";
  if (!/[\p{L}\p{N}]/u.test(name)) return "Use letters, numbers and spaces only.";
  if (LINKISH.test(name)) return "Names can't be links.";
  if (RESERVED.test(name)) return "Pick a different name: that one would be confusing.";
  return null;
}

/**
 * Problems for a whole list in turn order (null entries are fine), including
 * two members with the same name.
 */
export function namesProblems(names: string[]): (string | null)[] {
  const seen = new Map<string, number>();
  return names.map((raw, i) => {
    const own = nameProblem(raw);
    if (own) return own;
    const key = normalizeName(raw).toLocaleLowerCase();
    if (!key) return null;
    if (seen.has(key)) return `Turn ${seen.get(key)! + 1} already has this name.`;
    seen.set(key, i);
    return null;
  });
}

/** Clean names for saving: normalized, null where empty. Throws if any is invalid. */
export function cleanNames(names: (string | null)[]): (string | null)[] {
  const raw = names.map((n) => n ?? "");
  const problems = namesProblems(raw);
  const bad = problems.findIndex((p) => p !== null);
  if (bad >= 0) throw new Error(`Turn ${bad + 1}: ${problems[bad]}`);
  return raw.map((n) => normalizeName(n) || null);
}
