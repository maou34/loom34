import { useQuery } from "@tanstack/react-query";
import { db } from "@/db/client";
import type { Tables } from "@/db/types";
import { getImageUrl } from "@/config";
import { DEFAULT_MEMBERSHIP_URL, DEFAULT_SHOP_URL } from "@/hooks/useSiteSettings";
import { getHelloAssoFormUrl } from "@/lib/ticketing";
import { todayISO } from "@/lib/eventDates";
import { parseRegularMeetups } from "@/lib/regularMeetups";
import type { NlEvent, RenderContext } from "./render";

export type Campaign = Tables<"newsletter_campaigns">;
export type CampaignStatus = Campaign["status"];

export const STATUS_LABEL: Record<CampaignStatus, string> = {
  draft: "Brouillon",
  scheduled: "Programmée",
  sending: "Envoi en cours",
  sent: "Envoyée",
  failed: "Échec de l'envoi",
};
/** Pastilles de statut (couleurs de la maquette admin Newsletter) */
export const STATUS_CLASS: Record<CampaignStatus, string> = {
  draft: "bg-stone-100 text-stone-600",
  scheduled: "bg-amber-50 text-orange-800 ring-1 ring-amber-200",
  sending: "bg-amber-50 text-orange-800 ring-1 ring-amber-200",
  sent: "bg-green-100 text-green-800",
  failed: "bg-red-100 text-red-800",
};

const asError = (e: { message: string }) => new Error(e.message);

export function useCampaigns() {
  return useQuery({
    queryKey: ["newsletter", "campaigns"],
    queryFn: async () => {
      const { data, error } = await db
        .from("newsletter_campaigns")
        .select("id, title, period_label, subject, status, scheduled_at, sent_at, recipients_count, open_rate, click_rate, provider, last_error, updated_at, created_at")
        .order("created_at", { ascending: false });
      if (error) throw asError(error);
      return data;
    },
  });
}

export function useCampaign(id: string | undefined) {
  return useQuery({
    queryKey: ["newsletter", "campaign", id],
    enabled: !!id,
    queryFn: async () => {
      const { data, error } = await db.from("newsletter_campaigns").select("*").eq("id", id!).maybeSingle();
      if (error) throw asError(error);
      return data;
    },
  });
}

/**
 * Tout ce dont l'e-mail a besoin : événements publiés (avec leur code adhérent,
 * lu dans la table privée), articles publiés, partenaires, liens Adhésion/Boutique.
 */
export function useNewsletterContext() {
  return useQuery({
    queryKey: ["newsletter", "context"],
    queryFn: async (): Promise<RenderContext> => {
      const since = new Date();
      since.setDate(since.getDate() - 60);
      const sinceISO = todayISO(since);
      const [events, codes, articles, partners, settings] = await Promise.all([
        db
          .from("events")
          .select("id, title, slug, date, time, location, image, description, helloasso_form_slug, helloasso_form_type, registration_url")
          .eq("published", true)
          .gte("date", sinceISO)
          .order("date"),
        db.from("event_member_codes").select("event_id, code"),
        db.from("articles").select("id, title, slug, excerpt, image").eq("published", true).order("date", { ascending: false }).limit(30),
        db.from("partners").select("id, name, logo").order("name"),
        db.from("site_settings").select("shop_url, membership_url, regular_meetups").eq("id", 1).maybeSingle(),
      ]);
      for (const r of [events, codes, articles, partners, settings]) if (r.error) throw asError(r.error);

      const origin = window.location.origin;
      const codeOf = new Map((codes.data ?? []).map((c) => [c.event_id, c.code]));
      const nlEvents: NlEvent[] = (events.data ?? []).map((e) => ({
        id: e.id,
        title: e.title,
        slug: e.slug,
        date: e.date,
        time: e.time,
        location: e.location,
        image: e.image,
        description: e.description,
        bookable: !!e.helloasso_form_slug || !!e.registration_url?.trim(),
        pageUrl: `${origin}/events/${encodeURIComponent(e.slug)}`,
        bookingUrl: e.helloasso_form_slug
          ? getHelloAssoFormUrl(e)
          : e.registration_url?.trim() || `${origin}/events/${encodeURIComponent(e.slug)}`,
        code: codeOf.get(e.id) ?? null,
      }));
      return {
        origin,
        events: nlEvents,
        articles: articles.data ?? [],
        partners: partners.data ?? [],
        meetups: parseRegularMeetups(settings.data?.regular_meetups),
        membershipUrl: settings.data?.membership_url || DEFAULT_MEMBERSHIP_URL,
        shopUrl: settings.data?.shop_url || DEFAULT_SHOP_URL,
        imageUrl: (path) => (path.startsWith("/loom_logo") || path.startsWith("/logo") ? `${origin}${path}` : getImageUrl(path)),
      };
    },
  });
}

