/**
 * A small gazetteer: turns a job's location text into countries and a scope, with no AI.
 *   country    the location names one country (or a few countries of the same kind, see region)
 *   region     several countries, or a named region such as Europe or APAC
 *   worldwide  open to anyone, wherever they live (remote, anywhere)
 *   unknown    we cannot tell. Shown on the dashboard, never alerted.
 */

export type Scope = "country" | "region" | "worldwide" | "unknown";

export type CountryInfo = { code: string; name: string; tz: string; aliases: string[]; cities?: string[] };

export const COUNTRIES: CountryInfo[] = [
  { code: "IN", name: "India", tz: "Asia/Kolkata", aliases: ["india", "karnataka", "maharashtra", "tamil nadu", "telangana", "kerala", "gujarat", "haryana", "uttar pradesh", "west bengal", "rajasthan"],
    cities: ["bengaluru", "bangalore", "mumbai", "pune", "hyderabad", "chennai", "delhi", "new delhi", "gurgaon", "gurugram", "noida", "kolkata", "ahmedabad", "kochi", "cochin", "jaipur", "coimbatore", "chandigarh", "indore", "trivandrum", "thiruvananthapuram", "mysuru", "mysore", "bhubaneswar", "nagpur", "lucknow", "surat", "vadodara", "bhopal", "mohali", "thane", "navi mumbai", "vizag", "visakhapatnam", "mangaluru", "mangalore", "madurai"] },
  { code: "US", name: "United States", tz: "America/New_York", aliases: ["united states", "united states of america", "usa", "u s a"],
    cities: ["new york", "san francisco", "seattle", "austin", "boston", "chicago", "los angeles", "san jose", "mountain view", "palo alto", "bay area", "denver", "atlanta", "dallas", "houston", "washington dc", "redmond", "san diego"] },
  { code: "GB", name: "United Kingdom", tz: "Europe/London", aliases: ["united kingdom", "uk", "u k", "england", "scotland", "wales", "great britain"], cities: ["london", "manchester", "edinburgh", "bristol", "cambridge", "oxford", "birmingham", "leeds"] },
  { code: "CA", name: "Canada", tz: "America/Toronto", aliases: ["canada"], cities: ["toronto", "vancouver", "montreal", "calgary", "ottawa"] },
  { code: "AU", name: "Australia", tz: "Australia/Sydney", aliases: ["australia"], cities: ["sydney", "melbourne", "brisbane", "perth"] },
  { code: "NZ", name: "New Zealand", tz: "Pacific/Auckland", aliases: ["new zealand"], cities: ["auckland", "wellington"] },
  { code: "SG", name: "Singapore", tz: "Asia/Singapore", aliases: ["singapore"] },
  { code: "AE", name: "United Arab Emirates", tz: "Asia/Dubai", aliases: ["united arab emirates", "uae"], cities: ["dubai", "abu dhabi", "sharjah"] },
  { code: "SA", name: "Saudi Arabia", tz: "Asia/Riyadh", aliases: ["saudi arabia", "ksa"], cities: ["riyadh", "jeddah"] },
  { code: "QA", name: "Qatar", tz: "Asia/Qatar", aliases: ["qatar"], cities: ["doha"] },
  { code: "OM", name: "Oman", tz: "Asia/Muscat", aliases: ["oman"], cities: ["muscat"] },
  { code: "KW", name: "Kuwait", tz: "Asia/Kuwait", aliases: ["kuwait"] },
  { code: "BH", name: "Bahrain", tz: "Asia/Bahrain", aliases: ["bahrain"], cities: ["manama"] },
  { code: "DE", name: "Germany", tz: "Europe/Berlin", aliases: ["germany"], cities: ["berlin", "munich", "hamburg", "frankfurt"] },
  { code: "FR", name: "France", tz: "Europe/Paris", aliases: ["france"], cities: ["paris"] },
  { code: "NL", name: "Netherlands", tz: "Europe/Amsterdam", aliases: ["netherlands", "holland"], cities: ["amsterdam", "rotterdam", "the hague"] },
  { code: "IE", name: "Ireland", tz: "Europe/Dublin", aliases: ["ireland"], cities: ["dublin"] },
  { code: "ES", name: "Spain", tz: "Europe/Madrid", aliases: ["spain"], cities: ["madrid", "barcelona"] },
  { code: "PT", name: "Portugal", tz: "Europe/Lisbon", aliases: ["portugal"], cities: ["lisbon"] },
  { code: "IT", name: "Italy", tz: "Europe/Rome", aliases: ["italy"], cities: ["milan", "rome"] },
  { code: "CH", name: "Switzerland", tz: "Europe/Zurich", aliases: ["switzerland"], cities: ["zurich", "geneva"] },
  { code: "SE", name: "Sweden", tz: "Europe/Stockholm", aliases: ["sweden"], cities: ["stockholm"] },
  { code: "PL", name: "Poland", tz: "Europe/Warsaw", aliases: ["poland"], cities: ["warsaw", "krakow"] },
  { code: "JP", name: "Japan", tz: "Asia/Tokyo", aliases: ["japan"], cities: ["tokyo", "osaka"] },
  { code: "KR", name: "South Korea", tz: "Asia/Seoul", aliases: ["south korea", "korea"], cities: ["seoul"] },
  { code: "HK", name: "Hong Kong", tz: "Asia/Hong_Kong", aliases: ["hong kong"] },
  { code: "CN", name: "China", tz: "Asia/Shanghai", aliases: ["china"], cities: ["shanghai", "beijing", "shenzhen"] },
  { code: "MY", name: "Malaysia", tz: "Asia/Kuala_Lumpur", aliases: ["malaysia"], cities: ["kuala lumpur"] },
  { code: "PH", name: "Philippines", tz: "Asia/Manila", aliases: ["philippines"], cities: ["manila"] },
  { code: "ID", name: "Indonesia", tz: "Asia/Jakarta", aliases: ["indonesia"], cities: ["jakarta"] },
  { code: "TH", name: "Thailand", tz: "Asia/Bangkok", aliases: ["thailand"], cities: ["bangkok"] },
  { code: "VN", name: "Vietnam", tz: "Asia/Ho_Chi_Minh", aliases: ["vietnam"], cities: ["ho chi minh", "hanoi"] },
  { code: "BD", name: "Bangladesh", tz: "Asia/Dhaka", aliases: ["bangladesh"], cities: ["dhaka"] },
  { code: "LK", name: "Sri Lanka", tz: "Asia/Colombo", aliases: ["sri lanka"], cities: ["colombo"] },
  { code: "PK", name: "Pakistan", tz: "Asia/Karachi", aliases: ["pakistan"], cities: ["karachi", "lahore"] },
  { code: "NP", name: "Nepal", tz: "Asia/Kathmandu", aliases: ["nepal"], cities: ["kathmandu"] },
  { code: "ZA", name: "South Africa", tz: "Africa/Johannesburg", aliases: ["south africa"], cities: ["johannesburg", "cape town"] },
  { code: "NG", name: "Nigeria", tz: "Africa/Lagos", aliases: ["nigeria"], cities: ["lagos"] },
  { code: "KE", name: "Kenya", tz: "Africa/Nairobi", aliases: ["kenya"], cities: ["nairobi"] },
  { code: "EG", name: "Egypt", tz: "Africa/Cairo", aliases: ["egypt"], cities: ["cairo"] },
  { code: "BR", name: "Brazil", tz: "America/Sao_Paulo", aliases: ["brazil"], cities: ["sao paulo"] },
  { code: "MX", name: "Mexico", tz: "America/Mexico_City", aliases: ["mexico"], cities: ["mexico city"] },
  { code: "IL", name: "Israel", tz: "Asia/Jerusalem", aliases: ["israel"], cities: ["tel aviv"] },
  { code: "TR", name: "Turkey", tz: "Europe/Istanbul", aliases: ["turkey", "turkiye"], cities: ["istanbul"] },
];

