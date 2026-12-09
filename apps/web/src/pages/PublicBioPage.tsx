import { useEffect, useState } from 'react';
import {
  SEED_BRANDS,
  SEED_TRACKED_LINKS,
  buildWhatsAppUrl,
  projectPublicBioData,
  type BrandProfile,
  type PublicBioData,
  type TrackedLink,
} from '@brand-studio/shared';
import { CheckCircle2, ExternalLink, Globe, MapPin, MessageCircle, Send } from 'lucide-react';
import { functionsBaseUrl, isFirebaseConfigured } from '../firebase';

export function extractPublicBioSlug(pathname: string, search: string): string | null {
  const pathMatch = /^\/b\/([a-z0-9-]+)\/?$/i.exec(pathname.trim());
  if (pathMatch?.[1]) return pathMatch[1].toLowerCase();
  const qp = new URLSearchParams(search).get('bio');
  return qp ? qp.trim().toLowerCase() : null;
}

function loadLocalFallbackBio(slug: string): PublicBioData | null {
  try {
    const raw = window.localStorage.getItem('brand-studio:local-state:v5');
    if (raw) {
      const parsed = JSON.parse(raw) as { brands?: BrandProfile[]; trackedLinks?: TrackedLink[] };
      const localBrand = parsed.brands?.find((b) => (b.slug === slug || b.id === slug) && b.active);
      if (localBrand) {
        const projected = projectPublicBioData(localBrand, parsed.trackedLinks ?? []);
        return projected.published ? projected : null;
      }
    }
  } catch {
    // ignore storage read issues
  }
  const seedBrand = SEED_BRANDS.find((b) => (b.slug === slug || b.id === slug) && b.active);
  if (!seedBrand) return null;
  const projected = projectPublicBioData(seedBrand, SEED_TRACKED_LINKS);
  return projected.published ? projected : null;
}

