# Marketing suggestions for Brand Studio (2026-12-11)

**Status: SUGGESTIONS ONLY. Not approved for building.** The owner picks items first; each picked item then gets its own design and plan.

## 1. Features to copy from NERDIT admin

Brand Studio already has:
- social packs, approval and the queue;
- daily auto posts and daily articles;
- article preview, covers and body pictures;
- cross-posting to 10 sites;
- insights sync, monthly reports and the Sheets copy;
- newsletters with subscribers and unsubscribe;
- report mail through GoDaddy SMTP, Resend or a webhook.

| NERDIT admin feature | In Brand Studio? | Suggestion |
|---|---|---|
| Pack posts auto-post unless skipped, plus the 20:00 warning mail | Partly (no warning mail) | Copy. It is the safety net for auto-posting. |
| Story = the day's Reel | No | Copy. It is a simple rule. |
| Trend Reels (news + Flow presenter) | No | Later, and for FV and NerdIT only. |
| "Email this article" to saved lists (cap 200/day) | Newsletters exist, but not per article | Copy as "Send this article as a newsletter". |
| Article facts and sources check | No | Copy. It stops unsourced claims. |
| Marketing Results (search, AI-visibility and campaign sources) | Unclear | Copy, using Search Console and GA4 data (section 5). |
| Mail and server errors report | No | Copy. It shows bounced mail and failed jobs per brand. |
| Unwanted-activity alerts (role changes, odd logins) | No | Copy. Client brands make this more important. |
| Morning brief | No | Copy as a daily email per brand: today's posts, yesterday's results, new enquiries. |
| QR posters (PDF) | No | Copy. Branch and shop posters can point to the link-in-bio page. |
| PC Chrome poster bot for sites without an API | No | Do not copy. The owner asked to drop sites without a public API. |
| Learner reports (enrolments, finance, weak lessons) | n/a | NERDIT only. |

## 2. Article sites ("all 10 targets")

The current 10 are Hashnode, Dev.to, WordPress, Blogger, Tumblr, Medium, Telegraph, GitHub Gist, LinkedIn and Pinterest.

- **Remove Medium.** It no longer issues API tokens.
- **Remove Telegraph.** Posts are anonymous with no owned account, it is widely used by spammers, and the links carry little value.
- **Keep GitHub Gist, Dev.to and Hashnode for tech brands only (NerdIT, FV).** They make no sense for sarees. Make the targets a per-brand choice. One unverified report says Hashnode's GraphQL API became paid in May 2026, so check this before relying on it.
- **Keep** WordPress, Blogger, Tumblr (all with sign-in now), LinkedIn and Pinterest.

## 3. "Good PR backlinks": what works and what to avoid

Google's spam policy treats manipulative linking as link spam, including "links with optimized anchor text in articles, guest posts, or press releases distributed on other sites". Links generated automatically in bulk can hurt the brand's own site. So the app should **track and help earn** links, not mass-produce them.

- **Local listings (the strongest for Surat walk-ins):**
  - Google Business Profile, Bing Places and Apple Business Connect for every brand.
  - Justdial and Sulekha for every brand.
  - UrbanPro for the institute.
  - IndiaMART and TradeIndia for Akruti (wholesale).
  - Keep the same name, address and phone everywhere.
- **Journalist requests (earned editorial links):**
  - Featured.com (it took over HARO in April 2025 and restored the free request emails).
  - Qwoted (approval needed; larger publications).
  - SourceBottle (has a free tier).
  - The owner answers requests relevant to IT training, careers or textiles.
- **Linkable assets:** for example, a yearly "Surat IT jobs and salaries" report built from FV's own data. Local news sites and colleges link to data like this.
- **Press releases:** only for real news (a new branch, a placement drive), and only as PR, not for links.
- **App feature:** a per-brand "Listings and links" tracker: site, status (to do / submitted / live), URL and last checked. A monthly check confirms each live listing still opens.

## 4. Finding new clients ("scraper")

- **Do not scrape** Google Maps pages, Justdial or LinkedIn. It is against their terms, and accounts or IPs get blocked.
- **Use the Google Places API instead.** It is official and returns business name, category, address, website, phone, rating and review count.
  - Google's India pricing page lists 70,000 free requests a month for Essentials SKUs and 35,000 for Pro SKUs. Check the current numbers on the pricing page before building.
  - Example: search "boutique in Surat" or "coaching class in Vesu", then score each business: no website, fewer than 20 reviews, no Instagram link. Higher score = better prospect for the agency.
  - Put the list into the brand's Google Sheet for manual follow-up.
