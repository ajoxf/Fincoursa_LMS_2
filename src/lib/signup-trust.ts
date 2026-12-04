/**
 * Telling real customers from spam sign-ups: throwaway inboxes, masked addresses, and names that are really adverts.
 * Pure functions, so both the sign-up action and the admin pages can use them.
 */

/** Inboxes that delete themselves after minutes or hours. Sign-ups from these are refused. */
const DISPOSABLE = new Set([
  "mailinator.com", "guerrillamail.com", "guerrillamail.net", "guerrillamail.org", "guerrillamailblock.com", "sharklasers.com", "grr.la",
  "10minutemail.com", "10minutemail.net", "20minutemail.com", "temp-mail.org", "temp-mail.io", "tempmail.com", "tempmail.net", "tempmailo.com",
  "tempr.email", "tempinbox.com", "throwawaymail.com", "yopmail.com", "yopmail.net", "yopmail.fr", "trashmail.com", "trashmail.de",
  "getnada.com", "nada.email", "dispostable.com", "maildrop.cc", "mailnesia.com", "mintemail.com", "mohmal.com", "emailondeck.com",
  "fakeinbox.com", "fakemail.net", "spamgourmet.com", "mailcatch.com", "moakt.com", "burnermail.io", "inboxkitten.com", "mailpoof.com",
  "tmpmail.org", "tmpmail.net", "tmail.ws", "1secmail.com", "1secmail.net", "1secmail.org", "esiix.com", "wwjmp.com", "xojxe.com",
  "emltmp.com", "mail.tm", "mailto.plus", "fexpost.com", "fexbox.org", "rover.info", "byom.de", "spambox.us", "discard.email",
  "dropmail.me", "10mail.org", "emailfake.com", "crazymailing.com", "linshiyouxiang.net", "mytemp.email", "minuteinbox.com",
  "harakirimail.com", "getairmail.com", "anonbox.net", "spam4.me", "mailsac.com", "tempail.com", "luxusmail.org", "vomoto.com",
  "dcctb.com", "cuvox.de", "armyspy.com", "dayrep.com", "einrot.com", "fleckens.hu", "gustr.com", "jourrapide.com", "rhyta.com",
  "superrito.com", "teleworm.us",
]);

/** Services that hide the real address behind a forwarding one. Allowed, but flagged for a look. */
const MASKED = new Set([
  "slmail.me", "simplelogin.com", "simplelogin.co", "simplelogin.fr", "aleeas.com", "8alias.com", "8shield.net", "silomails.com",
  "duck.com", "privaterelay.appleid.com", "mozmail.com", "relay.firefox.com", "anonaddy.com", "anonaddy.me", "addy.io",
  "passmail.net", "passmail.com", "passinbox.com", "33mail.com", "erine.email", "firefoxrelay.com",
]);

const domainOf = (email: string) => email.trim().toLowerCase().split("@").pop() ?? "";
/** Matches the domain itself or any subdomain of it (e.g. xyz.33mail.com). */
const inList = (list: Set<string>, domain: string) => {
  const parts = domain.split(".");
  for (let i = 0; i < parts.length - 1; i++) if (list.has(parts.slice(i).join("."))) return true;
  return false;
};

export const isDisposableEmail = (email: string) => inList(DISPOSABLE, domainOf(email));
export const isMaskedEmail = (email: string) => inList(MASKED, domainOf(email));

/** Why a name can't be used, or null. Spammers put links and sales pitches in the name so it lands in our emails. */
export function badNameReason(name: string): string | null {
  const n = name.trim();
  if (/https?:|www\.|\.(com|net|org|io|xyz|ru|top|shop|site|online|info|biz|link|click)\b|@|<|>|\/\//i.test(n)) return "Please enter just your name (no links or email addresses).";
  if (/\d{5,}/.test(n)) return "Please enter just your name.";
  if (n.length > 80 || n.split(/\s+/).length > 6) return "Please enter just your name.";
  if (/\b(telegram|whatsapp|crypto|bitcoin|casino|loans?|seo|backlinks?|viagra|promo|discount|earn|click here|visit|offers?|marketing|agency|services)\b/i.test(n)) return "Please enter just your name.";
  return null;
}

export type TrustFlag = { key: string; label: string; tone: "bad" | "warn" | "good"; hint: string };

/** Badges for the admin Customers pages: what's odd about an account, and whether they've paid. */
export function trustFlags(a: {
  email: string; full_name?: string | null; paid_orders?: number | null; country_code?: string | null;
  email_confirmed_at?: string | null; last_sign_in_at?: string | null; banned_until?: string | null; roles?: string[] | null;
}): TrustFlag[] {
  const out: TrustFlag[] = [];
  const staff = (a.roles ?? []).some((r) => r !== "student");
  if (a.banned_until && new Date(a.banned_until).getTime() > Date.now()) out.push({ key: "blocked", label: "Blocked", tone: "bad", hint: "Can't sign in. Unblock from the customer page." });
  if ((a.paid_orders ?? 0) > 0) out.push({ key: "paid", label: "Paying customer", tone: "good", hint: "Has at least one paid order." });
  if (staff) return out;
  if (isDisposableEmail(a.email)) out.push({ key: "disposable", label: "Throwaway email", tone: "bad", hint: "A self-deleting inbox. Almost never a real buyer." });
  else if (isMaskedEmail(a.email)) out.push({ key: "masked", label: "Masked email", tone: "warn", hint: "Forwarding address that hides the real one (e.g. SimpleLogin, Hide My Email). Often privacy-minded people, sometimes spammers." });
  if (a.full_name && badNameReason(a.full_name)) out.push({ key: "name", label: "Odd name", tone: "bad", hint: "The name has a link, numbers or a sales pitch in it." });
  if (a.email_confirmed_at === null) out.push({ key: "unconfirmed", label: "Email not confirmed", tone: "warn", hint: "Never clicked the confirmation link, so we don't know the address is real." });
  else if (!a.last_sign_in_at) out.push({ key: "never", label: "Never signed in", tone: "warn", hint: "Created an account but has never signed in." });
  return out;
}

/** Accounts worth a look: anything flagged bad or warn, and no purchase. */
export const needsReview = (flags: TrustFlag[]) => !flags.some((f) => f.key === "paid") && flags.some((f) => f.tone !== "good");
