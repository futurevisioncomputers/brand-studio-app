#!/usr/bin/env node
/**
 * Read-only data pull for the brand-research skill.
 * Usage: node scripts/brand-research-data.cjs <brandId> [days=60]
 * Prints JSON: brand basics, our own posts with engagement scores, top and bottom posts, score by format and angle.
 * Never writes to Firestore.
 */
const admin = require('firebase-admin');

const brandId = process.argv[2];
const days = Number(process.argv[3] || 60);
if (!brandId) {
  console.error('Usage: node scripts/brand-research-data.cjs <brandId> [days]');
  process.exit(2);
}
admin.initializeApp({ projectId: 'fv-brand-studio' });
const db = admin.firestore();

function score(post) {
  let reach = 0, likes = 0, comments = 0, shares = 0, saves = 0, seen = false;
  for (const r of Object.values(post.results || {})) {
    const i = r && r.insights;
    if (!i) continue;
    seen = true;
    reach += i.reach || i.views || 0;
    likes += i.likes || 0;
    comments += i.comments || 0;
    shares += i.shares || 0;
    saves += i.saves || 0;
  }
  if (!seen) return null;
  return { reach, likes, comments, shares, saves, score: Math.round(((likes + 2 * comments + 3 * shares + 3 * saves) / Math.max(reach, 1)) * 1000) / 10 };
}

function group(rows, key) {
  const out = {};
  for (const r of rows) {
    if (r.stats == null) continue;
    const k = r[key] || 'unknown';
    out[k] = out[k] || { posts: 0, total: 0, reach: 0 };
    out[k].posts += 1;
    out[k].total += r.stats.score;
    out[k].reach += r.stats.reach;
  }
  return Object.entries(out)
    .map(([k, v]) => ({ [key]: k, posts: v.posts, avgScore: Math.round((v.total / v.posts) * 10) / 10, avgReach: Math.round(v.reach / v.posts) }))
    .sort((a, b) => b.avgScore - a.avgScore);
}

function byPlatform(posts) {
  const out = {};
  for (const p of posts) {
    for (const [pf, r] of Object.entries(p.results || {})) {
      const i = r && r.insights;
      if (!i) continue;
      const o = (out[pf] = out[pf] || { posts: 0, reach: 0, likes: 0, comments: 0, shares: 0, saves: 0 });
      o.posts += 1; o.reach += i.reach || i.views || 0; o.likes += i.likes || 0;
      o.comments += i.comments || 0; o.shares += i.shares || 0; o.saves += i.saves || 0;
    }
  }
  return Object.entries(out).map(([platform, o]) => ({ platform, ...o, avgReach: Math.round(o.reach / o.posts),
    score: Math.round(((o.likes + 2 * o.comments + 3 * o.shares + 3 * o.saves) / Math.max(o.reach, 1)) * 1000) / 10 }));
}

(async () => {
  const b = await db.doc(`brands/${brandId}`).get();
  if (!b.exists) throw new Error(`No brand ${brandId}`);
  const brand = b.data();
  const since = new Date(Date.now() - days * 86400000).toISOString();
  const snap = await db.collection('socialPosts').where('brandId', '==', brandId).limit(400).get();
  const rows = snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((p) => String(p.createdAt || p.scheduledAt || '') >= since)
    .map((p) => ({
      id: p.id,
      title: p.title,
      format: p.format,
      angle: p.angle || null,
      status: p.status,
      date: p.scheduledAt || p.createdAt,
      hook: String(p.instagramCaption || p.facebookText || p.caption || '').split('\n')[0].slice(0, 120),
      urls: Object.values(p.results || {}).map((r) => r && r.postUrl).filter(Boolean),
      stats: score(p),
    }));
  const scored = rows.filter((r) => r.stats).sort((a, c) => c.stats.score - a.stats.score);
  // Part G: learning from every past post, what people ask, who follows us (built daily by the scheduler).
  const meta = async (id) => { const s = await db.doc(`brands/${brandId}/meta/${id}`).get(); return s.exists ? s.data() : null; };
  const [learn, ask, audience] = [await meta('learnReport'), await meta('askSignals'), await meta('audience')];
  console.log(JSON.stringify({
    brand: {
      id: brandId, name: brand.name, industry: brand.industryLabel, website: brand.website || null,
      cta: brand.cta, leadKeywords: brand.leadKeywords || [], locations: brand.locations || [],
      whatsapp: brand.whatsappNumber ? 'set' : 'none', banned: (brand.creative || {}).bannedPhrases || [],
      dailyPostTopics: brand.dailyPostTopics || [], dailyArticleTopics: brand.dailyArticleTopics || [],
      dmKeywords: (brand.commentAutomationRules || []).map((r) => r.keyword),
    },
    window: { days, since, posts: rows.length, withStats: scored.length },
    top: scored.slice(0, 5),
    bottom: scored.slice(-5).reverse(),
    byFormat: group(rows, 'format'),
    byAngle: group(rows, 'angle'),
    byPlatform: byPlatform(snap.docs.map((x) => x.data()).filter((p) => String(p.createdAt || p.scheduledAt || '') >= since)),
    recentHooks: rows.slice(0, 15).map((r) => r.hook),
    learn: learn || 'not built yet (the scheduler imports past posts first)',
    askSignals: ask ? ask.signals : [],
    audience: audience || null,
  }, null, 2));
  process.exit(0);
})().catch((e) => { console.error(String(e && e.message || e)); process.exit(1); });