- **The law:**
  - India's DPDP Rules were notified on 13 Nov 2025, and their main duties apply about 18 months later.
  - Personal data (for example, a sole owner's mobile number) needs specific consent for marketing.
  - Commercial calls and SMS fall under TRAI's commercial-communication rules.
  - WhatsApp marketing needs opt-in.
  - Safe pattern: contact a business through its published business channel once, say how you got the number, offer an opt-out, and never add anyone to a mailing list without consent.
  - Check with a lawyer before cold email at scale.

## 5. Mail automation on futurevisioncomputers.com

Current DNS (looked up on 2026-12-11):
- MX: GoDaddy (`smtp.secureserver.net`, `mailstore1.secureserver.net`).
- SPF: `v=spf1 include:secureserver.net -all`.
- DMARC: `p=reject`.
- DNS is hosted at GoDaddy (`domaincontrol.com`).

**Consequence:** any new sending service must be added to SPF and set up with DKIM first. Otherwise receivers will **reject** its mail, because of `p=reject`.

| Use | Send with | Why |
|---|---|---|
| Reports, alerts, enquiry replies (low volume) | The GoDaddy mailbox over SMTP (`reports@futurevisioncomputers.com`) | Already supported (`godaddy_smtp` mode) and already passes SPF. GoDaddy's daily sending limits are low, so only small volumes. |
| Newsletters and offers to lists (Mailchimp-like) | Brevo (free: 300 emails a day; email, SMS and WhatsApp in one place) or Amazon SES (about $0.10 per 1,000) | Built for bulk mail, with bounce and complaint handling. |

Setup steps for bulk mail:
1. Send from a subdomain, for example `news.futurevisioncomputers.com`, so newsletter complaints never hurt the main mailbox.
2. Add the provider's DKIM records and SPF include in GoDaddy DNS.
3. Keep DMARC, and add `rua` reporting.
4. Gmail and Yahoo rules: DMARC required, one-click unsubscribe (RFC 8058, a `List-Unsubscribe` header), unsubscribes honoured within 2 days, spam complaints under 0.3% (aim for under 0.1%).
5. Client brands need the same records on their own domains. Add a "Mail" step to the new-brand setup (design `2026-12-11-new-brand-setup-design.md`).

## 6. NVIDIA free key

- The key is stored in NERDIT Firestore at `llm_secrets/nvidia`. I did not read it.
- **Suggestion: do not copy it into Brand Studio.**
  1. NVIDIA calls the free API catalog a trial "for prototyping". Production use needs an NVIDIA AI Enterprise licence.
  2. NERDIT already paused its NVIDIA article writer on 2026-11-30, because free models were cut off at about 5 minutes (HTTP 502 after 301 s).
  3. If it is wanted anyway, create a **separate** key for Brand Studio at build.nvidia.com and paste it in Settings, where it is stored server-only. One key per project can be revoked without breaking the other.
- Better choices for captions and drafts:
  - the PC Claude/Codex path, which already works;
  - or a **paid** Gemini key with billing on. It costs little, and paid-tier prompts are not used to improve Google's products.

## 7. AI tools and plugins worth adding (best fit first)

1. **Google Search Console API + GA4 Data API (free).** Per-brand reports: which posts and articles bring clicks, search terms and enquiries. Google's official GA4 MCP lets Claude answer "what brought visitors this week".
2. **searchfit-seo plugin (already installed in Claude Code).**
   - Audit futurevisioncomputers.com and akrutiwholesale.com.
   - Generate schema markup (`EducationalOrganization`, `Course`, `LocalBusiness`, `Product`).
   - Check AI visibility (how ChatGPT and Gemini describe the brand).
3. **Canva MCP (connected).** Use `remove-background` and `resize-design` for saree and kurti product photos, within the Canva-only rule.
4. **Brevo API (or its MCP).** The mailing engine for section 5.
5. **Google Places API.** Prospect lists for section 4.
6. **Video to Reels:** cut long class or product videos into Reels on the PC with ffmpeg and local Whisper captions (free). Opus Clip is the paid option.
7. **Voice:** Google Chirp 3 HD, already used for NERDIT Hinglish. Reuse it for brand Reels voiceovers.
8. **Later, only if ads start:** a Meta Ads MCP (self-hosted or Pipeboard).
9. **Later, paid:** Semrush or Ahrefs MCP for keyword and backlink research, both read-only and on paid plans only.

## Suggested order

1. Mail: newsletters through Brevo on a subdomain (DNS records), and reports through the GoDaddy mailbox.
2. Article sites: remove Medium and Telegraph; tech-only sites per brand.
3. The NERDIT copies with the best value: the warning mail, the mail and errors report, activity alerts, the morning brief, Email-this-article, the facts check and QR posters.
4. Search Console + GA4 in Reports.
5. The "Listings and links" tracker, and journalist requests.
6. The Places API prospect finder.

## Sources

- [NVIDIA NIM FAQ](https://forums.developer.nvidia.com/t/nvidia-nim-faq/300317)
- [NVIDIA API credits](https://forums.developer.nvidia.com/t/api-credits-for-build-nvidia-com/306633)
- [NVIDIA Build free API guide](https://pasqualepillitteri.it/en/news/1621/nvidia-build-free-api-100-ai-models-2026)
- [Google spam policies](https://developers.google.com/search/docs/essentials/spam-policies)
- [HARO alternatives (Search Engine Land)](https://searchengineland.com/guide/haro-alternatives)
- [HARO alternatives (Ahrefs)](https://ahrefs.com/blog/haro-alternatives)
- [Google Maps Platform pricing](https://developers.google.com/maps/billing-and-pricing/pricing)
- [Maps pricing changes, March 2025](https://developers.google.com/maps/billing-and-pricing/march-2025)
- [DPDP Rules 2025 (PIB)](https://static.pib.gov.in/WriteReadData/specificdocs/documents/2025/nov/doc20251117695301.pdf)
- [DPDP Rules explained (The Leaflet)](https://theleaflet.in/explainer/indias-new-digital-personal-data-protection-rules-2025-a-detailed-reading)
- [Google email sender guidelines](https://support.google.com/a/answer/14229414)
- [Brevo vs MailerLite](https://sendpulse.com/blog/brevo-vs-mailerlite)
- [Brevo vs Mailchimp](https://www.sender.net/compare/brevo-vs-mailchimp)
- [MCP servers for marketing (Coupler)](https://blog.coupler.io/best-mcp-tools-for-marketing-teams/amp/)
- [MCP servers for marketers (SegmentStream)](https://segmentstream.com/blog/articles/best-mcp-servers-for-marketers)
- [AI marketing tools 2026 (NoGood)](https://nogood.io/blog/ai-marketing-tools/)
- [Indian business directories](https://www.digitalvidya.com/blog/business-listing-sites/)
- [Canonical cross-posting](https://www.startuphub.ai/ai-news/ai-tools/2026/canonical-cross-posting-guide)
