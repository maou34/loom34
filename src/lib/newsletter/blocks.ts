/**
 * Blocs d'une newsletter « Bearsletter » (SPEC § 3.10 et § 4.3), stockés en JSON
 * dans newsletter_campaigns.blocks. L'ordre du tableau est l'ordre de l'e-mail.
 * L'en-tête (logo, période, titre) et le pied (réseaux, adresse, désinscription)
 * ne sont pas des blocs : ils sont toujours présents.
 */
export type EditoBlock = { id: string; type: "edito"; title: string; text: string };
/** « À ne pas manquer » : un événement mis en avant. */
export type FeaturedBlock = { id: string; type: "featured"; eventId: string | null; text: string; showCode: boolean };
/** « Nos rendez-vous » : les événements publiés de la période, sauf ceux décochés. */
export type AgendaBlock = {
  id: string;
  type: "agenda";
  from: string;
  to: string;
  excluded: string[];
  /** Événements d'une autre date ajoutés à la main */
  extra: string[];
  /** Pastille verte facultative par événement : « Entrée libre », « Boisson offerte avec la carte »… */
  notes: Record<string, string>;
  showCodes: boolean;
  /** Événements sous lesquels afficher les conditions (code au paiement, consommations en plus) */
  conditions: string[];
};
/** « Nos rendez-vous réguliers » : repris de l'admin Événements (site_settings.regular_meetups). */
export type MeetupsBlock = { id: string; type: "meetups"; title: string };
export type PerksBlock = {
  id: string;
  type: "perks";
  perks: { icon: string; text: string }[];
  partnersTitle: string;
  /** Partenaires dont le logo est affiché ; null = les 6 premiers ayant un logo */
  partnerIds: string[] | null;
  /** Texte du bouton vers la page Partenaires */
  buttonLabel: string;
};
export type ShopBlock = { id: string; type: "shop"; title: string; text: string; priceFr: string; priceEu: string; url: string; image: string };
export type SignatureBlock = { id: string; type: "signature"; line1: string; line2: string; team: string; cta: string };
export type TextBlock = { id: string; type: "text"; title: string; text: string };
export type ArticleBlock = { id: string; type: "article"; articleId: string | null };
export type ImageBlock = { id: string; type: "image"; image: string; alt: string; link: string };
export type ButtonBlock = { id: string; type: "button"; label: string; url: string };

export type NewsletterBlock =
  | EditoBlock
  | FeaturedBlock
  | AgendaBlock
  | MeetupsBlock
  | PerksBlock
  | ShopBlock
  | SignatureBlock
  | TextBlock
  | ArticleBlock
  | ImageBlock
  | ButtonBlock;
export type BlockType = NewsletterBlock["type"];

export const BLOCK_META: Record<BlockType, { icon: string; label: string }> = {
  edito: { icon: "✍️", label: "Édito" },
  featured: { icon: "⭐", label: "À la une" },
  agenda: { icon: "📅", label: "Agenda" },
  meetups: { icon: "🍻", label: "Rendez-vous réguliers" },
  perks: { icon: "🤝", label: "Carte LOOM & partenaires" },
  shop: { icon: "👕", label: "Boutique" },
  signature: { icon: "🐻", label: "Signature" },
  text: { icon: "📝", label: "Texte" },
  article: { icon: "📰", label: "Article" },
  image: { icon: "🖼️", label: "Photo" },
  button: { icon: "🔘", label: "Bouton" },
};

/** Blocs proposés par « Ajouter un bloc » (les autres font partie du modèle de départ). */
export const ADDABLE_BLOCKS: BlockType[] = ["text", "article", "image", "button", "featured", "agenda", "meetups", "perks", "shop", "signature", "edito"];

const newId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2));

const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Période par défaut de l'agenda : le mois suivant, du 1er au dernier jour. */
export function defaultPeriod(now = new Date()): { from: string; to: string } {
  return { from: isoDay(new Date(now.getFullYear(), now.getMonth() + 1, 1)), to: isoDay(new Date(now.getFullYear(), now.getMonth() + 2, 0)) };
}

export function newBlock(type: BlockType): NewsletterBlock {
  const id = newId();
  switch (type) {
    case "edito":
      return { id, type, title: "Salut les Ours 🐻", text: "" };
    case "featured":
      return { id, type, eventId: null, text: "", showCode: true };
    case "agenda":
      return { id, type, ...defaultPeriod(), excluded: [], extra: [], notes: {}, showCodes: true, conditions: [] };
    case "meetups":
      return { id, type, title: "Nos rendez-vous réguliers" };
    case "perks":
      return {
        id,
        type,
        perks: [
          { icon: "🎟️", text: "Des entrées gratuites" },
          { icon: "🍺", text: "Des pintes à prix doux" },
          { icon: "🥤", text: "Des boissons offertes" },
          { icon: "🏷️", text: "Des réductions chez nos partenaires" },
        ],
        partnersTitle: "Nos partenaires",
        partnerIds: null,
        buttonLabel: "Nos partenaires et avantages →",
      };
    case "shop":
      return {
        id,
        type,
        title: "Enfile nos couleurs",
        text: "Le t-shirt LOOM met tes épaules en valeur et fait fondre les cœurs au bar 😈",
        priceFr: "20 €",
        priceEu: "25 €",
        url: "",
        image: "",
      };
    case "signature":
      return {
        id,
        type,
        line1: "À très vite dans un bar, dans un sauna, ou à table…",
        line2: "Bref, là où les ours se retrouvent 🐻🔥",
        team: "L'équipe LOOM",
        cta: "Pas encore adhérent ? Rejoignez-nous",
      };
    case "text":
      return { id, type, title: "", text: "" };
    case "article":
      return { id, type, articleId: null };
    case "image":
      return { id, type, image: "", alt: "", link: "" };
    case "button":
      return { id, type, label: "", url: "" };
  }
}

/** Modèle de départ d'une nouvelle newsletter (ordre de la maquette). */
export function defaultBlocks(): NewsletterBlock[] {
  return (["edito", "featured", "agenda", "meetups", "perks", "shop", "signature"] as BlockType[]).map(newBlock);
}

/** Lecture tolérante du JSON stocké (blocs inconnus ignorés). */
export function parseBlocks(raw: unknown): NewsletterBlock[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (b): b is NewsletterBlock => !!b && typeof b === "object" && typeof (b as { type?: unknown }).type === "string" && (b as { type: string }).type in BLOCK_META,
    )
    .map((b) => {
      // Champs ajoutés après coup : valeurs par défaut pour les brouillons plus anciens
      if (b.type === "agenda")
        return { ...b, extra: Array.isArray(b.extra) ? b.extra : [], conditions: Array.isArray(b.conditions) ? b.conditions : [] };
      if (b.type === "perks")
        return {
          ...b,
          partnerIds: Array.isArray(b.partnerIds) ? b.partnerIds : null,
          buttonLabel: typeof b.buttonLabel === "string" ? b.buttonLabel : "Nos partenaires et avantages →",
        };
      return b;
    });
}

const MONTHS = ["Janvier", "Février", "Mars", "Avril", "Mai", "Juin", "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"];

/** Nom et période proposés pour une nouvelle newsletter : le mois prochain. */
export function defaultNames(now = new Date()): { title: string; period: string } {
  const next = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const period = `${MONTHS[next.getMonth()]} ${next.getFullYear()}`;
  return { title: `Bearsletter – ${period}`, period };
}
