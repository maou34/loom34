/**
 * HTML de l'e-mail « Bearsletter » (SPEC § 3.10, maquette vitrine/Newsletter.dc.html).
 *
 * Un e-mail n'est pas une page web : tableaux HTML + styles inline, largeur
 * 600 px, police de repli Arial, pas de flex/grid ni de dégradé (le liseré aux
 * couleurs du drapeau bear est une rangée de cellules). Les images ont un alt.
 *
 * Le même HTML sert à l'aperçu de l'admin (iframe) et à l'envoi : il est
 * enregistré dans newsletter_campaigns.html et l'Edge Function newsletter-send
 * n'a plus qu'à remplacer deux marqueurs :
 *   {{UNSUBSCRIBE_URL}} : lien de désinscription (obligatoire) ;
 *   <!--mirror-->…<!--/mirror--> : lien « Voir dans le navigateur » (retiré si
 *   le service d'envoi n'en fournit pas).
 */
import type { NewsletterBlock } from "./blocks";
import { markdownToEmailHtml } from "./markdown";
import { eventCity } from "@/lib/eventPlace";
import type { RegularMeetup } from "@/lib/regularMeetups";

export type NlEvent = {
  id: string;
  title: string;
  slug: string;
  date: string;
  time: string | null;
  location: string | null;
  image: string | null;
  description: string | null;
  /** Lien « Réserver » : formulaire HelloAsso, sinon lien d'inscription, sinon la page de l'événement */
  bookingUrl: string;
  /** Page de l'événement sur le site */
  pageUrl: string;
  /** Inscription possible : billetterie HelloAsso ou lien d'inscription externe */
  bookable: boolean;
  /** Code adhérent (table privée event_member_codes) */
  code: string | null;
};
export type NlArticle = { id: string; title: string; slug: string; excerpt: string | null; image: string | null };
export type NlPartner = { id: string; name: string; logo: string | null };

export type RenderContext = {
  /** Adresse du site (liens, logo) */
  origin: string;
  events: NlEvent[];
  articles: NlArticle[];
  partners: NlPartner[];
  /** Rendez-vous réguliers (admin Événements) */
  meetups: RegularMeetup[];
  membershipUrl: string;
  shopUrl: string;
  /** Chemin relatif (/gallery/…) → URL absolue de l'image */
  imageUrl: (path: string) => string;
};

export type RenderInput = { subject: string; preheader: string; periodLabel: string; blocks: NewsletterBlock[] };

export const UNSUBSCRIBE_PLACEHOLDER = "{{UNSUBSCRIBE_URL}}";

// Couleurs de la maquette (l'e-mail ne suit pas le mode nuit du site)
const C = {
  page: "#EFE7DC",
  card: "#FBF8F2",
  dark: "#2A1A0C",
  brown: "#623804",
  ink: "#1F1A16",
  ink2: "#3D3530",
  muted: "#6B625A",
  accent: "#A84D00",
  yellow: "#FEDD63",
  codeBg: "#FFF6D6",
  codeBorder: "#E0B300",
  codeLabel: "#8A3B00",
  border: "#E9E4DD",
  freeBg: "#E7F2E3",
  freeFg: "#2F6B2F",
  footer: "#CDBBA6",
  /** En-tête : même brun que le pied de l'e-mail */
  header: "#2A1A0C",
};
const FONT = "Figtree, Arial, Helvetica, sans-serif";
const FLAG = ["#623804", "#D56300", "#FEDD63", "#FEE6B8", "#FFFFFF", "#555555", "#000000"];

