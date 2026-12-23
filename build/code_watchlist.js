// ============================================================
//  Watchlist — the pages you want to monitor
//  Code node · Run Once for All Items · JavaScript
//
//  EDIT THE LIST BELOW. One entry per page:
//    name  : how the page is named in alerts (free text)
//    url   : full address, https://...
//    strip : OPTIONAL list of regular expressions. Matching text is
//            removed before comparing, so counters / clocks / banners
//            that change on every load do not trigger false alerts.
//            Example: strip: ["\\d+ (people|others) (are )?viewing"]
// ============================================================
const WATCHLIST = [
  {
    name: "Example Shop — Pro plan",
    url: "https://example.com/pricing",
  },
  {
    name: "Example Org — Home page",
    url: "https://example.org/",
    strip: ["\\d+ (people|others) (are )?viewing", "Updated .* ago"],
  },
];

const seen = new Set();
const items = [];

WATCHLIST.forEach((entry, index) => {
  const row = index + 1;
  if (!entry || typeof entry !== "object") {
    throw new Error("Watchlist row " + row + ": expected an object like { name, url }");
  }
  const name = String(entry.name || "").trim();
  const url = String(entry.url || "").trim();
  if (!name) throw new Error("Watchlist row " + row + ": \"name\" is empty");
  if (!/^https?:\/\/[^\s/?#]+/i.test(url)) {
    throw new Error("Watchlist row " + row + " (" + name + "): \"url\" must start with http:// or https:// — got \"" + url + "\"");
  }

  let strip = [];
  if (entry.strip !== undefined && entry.strip !== null) {
    const rawList = Array.isArray(entry.strip) ? entry.strip : [entry.strip];
    for (const pattern of rawList) {
      const p = String(pattern);
      try {
        new RegExp(p, "gi");
      } catch (e) {
        throw new Error("Watchlist row " + row + " (" + name + "): strip pattern is not a valid regular expression — " + p);
      }
      strip.push(p);
    }
  }

  if (seen.has(url)) return; // the same URL twice: the first entry wins
  seen.add(url);

  items.push({ json: { name, url, strip, row } });
});

if (items.length === 0) {
  throw new Error("Watchlist is empty — add at least one page { name, url } to the Watchlist node.");
}

return items;