/** Named regions and the countries they cover. Used when a job says "Europe", "APAC" and so on. */
export const REGIONS: Record<string, string[]> = {
  europe: ["GB", "IE", "DE", "FR", "NL", "ES", "PT", "IT", "CH", "SE", "PL", "TR"],
  emea: ["GB", "IE", "DE", "FR", "NL", "ES", "PT", "IT", "CH", "SE", "PL", "TR", "AE", "SA", "QA", "OM", "KW", "BH", "IL", "ZA", "NG", "KE", "EG"],
  "middle east": ["AE", "SA", "QA", "OM", "KW", "BH", "IL"],
  gcc: ["AE", "SA", "QA", "OM", "KW", "BH"],
  apac: ["IN", "SG", "JP", "KR", "CN", "HK", "MY", "ID", "PH", "TH", "VN", "AU", "NZ", "BD", "LK", "PK", "NP"],
  "asia pacific": ["IN", "SG", "JP", "KR", "CN", "HK", "MY", "ID", "PH", "TH", "VN", "AU", "NZ", "BD", "LK", "PK", "NP"],
  "south asia": ["IN", "BD", "LK", "PK", "NP"],
  asia: ["IN", "SG", "JP", "KR", "CN", "HK", "MY", "ID", "PH", "TH", "VN", "BD", "LK", "PK", "NP"],
  "north america": ["US", "CA", "MX"],
  americas: ["US", "CA", "MX", "BR", "AR", "CL", "CO", "PE"],
  latam: ["MX", "BR", "AR", "CL", "CO", "PE"],
  "latin america": ["MX", "BR", "AR", "CL", "CO", "PE"],
};

