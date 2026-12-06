/**
 * "Find anything": every place and setting in the app, with the words people actually use for it.
 * Search matches the title, the plain description, and these synonyms. Typos of one letter still match.
 */
export type Place = { id: string; title: string; where: string; to: string; icon: string; words: string };

export const PLACES: Place[] = [
  { id: "jobs", title: "My jobs", where: "Jobs", to: "/jobs", icon: "briefcase", words: "matches openings vacancies listings positions results new jobs best jobs fit score rating apply applied saved bookmarks" },
  { id: "saved", title: "Saved jobs", where: "Jobs, Saved tab", to: "/jobs?tab=saved", icon: "bookmark", words: "bookmarks shortlist favourites favorites later wishlist" },
  { id: "applied", title: "Jobs I applied to", where: "Jobs, Applied tab", to: "/jobs?tab=applied", icon: "check", words: "applications submitted history tracker status" },
  { id: "roles", title: "Job roles I want", where: "Profile, What you want", to: "/profile#want", icon: "target", words: "role title position designation profession career field looking for jobs internships interns stipend change role" },
  { id: "resume", title: "Resume or CV", where: "Profile, Resume", to: "/profile#resume", icon: "file", words: "cv upload replace delete remove pdf docx document bio data biodata curriculum vitae" },
  { id: "skills", title: "My skills", where: "Profile, Skills", to: "/profile#skills", icon: "target", words: "technologies tools tech stack abilities expertise languages add skill remove skill" },
  { id: "places", title: "Cities and remote work", where: "Profile, Places", to: "/profile#places", icon: "pin", words: "location city town place remote hybrid onsite on-site work from home wfh relocate country abroad visa sponsorship" },
  { id: "salary", title: "Expected salary", where: "Profile, About you", to: "/profile#about", icon: "user", words: "pay package ctc lpa lakhs lakh income stipend compensation expectation" },
  { id: "mobile", title: "Mobile number", where: "Profile, About you", to: "/profile#about", icon: "user", words: "phone number whatsapp contact country code +91 change number" },
  { id: "name", title: "Name and experience", where: "Profile, About you", to: "/profile#about", icon: "user", words: "headline years experience fresher personal details edit profile" },
  { id: "alerts-on", title: "Pause or resume alerts", where: "Settings", to: "/settings#alerts", icon: "bell", words: "stop notifications mute snooze turn off turn on vacation break pause resume" },
  { id: "email", title: "Daily email", where: "Settings", to: "/settings#alerts", icon: "bell", words: "mail summary digest newsletter 9 am morning inbox unsubscribe" },
  { id: "telegram", title: "Telegram alerts", where: "Settings", to: "/settings#alerts", icon: "bell", words: "telegram bot connect link disconnect chat messages instant notifications" },
  { id: "limit", title: "Alerts per day limit", where: "Settings", to: "/settings#limit", icon: "bell", words: "too many alerts reduce limit cap frequency spam" },
  { id: "whatsapp", title: "WhatsApp alerts", where: "Settings", to: "/settings#alerts", icon: "bell", words: "whatsapp coming soon message" },
  { id: "plans", title: "Plans and pricing", where: "Account, Plans", to: "/plans", icon: "card", words: "subscription basic plus upgrade downgrade buy pay price cost rupees monthly cancel renew renewal billing" },
  { id: "coupon", title: "Coupon code", where: "Plans, Have a coupon", to: "/plans#coupon", icon: "ticket", words: "promo code voucher offer discount free redeem licence license" },
  { id: "credits", title: "AI credits", where: "Plans, Extra AI credits", to: "/plans#credits", icon: "spark", words: "ai pack top up topup balance tokens buy more credits" },
  { id: "receipts", title: "Payments and receipts", where: "Account, Receipts", to: "/receipts", icon: "receipt", words: "invoice bill payment history paid refund gst" },
  { id: "refund", title: "Refunds", where: "Refund policy", to: "/refunds", icon: "receipt", words: "money back return cancel payment policy" },
  { id: "ai", title: "AI tools", where: "AI tools", to: "/ai", icon: "spark", words: "tailor resume check resume score improve rewrite best jobs coming soon" },
  { id: "ask", title: "Ask for help", where: "Ask", to: "/ask", icon: "chat", words: "chat question interview tips prepare resume advice coach support help" },
  { id: "got-job", title: "I got a job", where: "Settings", to: "/settings#gotjob", icon: "check", words: "placed hired selected offer stop alerts congratulations looking again" },
  { id: "theme", title: "Dark or light mode", where: "Settings, Appearance", to: "/settings#appearance", icon: "gear", words: "theme appearance night mode dark light colours colors display contrast brightness" },
  { id: "privacy-settings", title: "Privacy and my data", where: "Settings", to: "/settings#privacy", icon: "shield", words: "download my data export usage tracking records offers promotions marketing emails consent gdpr dpdp" },
  { id: "delete", title: "Delete my account", where: "Settings, Privacy and your data", to: "/settings#privacy", icon: "shield", words: "remove account erase close quit leave deactivate forget me" },
  { id: "signout", title: "Sign out", where: "Account", to: "/account", icon: "user", words: "log out logout leave switch account exit" },
  { id: "tour", title: "Show me around", where: "Guided tour", to: "/dashboard?tour=1", icon: "spark", words: "tour guide help how to use tutorial walkthrough onboarding sprout pet start again replay" },
  { id: "account", title: "My account", where: "Account", to: "/account", icon: "user", words: "settings profile menu overview" },
  { id: "pricing", title: "Pricing page", where: "Public page", to: "/pricing", icon: "card", words: "plans cost fees compare" },
  { id: "terms", title: "Terms and privacy policy", where: "Public pages", to: "/terms", icon: "shield", words: "legal rules conditions policy agreement" },
  { id: "contact", title: "Contact us", where: "Public page", to: "/contact", icon: "chat", words: "support email help problem complaint feedback grievance report bug reach" },
  { id: "about", title: "How the score works", where: "About", to: "/about", icon: "target", words: "about us fit score 1 to 10 how it works explanation reasons" },
];

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9+\s]/g, " ").replace(/\s+/g, " ").trim();

/** One-letter typo tolerance: true when the two words are within one edit of each other. */
function near(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1 || a.length < 4) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++; else if (a.length < b.length) j++; else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

export function findPlaces(query: string, limit = 8): Place[] {
  const q = norm(query);
  if (!q) return [];
  const terms = q.split(" ");
  return PLACES
    .map((p) => {
      const title = norm(p.title), words = norm(p.words).split(" "), whereText = norm(p.where);
      let score = 0;
      for (const t of terms) {
        let best = 0;
        if (title.includes(t)) best = 10;
        else if (words.some((w) => w === t)) best = 8;
        else if (words.some((w) => w.startsWith(t)) || whereText.includes(t)) best = 6;
        else if (t.length >= 4 && (words.some((w) => near(t, w)) || title.split(" ").some((w) => near(t, w)))) best = 4;
        else if (t.length >= 3 && words.some((w) => w.includes(t))) best = 3;
        if (!best) return { p, score: 0 }; // every word must match something
        score += best;
      }
      if (title.startsWith(q)) score += 5;
      return { p, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.p);
}