export type NewsletterInfo = {
  /** 'test' : liste de test (SMTP, boîte mail locale) ; 'brevo' : clé API Brevo enregistrée */
  mode: "test" | "brevo";
  /** Nombre de destinataires ; null si la liste Brevo n'est pas choisie ou illisible */
  recipients: number | null;
  from: string | null;
  /** Liste Brevo choisie (mode brevo) */
  listName: string | null;
  /** Erreur Brevo à afficher (clé refusée…) */
  warning?: string | null;
};

export type BrevoList = { id: number; name: string; subscribers: number };
export type BrevoSender = { id: number; name: string; email: string; active: boolean };

type Action =
  | { action: "info" }
  | { action: "brevo-config" }
  | { action: "stats" }
  | { action: "test"; campaignId: string; to: string }
  | { action: "send"; campaignId: string };

/** Appelle l'Edge Function newsletter-send avec la session de l'admin. */
export async function callNewsletter<T = unknown>(payload: Action): Promise<T> {
  const { data: session } = await db.auth.getSession();
  const token = session.session?.access_token;
  if (!token) throw new Error("Session expirée : reconnectez-vous.");
  const { data, error } = await db.functions.invoke("newsletter-send", { body: payload, headers: { Authorization: `Bearer ${token}` } });
  if (error) {
    const context = (error as { context?: Response }).context;
    const message = await context?.json?.().then((b: { error?: string }) => b?.error).catch(() => undefined);
    throw new Error(message || error.message);
  }
  return data as T;
}

export function useNewsletterInfo() {
  return useQuery({
    queryKey: ["newsletter", "info"],
    queryFn: () => callNewsletter<NewsletterInfo>({ action: "info" }),
    retry: false,
    staleTime: 60_000,
  });
}

export type NewsletterSettings = Tables<"newsletter_settings">;

export function useNewsletterSettings() {
  return useQuery({
    queryKey: ["newsletter", "settings"],
    queryFn: async () => {
      const { data, error } = await db.from("newsletter_settings").select("*").eq("id", 1).maybeSingle();
      if (error) throw asError(error);
      return data;
    },
  });
}

const dateTime = (iso: string) =>
  new Date(iso).toLocaleString("fr-FR", { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** Ligne secondaire d'une newsletter dans la liste. */
export function campaignSubtitle(c: Pick<Campaign, "status" | "sent_at" | "scheduled_at" | "updated_at" | "last_error">): string {
  if (c.status === "sent" && c.sent_at) return `Envoyée le ${dateTime(c.sent_at)}`;
  if (c.status === "scheduled" && c.scheduled_at) return `Programmée pour le ${dateTime(c.scheduled_at)}`;
  if (c.status === "sending") return "Envoi en cours…";
  if (c.status === "failed") return `Échec : ${c.last_error ?? "erreur inconnue"}`;
  return `Brouillon modifié le ${dateTime(c.updated_at)}`;
}

export const formatRate = (rate: number | null) => (rate === null ? "—" : `${Number(rate).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %`);