export const esc = (s: string | null | undefined) =>
  (s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** Seuls les liens http(s), mailto et ancres passent ; le reste devient « # ». */
const safeUrl = (url: string | null | undefined) => {
  const u = (url ?? "").trim();
  return /^(https?:\/\/|mailto:|#)/i.test(u) ? esc(u) : "#";
};

/** Texte saisi dans l'éditeur Markdown → HTML d'e-mail (cf. markdown.tsx). */
const richText = (text: string, color: string = C.ink2, size = 16) => markdownToEmailHtml(text, { color, size });

/** Premier paragraphe d'une description Markdown, en texte brut et court. */
function plainExcerpt(markdown: string | null, max = 180): string {
  const text = (markdown ?? "")
    .split(/\n\s*\n/)[0]
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`#>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

const eventDay = (date: string) => {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const longDate = (date: string, time: string | null) => {
  const label = eventDay(date).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
  return time?.trim() ? `${label} · ${time.trim()}` : label;
};

const button = (label: string, href: string, opts: { bg?: string; fg?: string; border?: string; size?: number; cls?: string } = {}) => {
  const bg = opts.bg ?? C.brown;
  const fg = opts.fg ?? "#FFFFFF";
  const border = opts.border ? `border:1.5px solid ${opts.border};` : "";
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="border-radius:999px;background:${bg};${border}"><a href="${safeUrl(href)}"${opts.cls ? ` class="${opts.cls}"` : ""} style="display:inline-block;padding:12px 22px;font-family:${FONT};font-size:${opts.size ?? 15}px;font-weight:800;color:${fg};text-decoration:none;border-radius:999px">${esc(label)}</a></td></tr></table>`;
};

const section = (inner: string, padding = "24px 32px 8px") => `<tr><td class="nl-pad" style="padding:${padding}">${inner}</td></tr>`;

const eyebrow = (text: string, color: string = C.accent) =>
  `<p style="margin:0 0 12px;font-family:${FONT};font-size:13px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;color:${color}">${esc(text)}</p>`;

const flagStripe = () =>
  `<tr><td style="padding:0;line-height:0;font-size:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>${FLAG.map(
    (c) => `<td height="6" style="height:6px;background:${c};line-height:6px;font-size:0">&nbsp;</td>`,
  ).join("")}</tr></table></td></tr>`;

const codeBox = (code: string) =>
  `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="padding:8px 14px;border-radius:12px;border:2px dashed ${C.codeBorder};background:${C.codeBg}"><span style="display:block;font-family:${FONT};font-size:11px;font-weight:800;letter-spacing:0.06em;color:${C.codeLabel}">CODE ADHÉRENT</span><span style="display:block;font-family:${FONT};font-size:20px;font-weight:800;letter-spacing:0.06em;color:${C.dark}">${esc(code)}</span></td></tr></table>`;

function renderFeatured(block: Extract<NewsletterBlock, { type: "featured" }>, ctx: RenderContext): string {
  const ev = ctx.events.find((e) => e.id === block.eventId);
  if (!ev) return "";
  // Sans inscription (ni HelloAsso, ni lien, ni code à utiliser) : « Voir l'événement » vers sa page
  const cta = ev.bookable || (block.showCode && ev.code) ? { label: "Je réserve ma place", url: ev.bookingUrl } : { label: "Voir l'événement", url: ev.pageUrl };
  const img = ev.image
    ? `<tr><td style="padding:0"><a href="${safeUrl(cta.url)}"><img src="${safeUrl(ctx.imageUrl(ev.image))}" alt="${esc(`Affiche : ${ev.title}`)}" width="536" style="display:block;width:100%;max-width:536px;height:auto;border:0"></a></td></tr>`
    : "";
  const text = block.text.trim() ? richText(block.text, C.ink2, 15) : `<p style="margin:0 0 10px;font-family:${FONT};font-size:15px;line-height:1.55;color:${C.ink2}">${esc(plainExcerpt(ev.description))}</p>`;
  const code = block.showCode && ev.code ? `<td style="padding-left:12px" valign="middle">${codeBox(ev.code)}</td>` : "";
  return section(
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#FFFFFF;border:1px solid ${C.border};border-radius:18px;overflow:hidden;border-collapse:separate">
      ${img}
      <tr><td style="padding:22px 24px 24px">
        <p style="margin:0 0 6px"><span style="display:inline-block;font-family:${FONT};font-size:12px;font-weight:800;padding:4px 12px;border-radius:999px;background:${C.yellow};color:${C.dark}">À NE PAS MANQUER</span></p>
        <p style="margin:0 0 6px;font-family:${FONT};font-size:13px;font-weight:800;letter-spacing:0.05em;text-transform:uppercase;color:${C.accent}">${esc(longDate(ev.date, ev.time))}</p>
        <p style="margin:0 0 10px;font-family:${FONT};font-size:26px;line-height:1.15;font-weight:800;color:${C.ink}">${esc(ev.title)}</p>
        ${text}
        ${ev.location ? `<p style="margin:0 0 14px;font-family:${FONT};font-size:15px;color:${C.muted}">📍 ${esc(ev.location)}</p>` : ""}
        <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td valign="middle">${button(cta.label, cta.url)}</td>${code}</tr></table>
      </td></tr>
    </table>`,
    "20px 32px 8px",
  );
}

/** Événements de la période, plus ceux ajoutés à la main (autre date), par date. */
/**
 * Lieu court pour les téléphones : « Bar Fictif · Montpellier » au lieu de
 * l'adresse complète (nom du lieu = ce qui précède la première virgule ou « - »).
 */
export function shortPlace(location: string | null): string {
  const loc = (location ?? "").trim();
  if (!loc) return "";
  const city = eventCity(loc);
  const venue = loc.split(/\s[-–]\s|,/)[0].trim();
  const venueOk = venue && !/\d/.test(venue) && venue.length <= 40 && venue !== loc;
  if (venueOk && city && !venue.toLowerCase().includes(city.toLowerCase())) return `${venue} · ${city}`;
  if (venueOk) return venue;
  return city ?? loc;
}

export function agendaEvents(block: Extract<NewsletterBlock, { type: "agenda" }>, events: NlEvent[]): NlEvent[] {
  return events
    .filter((e) => (e.date >= block.from && e.date <= block.to) || block.extra.includes(e.id))
    .sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? "").localeCompare(b.time ?? ""));
}

/**
 * Conditions affichées sous un événement quand la case est cochée dans l'éditeur :
 * la phrase sur le code seulement si l'événement en montre un.
 */
export function eventConditions(e: NlEvent, showCodes: boolean): string {
  return `${showCodes && e.code ? "Le code adhérent se saisit au moment du paiement. " : ""}Toute consommation en dehors de la formule se règle directement auprès de l'établissement.`;
}

function renderAgenda(block: Extract<NewsletterBlock, { type: "agenda" }>, ctx: RenderContext): string {
  const items = agendaEvents(block, ctx.events).filter((e) => !block.excluded.includes(e.id));
  if (items.length === 0) return "";
  const rows = items
    .map((e) => {
      const d = eventDay(e.date);
      const bookable = e.bookable || (block.showCodes && !!e.code);
      const dateBg = bookable ? C.brown : "#FEE6B8";
      const dateFg = bookable ? "#FFFFFF" : C.dark;
      const dow = d.toLocaleDateString("fr-FR", { weekday: "short" }).toUpperCase();
      const mon = d.toLocaleDateString("fr-FR", { month: "short" }).toUpperCase();
      const meta = [e.time?.trim(), e.location?.trim()].filter(Boolean).join(" · ");
      const metaShort = [e.time?.trim(), shortPlace(e.location)].filter(Boolean).join(" · ");
      const note = block.notes[e.id]?.trim();
      const conditions = block.conditions.includes(e.id) ? eventConditions(e, block.showCodes) : "";
      const chips = [
        block.showCodes && e.code
          ? `<span style="display:inline-block;margin-top:6px;font-family:${FONT};font-size:12px;font-weight:800;padding:3px 10px;border-radius:8px;border:1.5px dashed ${C.codeBorder};background:${C.codeBg};color:${C.dark};white-space:nowrap">Code : ${esc(e.code)}</span>`
          : "",
        note
          ? `<span style="display:inline-block;margin-top:6px;font-family:${FONT};font-size:12px;font-weight:700;padding:3px 10px;border-radius:999px;background:${C.freeBg};color:${C.freeFg}">${esc(note)}</span>`
          : "",
      ].join(" ");
      const thumb = e.image
        ? `<td class="nl-thumb" width="72" valign="middle" style="padding-left:12px"><img src="${safeUrl(ctx.imageUrl(e.image))}" alt="" width="72" height="72" style="display:block;width:72px;height:72px;border-radius:12px;object-fit:cover;border:0"></td>`
        : "";
      const book = bookable
        ? `<td width="1" valign="middle" style="padding-left:10px">${button("Réserver", e.bookingUrl, { size: 14, cls: "nl-btn" })}</td>`
        : "";
      return `<tr><td style="padding:0 0 10px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#FFFFFF;border:1px solid ${C.border};border-radius:16px;border-collapse:separate"><tr><td style="padding:12px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
        <td width="56" valign="middle" align="center" style="width:56px;padding:6px 0;border-radius:12px;background:${dateBg};color:${dateFg};font-family:${FONT};line-height:1.1">
          <span style="display:block;font-size:11px;font-weight:800">${esc(dow)}</span><span style="display:block;font-size:22px;font-weight:800">${d.getDate()}</span><span style="display:block;font-size:11px;font-weight:700">${esc(mon)}</span>
        </td>
        ${thumb}
        <td valign="middle" style="padding-left:14px;font-family:${FONT}">
          <a href="${safeUrl(e.bookingUrl)}" style="display:block;font-size:16px;font-weight:800;line-height:1.25;color:${C.ink};text-decoration:none">${esc(e.title)}</a>
          ${meta ? `<span class="nl-desk" style="display:block;font-size:14px;color:${C.muted}">${esc(meta)}</span>` : ""}
          ${metaShort ? `<span class="nl-mob" style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:14px;color:${C.muted}">${esc(metaShort)}</span>` : ""}
          ${chips.trim()}
          ${conditions ? `<span style="display:block;margin-top:6px;font-size:12px;line-height:1.45;color:${C.muted}">${esc(conditions)}</span>` : ""}
        </td>
        ${book}
      </tr></table></td></tr></table></td></tr>`;
    })
    .join("");
  return section(`${eyebrow("Nos rendez-vous")}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows}</table>`);
}

/** Partenaires dont le logo est affiché : ceux choisis, sinon les 6 premiers ayant un logo. */
export function perksPartners(block: Extract<NewsletterBlock, { type: "perks" }>, partners: NlPartner[]): NlPartner[] {
  return block.partnerIds === null ? partners.filter((p) => p.logo).slice(0, 6) : partners.filter((p) => block.partnerIds!.includes(p.id));
}

const LOGOS_PER_ROW = 6;

function renderPerks(block: Extract<NewsletterBlock, { type: "perks" }>, ctx: RenderContext): string {
  const perks = block.perks.filter((p) => p.text.trim());
  // Deux avantages par ligne, cases de même hauteur : émoji dans sa colonne, texte centré à côté
  const perkCell = (p: { icon: string; text: string }) =>
    `<td class="nl-col" width="50%" valign="top" style="padding:5px;height:100%"><table role="presentation" width="100%" height="64" cellpadding="0" cellspacing="0" border="0" style="height:64px;border-radius:12px;background:#7A4A16;border-collapse:separate"><tr>
      <td width="40" align="center" valign="middle" style="width:40px;padding-left:10px;font-size:22px;line-height:1">${esc(p.icon)}</td>
      <td valign="middle" style="padding:8px 12px 8px 8px;font-family:${FONT};font-size:15px;line-height:1.3;color:#F3E3CC">${esc(p.text)}</td>
    </tr></table></td>`;
  const perkRows: string[] = [];
  for (let i = 0; i < perks.length; i += 2) {
    const pair = perks.slice(i, i + 2);
    perkRows.push(`<tr>${pair.map(perkCell).join("")}${pair.length === 1 ? '<td width="50%"></td>' : ""}</tr>`);
  }
  const shown = perksPartners(block, ctx.partners);
  const tile = (p: NlPartner) =>
    `<td class="nl-logo" width="16%" align="center" valign="middle" style="padding:4px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td class="nl-logo-tile" align="center" valign="middle" height="72" style="height:72px;border-radius:12px;background:#FFFFFF;padding:0;overflow:hidden">${
      p.logo
        ? // Toute la largeur de la carte, sans déformer : max-width 100 % + max-height = hauteur de la carte (width="72" pour Outlook, qui ignore max-*)
          `<img src="${safeUrl(ctx.imageUrl(p.logo))}" alt="${esc(p.name)}" width="72" class="nl-logo-img" style="display:block;margin:0 auto;width:auto;height:auto;max-width:100%;max-height:72px;border:0;border-radius:12px">`
        : `<span class="nl-logo-name" style="font-family:${FONT};font-size:11px;font-weight:700;line-height:1.2;color:${C.dark}">${esc(p.name)}</span>`
    }</td></tr></table></td>`;
  const logoRows: string[] = [];
  for (let i = 0; i < shown.length; i += LOGOS_PER_ROW) {
    const row = shown.slice(i, i + LOGOS_PER_ROW);
    logoRows.push(`<tr>${row.map(tile).join("")}${'<td width="16%" style="padding:4px"></td>'.repeat(LOGOS_PER_ROW - row.length)}</tr>`);
  }
  const logoBlock = shown.length
    ? `${eyebrow(block.partnersTitle || "Nos partenaires", C.yellow)}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${logoRows.join("")}</table>`
    : "";
  return section(
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.brown};border-radius:18px;border-collapse:separate"><tr><td style="padding:24px 19px">
      <p style="margin:0 5px 10px;font-family:${FONT};font-size:22px;font-weight:800;color:#FFFFFF">Votre carte LOOM, c'est…</p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${perkRows.join("")}</table>
      <div style="height:14px;line-height:14px;font-size:0">&nbsp;</div>
      <div style="padding:0 5px">${logoBlock}</div>
      <div style="height:16px;line-height:16px;font-size:0">&nbsp;</div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" style="border-radius:999px;background:${C.yellow}"><a href="${safeUrl(`${ctx.origin}/partners`)}" style="display:block;padding:13px 18px;font-family:${FONT};font-size:15px;font-weight:800;color:${C.dark};text-decoration:none">${esc(block.buttonLabel.trim() || "Nos partenaires et avantages →")}</a></td></tr></table>
    </td></tr></table>`,
  );
}

function renderMeetups(block: Extract<NewsletterBlock, { type: "meetups" }>, ctx: RenderContext): string {
  if (ctx.meetups.length === 0) return "";
  const rows = ctx.meetups
    .map((m) => {
      const when = [m.day, m.time].filter(Boolean).map(esc).join("<br>");
      return `<tr><td style="padding:0 0 10px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#FFFFFF;border:1px solid ${C.border};border-radius:16px;border-collapse:separate"><tr>
        <td width="110" valign="middle" style="width:110px;padding:12px 0 12px 12px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" style="padding:8px 6px;border-radius:12px;background:#FEE6B8;font-family:${FONT};font-size:13px;font-weight:800;line-height:1.25;color:${C.dark}">${when}</td></tr></table></td>
        <td valign="middle" style="padding:12px 14px;font-family:${FONT}">
          <span style="display:block;font-size:16px;font-weight:800;line-height:1.25;color:${C.ink}">${esc(m.title)}</span>
          ${m.text ? `<span style="display:block;margin-top:2px;font-size:14px;line-height:1.4;color:${C.muted}">${esc(m.text)}</span>` : ""}
        </td>
      </tr></table></td></tr>`;
    })
    .join("");
  return section(
    `${eyebrow(block.title || "Nos rendez-vous réguliers")}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows}</table>
    <p style="margin:4px 4px 0;font-family:${FONT};font-size:13px;line-height:1.5;color:${C.muted}">Entrée libre, chaque mois, sans réservation.</p>`,
  );
}

function renderShop(block: Extract<NewsletterBlock, { type: "shop" }>, ctx: RenderContext): string {
  const visual = block.image
    ? `<img src="${safeUrl(ctx.imageUrl(block.image))}" alt="${esc(block.title)}" width="120" height="120" class="nl-shop-img" style="display:block;width:120px;height:120px;border-radius:14px;object-fit:cover;border:0">`
    : `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td class="nl-shop-img" width="120" height="120" align="center" valign="middle" style="width:120px;height:120px;border-radius:14px;background:#FEE6B8;font-size:52px">👕</td></tr></table>`;
  const prices = [block.priceFr && `${esc(block.priceFr)} <span style="font-weight:400;color:${C.muted}">France</span>`, block.priceEu && `${esc(block.priceEu)} <span style="font-weight:400;color:${C.muted}">UE</span>`]
    .filter(Boolean)
    .join(" · ");
  return section(
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#FFFFFF;border:1px solid ${C.border};border-radius:18px;border-collapse:separate"><tr>
      <td class="nl-shop-visual" width="120" valign="middle" style="padding:20px 0 20px 20px">${visual}</td>
      <td class="nl-shop-text" valign="middle" style="padding:20px;font-family:${FONT}">
        <p style="margin:0 0 6px;font-size:20px;font-weight:800;color:${C.ink}">${esc(block.title)}</p>
        ${block.text.trim() ? richText(block.text, C.ink2, 15) : ""}
        ${prices ? `<p style="margin:0 0 10px;font-size:15px;font-weight:700;color:${C.ink}">${prices}</p>` : ""}
        ${button("Je craque", block.url || ctx.shopUrl, { bg: "#FFFFFF", fg: C.dark, border: C.brown, size: 15 })}
      </td>
    </tr></table>`,
  );
}

function renderArticle(block: Extract<NewsletterBlock, { type: "article" }>, ctx: RenderContext): string {
  const a = ctx.articles.find((x) => x.id === block.articleId);
  if (!a) return "";
  const url = `${ctx.origin}/articles/${encodeURIComponent(a.slug)}`;
  return section(
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#FFFFFF;border:1px solid ${C.border};border-radius:18px;overflow:hidden;border-collapse:separate">
      ${a.image ? `<tr><td style="padding:0"><a href="${safeUrl(url)}"><img src="${safeUrl(ctx.imageUrl(a.image))}" alt="" width="536" style="display:block;width:100%;max-width:536px;height:auto;border:0"></a></td></tr>` : ""}
      <tr><td style="padding:20px 24px 24px;font-family:${FONT}">
        ${eyebrow("À lire")}
        <p style="margin:0 0 8px;font-size:22px;line-height:1.2;font-weight:800;color:${C.ink}">${esc(a.title)}</p>
        ${a.excerpt ? `<p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:${C.ink2}">${esc(a.excerpt)}</p>` : ""}
        ${button("Lire l'article", url, { size: 14 })}
      </td></tr>
    </table>`,
  );
}

function renderBlock(block: NewsletterBlock, ctx: RenderContext): string {
  switch (block.type) {
    case "edito":
      if (!block.title.trim() && !block.text.trim()) return "";
      return section(
        `${block.title.trim() ? `<p style="margin:0 0 8px;font-family:${FONT};font-size:22px;font-weight:800;color:${C.ink}">${esc(block.title)}</p>` : ""}${richText(block.text)}`,
        "28px 32px 4px",
      );
    case "featured":
      return renderFeatured(block, ctx);
    case "agenda":
      return renderAgenda(block, ctx);
    case "meetups":
      return renderMeetups(block, ctx);
    case "perks":
      return renderPerks(block, ctx);
    case "shop":
      return renderShop(block, ctx);
    case "signature":
      return `<tr><td class="nl-pad" align="center" style="padding:28px 32px 32px;text-align:center">
        <p style="margin:0;font-family:${FONT};font-size:18px;font-weight:700;color:${C.ink}">${esc(block.line1)}</p>
        ${block.line2.trim() ? `<p style="margin:4px 0 0;font-family:${FONT};font-size:16px;color:${C.muted}">${esc(block.line2)}</p>` : ""}
        ${block.team.trim() ? `<p style="margin:14px 0 18px;font-family:${FONT};font-size:16px;font-weight:800;color:${C.brown}">${esc(block.team)}</p>` : ""}
        ${block.cta.trim() ? `<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td>${button(block.cta, ctx.membershipUrl)}</td></tr></table>` : ""}
      </td></tr>`;
    case "text":
      if (!block.title.trim() && !block.text.trim()) return "";
      return section(
        `${block.title.trim() ? `<p style="margin:0 0 8px;font-family:${FONT};font-size:20px;font-weight:800;color:${C.ink}">${esc(block.title)}</p>` : ""}${richText(block.text)}`,
      );
    case "article":
      return renderArticle(block, ctx);
    case "image": {
      if (!block.image) return "";
      const img = `<img src="${safeUrl(ctx.imageUrl(block.image))}" alt="${esc(block.alt)}" width="536" style="display:block;width:100%;max-width:536px;height:auto;border:0;border-radius:18px">`;
      return section(block.link.trim() ? `<a href="${safeUrl(block.link)}">${img}</a>` : img);
    }
    case "button":
      if (!block.label.trim()) return "";
      return section(`<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td>${button(block.label, block.url)}</td></tr></table>`);
  }
}

/** E-mail complet (document HTML autonome). */
export function renderNewsletter(input: RenderInput, ctx: RenderContext): string {
  const body = input.blocks.map((b) => renderBlock(b, ctx)).join("\n");
  const logo = `${ctx.origin}/loom_logo_square.jpg`;
  const social = [
    ["Instagram", "https://www.instagram.com/loom_ours_34/"],
    ["Facebook", "https://www.facebook.com/groups/1868760663424464/"],
    ["lgbt-loom.fr", ctx.origin],
  ]
    .map(
      ([label, href]) =>
        `<td style="padding:0 5px"><a href="${safeUrl(href)}" style="display:inline-block;padding:9px 14px;border-radius:999px;background:#45311F;font-family:${FONT};font-size:13px;font-weight:700;color:#FFFFFF;text-decoration:none">${esc(label)}</a></td>`,
    )
    .join("");
  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<title>${esc(input.subject || "La Bearsletter")}</title>
<style>
  body { margin: 0; padding: 0; }
  img { -ms-interpolation-mode: bicubic; }
  @media (max-width: 480px) {
    .nl-outer { padding: 12px 0 !important; }
    .nl-pad { padding-left: 16px !important; padding-right: 16px !important; }
    .nl-thumb { display: none !important; }
    /* Agenda : lieu court, bouton plus compact */
    .nl-desk { display: none !important; }
    .nl-mob { display: block !important; max-height: none !important; overflow: visible !important; }
    .nl-btn { padding: 10px 14px !important; font-size: 13px !important; }
    /* Boutique : la photo reste, en plus petit */
    .nl-shop-visual { width: 84px !important; padding: 16px 0 16px 14px !important; }
    .nl-shop-img { width: 84px !important; height: 84px !important; font-size: 36px !important; }
    .nl-shop-text { padding: 16px 14px !important; }
    /* Avantages de la carte : une seule colonne ; logos plus petits (6 par ligne) */
    .nl-col { display: block !important; width: 100% !important; box-sizing: border-box; }
    .nl-logo { padding: 2px !important; }
    .nl-logo-tile { height: 46px !important; padding: 0 !important; border-radius: 8px !important; }
    .nl-logo-img { max-width: 100% !important; max-height: 46px !important; border-radius: 8px !important; }
    .nl-logo-name { font-size: 8px !important; }
  }
</style>
</head>
<body style="margin:0;padding:0;background:${C.page}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${esc(input.preheader)}${"&#847;&zwnj;&nbsp;".repeat(40)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.page}">
<tr><td class="nl-outer" align="center" style="padding:28px 12px">
  <p style="margin:0 0 12px;font-family:${FONT};font-size:12px;color:${C.muted};text-align:center">${esc(input.preheader)}<!--mirror-->${input.preheader.trim() ? " · " : ""}<a href="{{MIRROR_URL}}" style="color:${C.muted}">Voir dans le navigateur</a><!--/mirror--></p>
  <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:${C.card};border-radius:20px;overflow:hidden;border-collapse:separate">
    <tr><td class="nl-pad" style="background:${C.header};padding:28px 32px 26px">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
        <td width="64" valign="middle"><img src="${safeUrl(logo)}" alt="LOOM" width="64" height="64" style="display:block;width:64px;height:64px;border-radius:16px;border:0"></td>
        <td valign="middle" style="padding-left:18px;font-family:${FONT}">
          ${input.periodLabel.trim() ? `<span style="display:block;font-size:13px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;color:${C.yellow}">${esc(input.periodLabel)}</span>` : ""}
          <span style="display:block;font-size:34px;line-height:1.1;font-weight:800;color:#FFFFFF">La Bearsletter</span>
        </td>
      </tr></table>
    </td></tr>
    ${flagStripe()}
    ${body}
    ${flagStripe()}
    <tr><td class="nl-pad" align="center" style="background:${C.dark};padding:24px 32px;text-align:center;font-family:${FONT};font-size:13px;line-height:1.6;color:${C.footer}">
      <table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto 14px"><tr>${social}</tr></table>
      <strong style="color:#FFFFFF">LOOM – Les Ours Occitanie Montpellier</strong><br>
      49 rue du Faubourg Saint-Jaumes, 34000&nbsp;Montpellier<br><br>
      Vous recevez cet e-mail car vous êtes adhérent de LOOM. Les codes adhérents sont réservés aux membres de l'association : merci de ne pas les partager.<br>
      <a href="${UNSUBSCRIBE_PLACEHOLDER}" style="color:${C.yellow}">Se désinscrire</a>
    </td></tr>
  </table>
</td></tr>
</table>
</body>
</html>`;
}