const WORLDWIDE_RE = /\b(worldwide|world wide|anywhere|global|work from anywhere|any location|all countries|remote global)\b/;

/** Lookup of normalised term -> country code, built once: country names, aliases and cities. */
const TERMS: [RegExp, string][] = [];
for (const c of COUNTRIES) {
  for (const t of [c.name, ...c.aliases, ...(c.cities ?? [])]) {
    const norm = t.toLowerCase();
    TERMS.push([new RegExp(`(?<![a-z])${norm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![a-z])`), c.code]);
  }
}
/** Capital US and UK are written as tokens ("Remote - US"); lower-case "us" is far too common to match. */
const CAPITAL_US = /(?<![A-Za-z])US(?![A-Za-z])/;

export const COUNTRY_CODES: string[] = COUNTRIES.map((c) => c.code);
export const countryName = (code: string) => COUNTRIES.find((c) => c.code === code)?.name ?? code;
export const countryTz = (code: string) => COUNTRIES.find((c) => c.code === code)?.tz;

/** Plain text of a job location, normalised for matching. */
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9+]+/g, " ").trim();

export type Resolved = { countries: string[]; scope: Scope };
const cache = new Map<string, Resolved>();

/** Resolves a job's location text (plus whether it is remote) to countries and a scope. Deterministic. */
export function resolveLocation(location: string): Resolved {
  const key = location;
  const hit = cache.get(key);
  if (hit) return hit;
  const result = compute(location);
  if (cache.size > 5000) cache.clear();
  cache.set(key, result);
  return result;
}

function compute(location: string): Resolved {
  const t = norm(location);
  if (!t) return { countries: [], scope: "unknown" };
  if (WORLDWIDE_RE.test(t)) return { countries: [], scope: "worldwide" };

  const found = new Set<string>();
  if (CAPITAL_US.test(location)) found.add("US");
  for (const [re, code] of TERMS) if (re.test(t)) found.add(code);

  const regionCountries = new Set<string>();
  for (const [name, codes] of Object.entries(REGIONS)) {
    if (new RegExp(`(?<![a-z])${name}(?![a-z])`).test(t)) codes.forEach((c) => regionCountries.add(c));
  }

  if (found.size) {
    const countries = [...found].sort();
    // Several countries listed, or a region named as well: region. One country: country.
    const scope: Scope = countries.length === 1 && regionCountries.size === 0 ? "country" : "region";
    return { countries, scope };
  }
  if (regionCountries.size) return { countries: [...regionCountries].sort(), scope: "region" };
  // "Remote" with no place named: we do not know where it is open.
  return { countries: [], scope: "unknown" };
}

/** Whether a stored job can be alerted to someone who works in these countries. */
export function countryOverlap(jobCountries: string[], wanted: string[]): boolean {
  return jobCountries.some((c) => wanted.includes(c));
}
