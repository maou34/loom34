// Aperçus de partage (Facebook, Instagram, WhatsApp, Messenger, LinkedIn…).
// -----------------------------------------------------------------------------
// Le site est une application JavaScript : les balises Open Graph propres à un
// article ou un événement (titre, résumé, bannière) ne sont posées qu'une fois la
// page exécutée dans le navigateur (useSEO). Les robots des réseaux sociaux
// n'exécutent pas le JavaScript : ils ne voyaient que les balises fixes de
// index.html, donc le logo LOOM.
//
// Ici : GET /share/articles/:slug et /share/events/:slug renvoient le même
// index.html que le site (dist/index.html, produit par le build), avec ces
// balises déjà remplies pour l'article ou l'événement. nginx n'envoie ici que
// les robots de partage (selon leur User-Agent) ; les visiteurs continuent de
// recevoir dist/index.html directement. Voir deploy/nginx-apercu-partage.md.
//
// Lecture avec la clé publique (anon) : seuls les contenus publiés sont visibles
// (règle RLS « brouillons réservés aux admins »), comme sur le site.

import path from 'path';
import { promises as fsp } from 'fs';

const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '';
const SITE_URL = (process.env.SITE_URL || 'https://lgbt-loom.fr').replace(/\/+$/, '');
const INDEX_HTML = process.env.SHARE_INDEX_HTML || path.resolve(process.cwd(), 'dist', 'index.html');

const CACHE_TTL_MS = 5 * 60_000;
const DESCRIPTION_MAX = 200;
const SLUG = /^[a-z0-9][a-z0-9-]{0,150}$/i;

const escapeAttr = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Même règle que stripMarkdown() (src/lib/markdown.ts) : texte brut pour un résumé. */
function stripMarkdown(markdown) {
  return String(markdown ?? '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(\*|_)(.*?)\1/g, '$2')
    .replace(/`{1,3}[^`]*`{1,3}/g, '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^>\s?/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/(\r\n|\r|\n)+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const truncate = (s, max) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);

/**
 * Adresse absolue de l'image : les photos (/gallery/…) sont servies sous le
 * domaine du site (nginx les relaie au serveur d'images), les autres chemins
 * sont des fichiers du site lui-même (logo par défaut des événements importés).
 */
function absoluteImage(image) {
  const value = String(image ?? '').trim();
  if (!value) return `${SITE_URL}/loom_logo_round.png`;
  if (/^https?:\/\//i.test(value)) return value;
  return `${SITE_URL}${value.startsWith('/') ? '' : '/'}${encodeURI(value)}`;
}

const frenchDate = (iso) => {
  const [y, m, d] = String(iso).split('-').map(Number);
  if (!y || !m || !d) return '';
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
};

// --- Lecture des contenus ---------------------------------------------------------

const cache = new Map();

async function fetchRow(kind, slug) {
  const key = `${kind}/${slug}`;
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.row;
  const select = kind === 'articles' ? 'title,excerpt,content,image,slug' : 'title,description,image,slug,date,time,location';
  const url = `${SUPABASE_URL}/rest/v1/${kind}?select=${select}&slug=eq.${encodeURIComponent(slug)}&published=eq.true&limit=1`;
  const res = await fetch(url, { headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` }, signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`Supabase HTTP ${res.status}`);
  const row = (await res.json())[0] ?? null;
  cache.set(key, { row, expires: Date.now() + CACHE_TTL_MS });
  if (cache.size > 500) cache.delete(cache.keys().next().value);
  return row;
}

function metaFor(kind, row) {
  const pageUrl = `${SITE_URL}/${kind}/${encodeURIComponent(row.slug)}`;
  if (kind === 'articles') {
    const description = truncate(stripMarkdown(row.excerpt) || stripMarkdown(row.content), DESCRIPTION_MAX);
    return { title: row.title, description, image: absoluteImage(row.image), url: pageUrl, type: 'article' };
  }
  const when = [frenchDate(row.date), row.time?.trim()].filter(Boolean).join(' · ');
  const intro = [when, row.location?.trim()].filter(Boolean).join(' — ');
  const text = stripMarkdown(row.description);
  const description = truncate([intro, text].filter(Boolean).join('. '), DESCRIPTION_MAX);
  return { title: row.title, description, image: absoluteImage(row.image), url: pageUrl, type: 'website' };
}

// --- Réécriture de index.html ------------------------------------------------------

let indexCache = { mtimeMs: 0, html: '' };
async function readIndex() {
  const stat = await fsp.stat(INDEX_HTML);
  if (stat.mtimeMs !== indexCache.mtimeMs) indexCache = { mtimeMs: stat.mtimeMs, html: await fsp.readFile(INDEX_HTML, 'utf8') };
  return indexCache.html;
}

/** Remplace le contenu d'une balise <meta> existante (property= ou name=), sinon l'ajoute avant </head>. */
function setMeta(html, attr, key, value) {
  const re = new RegExp(`<meta\\s+${attr}="${key.replace(/[.:]/g, '\\$&')}"\\s+content="[^"]*"\\s*/?>`, 'i');
  const tag = `<meta ${attr}="${key}" content="${escapeAttr(value)}" />`;
  return re.test(html) ? html.replace(re, tag) : html.replace('</head>', `    ${tag}\n  </head>`);
}

export function injectMeta(html, meta) {
  const title = `${meta.title} | LOOM`;
  let out = html.replace(/<title>[^<]*<\/title>/i, `<title>${escapeAttr(title)}</title>`);
  out = setMeta(out, 'name', 'description', meta.description);
  for (const [k, v] of [
    ['og:type', meta.type],
    ['og:url', meta.url],
    ['og:title', meta.title],
    ['og:description', meta.description],
    ['og:image', meta.image],
    ['og:image:alt', meta.title],
    ['twitter:url', meta.url],
    ['twitter:title', meta.title],
    ['twitter:description', meta.description],
    ['twitter:image', meta.image],
  ]) {
    out = setMeta(out, 'property', k, v);
  }
  // Adresse canonique : celle de la page, pas l'accueil
  out = out.replace(/<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i, `<link rel="canonical" href="${escapeAttr(meta.url)}" />`);
  return out;
}

export function registerSharePreview(app) {
  app.get('/share/:kind/:slug', async (req, res) => {
    const { kind, slug } = req.params;
    let html;
    try {
      html = await readIndex();
    } catch (err) {
      console.error('Aperçu de partage : index.html illisible', INDEX_HTML, err.message);
      return res.redirect(302, `${SITE_URL}/${kind === 'events' ? 'events' : 'articles'}/${encodeURIComponent(slug)}`);
    }
    res.set('Cache-Control', 'public, max-age=300');
    res.type('html');
    // Page inconnue, non publiée, ou base injoignable : la page du site telle quelle (logo LOOM)
    if (!['articles', 'events'].includes(kind) || !SLUG.test(slug) || !SUPABASE_URL || !SUPABASE_ANON_KEY) return res.send(html);
    try {
      const row = await fetchRow(kind, slug);
      if (!row) return res.status(404).send(html);
      return res.send(injectMeta(html, metaFor(kind, row)));
    } catch (err) {
      console.warn('Aperçu de partage :', kind, slug, err.message);
      return res.send(html);
    }
  });
}