export default function PublicBioPage({ slug }: { slug: string }) {
  const [bio, setBio] = useState<PublicBioData | null>(() =>
    isFirebaseConfigured ? null : loadLocalFallbackBio(slug),
  );
  const [loading, setLoading] = useState<boolean>(isFirebaseConfigured);
  const [loadError, setLoadError] = useState<string | null>(() =>
    isFirebaseConfigured ? null : loadLocalFallbackBio(slug) ? null : 'Brand mini-site not found.',
  );

  const [customerName, setCustomerName] = useState('');
  const [contact, setContact] = useState('');
  const [message, setMessage] = useState('');
  const [honeypot, setHoneypot] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (!isFirebaseConfigured) {
      const local = loadLocalFallbackBio(slug);
      setBio(local);
      setLoading(false);
      setLoadError(local ? null : 'Brand mini-site not found.');
      return;
    }

    let cancelled = false;
    setLoading(true);
    setLoadError(null);

    async function fetchBio() {
      const primaryUrl = `/api/publicBio/${encodeURIComponent(slug)}`;
      const fallbackUrl = functionsBaseUrl ? `${functionsBaseUrl}/publicBio/${encodeURIComponent(slug)}` : '';
      try {
        let res = await fetch(primaryUrl);
        if ((!res.ok || !res.headers.get('content-type')?.includes('application/json')) && fallbackUrl) {
          res = await fetch(fallbackUrl);
        }
        const data = (await res.json().catch(() => ({}))) as { ok?: boolean; bio?: PublicBioData; error?: string };
        if (!res.ok || !data.ok || !data.bio || !data.bio.published) {
          throw new Error(data.error || 'Mini-site not found or not published.');
        }
        if (!cancelled) {
          setBio(data.bio);
          setLoading(false);
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'Unable to load mini-site.');
          setLoading(false);
        }
      }
    }

    void fetchBio();
    return () => {
      cancelled = true;
    };
  }, [slug]);

  async function handleEnquirySubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!bio || !customerName.trim() || !contact.trim()) return;
    setSubmitting(true);
    setSubmitSuccess(null);
    setSubmitError(null);

    try {
      if (isFirebaseConfigured) {
        const res = await fetch('/api/submitEnquiry', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            brandId: bio.id,
            source: 'link_in_bio',
            customerName: customerName.trim(),
            contact: contact.trim(),
            message: message.trim() || `Enquiry from ${bio.name} mini-site`,
            website_hp: honeypot,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
        if (!res.ok || data.ok === false) {
          throw new Error(data.error || 'Could not submit enquiry right now.');
        }
      }
      setSubmitSuccess(`Thanks ${customerName.trim()}! Your enquiry has been sent to ${bio.name}.`);
      setCustomerName('');
      setContact('');
      setMessage('');
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to send enquiry.');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-stone-100 p-6 text-xs font-bold text-slate-600">
        Loading {slug} mini-site…
      </div>
    );
  }

  if (loadError || !bio) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-stone-100 p-6 text-center">
        <div className="max-w-sm rounded-3xl border border-stone-200 bg-white p-6 shadow-xs">
          <h1 className="text-lg font-black text-slate-900">Page Not Found</h1>
          <p className="mt-2 text-xs text-slate-600">{loadError || 'This brand mini-site does not exist.'}</p>
        </div>
      </div>
    );
  }

  const whatsappDirect = bio.whatsappNumber
    ? buildWhatsAppUrl(bio.whatsappNumber, `Hi ${bio.name}, I visited your link-in-bio page and would like details.`)
    : '';

  return (
    <div
      className="min-h-screen px-4 py-8 sm:py-12"
      style={{ backgroundColor: bio.creative.backgroundColor || '#F8FAFC' }}
    >
      <div className="mx-auto max-w-md space-y-5">
        <header className="rounded-3xl border border-stone-200/80 bg-white p-6 text-center shadow-xs">
          {bio.logoLightUrl ? (
            <img
              src={bio.logoLightUrl}
              alt={`${bio.name} logo`}
              className="mx-auto h-14 w-auto max-w-[180px] object-contain"
            />
          ) : (
            <div
              className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl text-lg font-black text-white shadow-xs"
              style={{ backgroundColor: bio.creative.primaryColor }}
            >
              {bio.name.slice(0, 2).toUpperCase()}
            </div>
          )}

          <p className="mt-3 text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
            {bio.industryLabel}
          </p>
          <h1 className="mt-1 text-xl font-black" style={{ color: bio.creative.primaryColor }}>
            {bio.linkInBio.headline || bio.name}
          </h1>
          <p className="mt-2 text-xs leading-relaxed text-slate-600">{bio.linkInBio.bio}</p>

          {bio.locations && bio.locations.length > 0 && (
            <p className="mt-3 inline-flex items-center gap-1 rounded-full bg-stone-100 px-3 py-1 text-[11px] font-bold text-slate-700">
              <MapPin className="h-3.5 w-3.5" /> {bio.locations.join(' · ')}
            </p>
          )}

          <div className="mt-4 flex flex-col gap-2">
            {whatsappDirect && (
              <a
                href={whatsappDirect}
                target="_blank"
                rel="noreferrer"
                className="flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3 text-xs font-extrabold text-white shadow-xs transition hover:opacity-95"
                style={{ backgroundColor: bio.creative.primaryColor }}
              >
                <MessageCircle className="h-4 w-4" />
                {bio.linkInBio.whatsappCtaLabel || bio.cta}
              </a>
            )}
            {bio.website && (
              <a
                href={bio.website}
                target="_blank"
                rel="noreferrer"
                className="flex w-full items-center justify-center gap-2 rounded-2xl border border-stone-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-800 hover:bg-stone-50"
              >
                <Globe className="h-4 w-4" />
                Visit Official Website
              </a>
            )}
          </div>
        </header>

        {bio.linkInBio.items.length > 0 && (
          <section className="space-y-2.5">
            <h2 className="px-1 text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
              Featured Collections & Offers
            </h2>
            {bio.linkInBio.items.map((item) => {
              const waHref =
                bio.whatsappNumber && item.whatsappText
                  ? buildWhatsAppUrl(bio.whatsappNumber, item.whatsappText)
                  : '';

              if (waHref || item.url) {
                return (
                  <a
                    key={item.id}
                    href={waHref || item.url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-4 text-xs shadow-xs transition hover:-translate-y-0.5"
                  >
                    <div>
                      <p className="text-sm font-extrabold text-slate-900">{item.title}</p>
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {item.tag && (
                          <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                            {item.tag}
                          </span>
                        )}
                        {item.priceLabel && (
                          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                            {item.priceLabel}
                          </span>
                        )}
                      </div>
                    </div>
                    {waHref ? (
                      <MessageCircle className="h-4 w-4 shrink-0 text-emerald-700" />
                    ) : (
                      <ExternalLink className="h-4 w-4 shrink-0 text-slate-500" />
                    )}
                  </a>
                );
              }

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setMessage(item.whatsappText || `Hi ${bio.name}, please share details for ${item.title}.`);
                    document.getElementById('public-enquiry-form')?.scrollIntoView({ behavior: 'smooth' });
                  }}
                  className="flex w-full items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-4 text-left text-xs shadow-xs transition hover:-translate-y-0.5"
                >
                  <div>
                    <p className="text-sm font-extrabold text-slate-900">{item.title}</p>
                    {item.tag && (
                      <span className="mt-1 inline-block rounded-full bg-stone-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                        {item.tag}
                      </span>
                    )}
                  </div>
                  <Send className="h-4 w-4 shrink-0 text-slate-500" />
                </button>
              );
            })}
          </section>
        )}

        {bio.trackedLinks.length > 0 && (
          <section className="space-y-2">
            <h2 className="px-1 text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
              Quick Links
            </h2>
            <div className="grid gap-2">
              {bio.trackedLinks.map((link) => (
                <a
                  key={link.code}
                  href={`/l/${link.code}`}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center justify-between rounded-2xl border border-stone-200 bg-white px-4 py-3 text-xs font-bold text-slate-800 hover:bg-stone-50"
                >
                  <span>{link.label}</span>
                  <ExternalLink className="h-3.5 w-3.5 text-slate-500" />
                </a>
              ))}
            </div>
          </section>
        )}

        <form
          id="public-enquiry-form"
          onSubmit={handleEnquirySubmit}
          className="rounded-3xl border border-stone-200 bg-white p-5 space-y-3 text-xs shadow-xs"
        >
          <h2 className="text-sm font-extrabold text-slate-900">Send a Quick Enquiry</h2>
          <p className="text-slate-500">Leave your phone number or email — {bio.name} responds directly.</p>

          <input
            type="text"
            tabIndex={-1}
            autoComplete="off"
            aria-hidden="true"
            value={honeypot}
            onChange={(e) => setHoneypot(e.target.value)}
            className="hidden"
          />

          <input
            required
            placeholder="Your Name"
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
            className="w-full rounded-xl border border-stone-300 px-3 py-2.5 text-slate-900"
          />
          <input
            required
            placeholder="WhatsApp Number or Email"
            value={contact}
            onChange={(e) => setContact(e.target.value)}
            className="w-full rounded-xl border border-stone-300 px-3 py-2.5 text-slate-900"
          />
          <textarea
            rows={3}
            placeholder="What are you looking for? (size, course, wholesale enquiry, etc.)"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            className="w-full rounded-xl border border-stone-300 px-3 py-2.5 text-slate-900"
          />

          {submitSuccess && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 font-semibold text-emerald-900">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
              <span>{submitSuccess}</span>
            </div>
          )}
          {submitError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 font-semibold text-rose-800">
              {submitError}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3 text-xs font-extrabold text-white disabled:opacity-50"
            style={{ backgroundColor: bio.creative.accentColor || bio.creative.primaryColor }}
          >
            <Send className="h-3.5 w-3.5" />
            {submitting ? 'Sending…' : bio.cta || 'Send Enquiry'}
          </button>
        </form>

        <footer className="text-center text-[11px] font-semibold text-slate-500">
          {bio.name} · Hosted via Brand Studio
        </footer>
      </div>
    </div>
  );
}
