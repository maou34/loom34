import { stripMarkdown } from "@/lib/markdown";
import type { NewsletterBlock } from "./blocks";
import { agendaEvents, perksPartners, type RenderContext } from "./render";

export const shortDate = (date: string) => {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
};

/** Texte court qui résume un bloc dans la liste (sous son titre). */
export function blockSummary(block: NewsletterBlock, ctx: RenderContext | undefined): { title: string; desc: string } {
  switch (block.type) {
    case "edito":
      return { title: "Édito", desc: block.text.trim() ? stripMarkdown(block.text).slice(0, 90) : `Titre « ${block.title} » et quelques lignes` };
    case "featured": {
      const ev = ctx?.events.find((e) => e.id === block.eventId);
      return {
        title: ev ? `À la une : ${ev.title}` : "À la une",
        desc: ev ? `Affiche, date, lieu, bouton « Je réserve »${block.showCode && ev.code ? " et code adhérent" : ""}` : "Choisir l'événement à mettre en avant",
      };
    }
    case "agenda": {
      const n = ctx ? agendaEvents(block, ctx.events).filter((e) => !block.excluded.includes(e.id)).length : 0;
      return { title: "Agenda", desc: `${n} événement${n > 1 ? "s" : ""} du ${shortDate(block.from)} au ${shortDate(block.to)}, liens de réservation automatiques` };
    }
    case "meetups": {
      const n = ctx?.meetups.length ?? 0;
      return { title: "Rendez-vous réguliers", desc: n ? `${n} rendez-vous repris de l'admin Événements` : "Aucun rendez-vous régulier : le bloc n'apparaît pas" };
    }
    case "perks": {
      const n = ctx ? perksPartners(block, ctx.partners).length : 0;
      return {
        title: "Carte LOOM & partenaires",
        desc: `Avantages de la carte, ${block.partnerIds === null ? "6 premiers logos" : `${n} logo${n > 1 ? "s" : ""} choisi${n > 1 ? "s" : ""}`}, lien vers la page Partenaires`,
      };
    }
    case "shop":
      return { title: `Boutique : ${block.title}`, desc: "Photo, prix France / UE, bouton « Je craque »" };
    case "signature":
      return { title: "Signature", desc: `« ${block.line1} »` };
    case "text":
      return { title: block.title.trim() ? `Texte : ${block.title}` : "Texte", desc: stripMarkdown(block.text).slice(0, 90) || "Paragraphe libre" };
    case "article": {
      const a = ctx?.articles.find((x) => x.id === block.articleId);
      return { title: a ? `Article : ${a.title}` : "Article", desc: a ? "Image, chapô et lien « Lire l'article »" : "Choisir un article publié" };
    }
    case "image":
      return { title: "Photo", desc: block.image ? block.alt || "Photo sans description" : "Ajouter une photo" };
    case "button":
      return { title: block.label.trim() ? `Bouton : ${block.label}` : "Bouton", desc: block.url || "Texte et lien du bouton" };
  }
}

