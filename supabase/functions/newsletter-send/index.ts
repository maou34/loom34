// newsletter-send : envoi de la newsletter « Bearsletter ».
//
// Appelée :
//   - par l'admin Newsletter, avec la session d'un admin (vérifiée ici,
//     verify_jwt = false dans config.toml) : actions « info », « brevo-config »,
//     « test », « send », « stats » ;
//   - par le cron pg_cron `newsletter-scheduled` (toutes les 5 min, migration
//     20261125120000_newsletter.sql) avec l'en-tête `x-notify-secret` (même secret
//     que notify-new-message) : action « due », qui envoie les newsletters
//     programmées arrivées à échéance.
//
// Le HTML de l'e-mail est produit par l'admin (src/lib/newsletter/render.ts) et
// enregistré dans newsletter_campaigns.html ; ici on remplace seulement le lien de
// désinscription et le lien « Voir dans le navigateur ».
//
// DEUX MODES :
//   - « brevo » dès qu'une clé API existe (BREVO_API_KEY dans supabase secrets, ou
//     saisie dans l'admin → Vault, migration 20261126090000_newsletter_brevo.sql) :
//     la campagne est créée dans Brevo pour la liste choisie dans les réglages
//     (newsletter_settings) puis envoyée ; Brevo gère la désinscription
//     ({{ unsubscribe }}) et les statistiques, relues par l'action « stats ».
//     Les envois de test passent par l'API transactionnelle de Brevo.
//   - « test » sinon : liste NEWSLETTER_TEST_RECIPIENTS, envoi SMTP (SMTP_HOST…,
//     en local la boîte de test de Supabase ; sinon le Gmail de l'association).
// Aucune adresse de destinataire n'est écrite en base, seulement des compteurs.
// @ts-types="npm:@types/nodemailer@6.4.17"
import nodemailer from "npm:nodemailer@6.9.16";
import { requireEnv } from "../_shared/helloasso.ts";
import { safeEqual, serviceClient } from "../_shared/sync.ts";
import { brevo, BrevoError } from "../_shared/brevo.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...CORS } });

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

type Supabase = ReturnType<typeof serviceClient>;
type Campaign = { id: string; title: string; subject: string; preheader: string; html: string | null; status: string };
type Settings = {
  brevo_list_id: number | null;
  brevo_list_name: string | null;
  sender_name: string;
  sender_email: string | null;
  reply_to: string;
};

const EMAIL = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/;
const MAX_TEST_RECIPIENTS = 50;
const CONTACT = () => Deno.env.get("NEWSLETTER_CONTACT_EMAIL") || "contactloom34@gmail.com";

// --- Mode et réglages -----------------------------------------------------------

async function brevoKey(supabase: Supabase): Promise<string | null> {
  const env = Deno.env.get("BREVO_API_KEY");
  if (env) return env;
  const { data, error } = await supabase.rpc("newsletter_brevo_api_key");
  if (error) throw new Error(`Lecture de la clé Brevo : ${error.message}`);
  return (data as string | null) || null;
}

async function settings(supabase: Supabase): Promise<Settings> {
  const { data, error } = await supabase
    .from("newsletter_settings")
    .select("brevo_list_id, brevo_list_name, sender_name, sender_email, reply_to")
    .eq("id", 1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as Settings | null) ?? { brevo_list_id: null, brevo_list_name: null, sender_name: "LOOM – La Bearsletter", sender_email: null, reply_to: CONTACT() };
}

/** Réglages Brevo complets, sinon une erreur qui dit quoi faire. */
function requireBrevoSettings(s: Settings) {
  if (!s.brevo_list_id) throw new HttpError(409, "Choisissez la liste Brevo des destinataires (Réglages d'envoi)");
  if (!s.sender_email) throw new HttpError(409, "Choisissez l'expéditeur Brevo (Réglages d'envoi)");
  return { listId: s.brevo_list_id, sender: { name: s.sender_name || "LOOM", email: s.sender_email }, replyTo: s.reply_to || undefined };
}

// --- Mode test (SMTP) ------------------------------------------------------------

function testRecipients(): string[] {
  const list = (Deno.env.get("NEWSLETTER_TEST_RECIPIENTS") ?? "")
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter((s) => EMAIL.test(s));
  return [...new Set(list)].slice(0, MAX_TEST_RECIPIENTS);
}

function smtpSender() {
  const address = Deno.env.get("NEWSLETTER_FROM_EMAIL") || Deno.env.get("GMAIL_USER") || "newsletter@loom.local";
  return { name: Deno.env.get("NEWSLETTER_FROM_NAME") || "LOOM – La Bearsletter", address };
}

function transport() {
  const host = Deno.env.get("SMTP_HOST");
  if (host) {
    const user = Deno.env.get("SMTP_USER");
    return nodemailer.createTransport({
      host,
      port: Number(Deno.env.get("SMTP_PORT") || 1025),
      secure: Deno.env.get("SMTP_SECURE") === "true",
      ...(user ? { auth: { user, pass: requireEnv("SMTP_PASS") } } : {}),
    });
  }
  return nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: { user: requireEnv("GMAIL_USER"), pass: requireEnv("GMAIL_APP_PASSWORD") },
  });
}

// --- HTML ------------------------------------------------------------------------

/** E-mail envoyé seul (test, mode test) : désinscription par e-mail à l'asso, pas de version en ligne. */
function standaloneHtml(html: string): string {
  const unsubscribe = `mailto:${CONTACT()}?subject=${encodeURIComponent("Désinscription de la Bearsletter")}`;
  return html.replaceAll("{{UNSUBSCRIBE_URL}}", unsubscribe).replace(/<!--mirror-->[\s\S]*?<!--\/mirror-->/g, "");
}
/** Campagne Brevo : liens de désinscription et de version en ligne gérés par Brevo. */
const brevoHtml = (html: string) => html.replaceAll("{{UNSUBSCRIBE_URL}}", "{{ unsubscribe }}").replaceAll("{{MIRROR_URL}}", "{{ mirror }}");

// --- Envoi -------------------------------------------------------------------------

async function loadCampaign(supabase: Supabase, id: unknown): Promise<Campaign> {
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(400, "Newsletter inconnue");
  const { data, error } = await supabase.from("newsletter_campaigns").select("id, title, subject, preheader, html, status").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new HttpError(404, "Newsletter introuvable");
  if (!data.html) throw new HttpError(409, "La newsletter n'a pas encore été enregistrée depuis l'éditeur");
  if (!data.subject.trim()) throw new HttpError(409, "Il manque l'objet de l'e-mail");
  return data as Campaign;
}

/**
 * Envoi aux destinataires. La newsletter passe d'abord en « sending » de façon
 * atomique : un double clic ou le cron en même temps ne l'envoient pas deux fois.
 */
async function sendCampaign(supabase: Supabase, id: string, from: string[]): Promise<{ recipients: number; mode: string }> {
  const key = await brevoKey(supabase);
  const s = await settings(supabase);
  // Vérifications avant de toucher au statut
  const brevoConf = key ? requireBrevoSettings(s) : null;
  const recipients = key ? [] : testRecipients();
  if (!key && recipients.length === 0) throw new HttpError(409, "Aucun destinataire : renseignez NEWSLETTER_TEST_RECIPIENTS ou la clé Brevo");
  const campaign = await loadCampaign(supabase, id);

  const { data: claimed, error: claimErr } = await supabase
    .from("newsletter_campaigns")
    .update({ status: "sending", last_error: null })
    .eq("id", id)
    .in("status", from)
    .select("id");
  if (claimErr) throw new Error(claimErr.message);
  if (!claimed?.length) throw new HttpError(409, "Cette newsletter est déjà envoyée ou en cours d'envoi");

  try {
    let count: number;
    let brevoId: number | null = null;
    if (key && brevoConf) {
      const api = brevo(key);
      const list = await api.list(brevoConf.listId);
      brevoId = await api.sendCampaign({
        name: campaign.title,
        subject: campaign.subject,
        previewText: campaign.preheader,
        sender: brevoConf.sender,
        replyTo: brevoConf.replyTo,
        html: brevoHtml(campaign.html!),
        listId: brevoConf.listId,
      });
      count = list.subscribers;
    } else {
      const html = standaloneHtml(campaign.html!);
      const smtp = transport();
      for (const to of recipients) await smtp.sendMail({ from: smtpSender(), to, subject: campaign.subject, html });
      count = recipients.length;
    }
    const { error } = await supabase
      .from("newsletter_campaigns")
      .update({
        status: "sent",
        sent_at: new Date().toISOString(),
        provider: key ? "brevo" : "test",
        recipients_count: count,
        brevo_campaign_id: brevoId,
      })
      .eq("id", id);
    if (error) throw new Error(error.message);
    return { recipients: count, mode: key ? "brevo" : "test" };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await supabase.from("newsletter_campaigns").update({ status: "failed", last_error: message.slice(0, 500) }).eq("id", id);
    throw e;
  }
}

/** Relit dans Brevo les taux d'ouverture et de clic des envois des 60 derniers jours. */
async function refreshStats(supabase: Supabase, key: string) {
  const since = new Date(Date.now() - 60 * 86_400_000).toISOString();
  const { data, error } = await supabase
    .from("newsletter_campaigns")
    .select("id, brevo_campaign_id")
    .eq("status", "sent")
    .eq("provider", "brevo")
    .not("brevo_campaign_id", "is", null)
    .gte("sent_at", since);
  if (error) throw new Error(error.message);
  const api = brevo(key);
  let updated = 0;
  for (const c of data ?? []) {
    const st = await api.campaignStats(c.brevo_campaign_id as number);
    if (!st.delivered) continue;
    const rate = (n: number) => Math.round((n / st.delivered) * 10000) / 100;
    await supabase
      .from("newsletter_campaigns")
      .update({ open_rate: rate(st.uniqueViews), click_rate: rate(st.uniqueClicks), recipients_count: st.delivered })
      .eq("id", c.id);
    updated++;
  }
  return updated;
}

async function requireAdmin(req: Request, supabase: Supabase) {
  const token = (req.headers.get("Authorization") ?? "").match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) throw new HttpError(401, "Non connecté");
  const { data: caller, error } = await supabase.auth.getUser(token);
  if (error || !caller.user) throw new HttpError(401, "Session invalide");
  const { data: profile } = await supabase.from("profiles").select("is_admin").eq("id", caller.user.id).maybeSingle();
  if (!profile?.is_admin) throw new HttpError(403, "Réservé aux administrateurs");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée" }, 405);

  try {
    const supabase = serviceClient();
    const body = await req.json().catch(() => ({}));
    const action = body?.action;

    // Cron : newsletters programmées arrivées à échéance
    const secret = req.headers.get("x-notify-secret");
    if (secret !== null) {
      if (!safeEqual(secret, requireEnv("NOTIFY_MESSAGE_SECRET"))) return json({ error: "Non autorisé" }, 401);
      if (action !== "due") return json({ error: "Action inconnue" }, 400);
      const { data: due, error } = await supabase
        .from("newsletter_campaigns")
        .select("id")
        .eq("status", "scheduled")
        .lte("scheduled_at", new Date().toISOString());
      if (error) throw new Error(error.message);
      const results = [];
      for (const c of due ?? []) {
        try {
          results.push({ id: c.id, ...(await sendCampaign(supabase, c.id, ["scheduled"])) });
        } catch (e) {
          console.error("newsletter-send : envoi programmé", c.id, e instanceof Error ? e.message : e);
          results.push({ id: c.id, error: e instanceof Error ? e.message : String(e) });
        }
      }
      return json({ sent: results });
    }

    await requireAdmin(req, supabase);
    const key = await brevoKey(supabase);

    if (action === "info") {
      if (!key) return json({ mode: "test", recipients: testRecipients().length, from: smtpSender().address, listName: null });
      const s = await settings(supabase);
      let recipients: number | null = null;
      let listName = s.brevo_list_name;
      let warning: string | null = null;
      if (s.brevo_list_id) {
        try {
          const list = await brevo(key).list(s.brevo_list_id);
          recipients = list.subscribers;
          listName = list.name;
        } catch (e) {
          warning = e instanceof Error ? e.message : String(e);
        }
      }
      return json({ mode: "brevo", recipients, from: s.sender_email, listName, warning });
    }

    if (action === "brevo-config") {
      if (!key) throw new HttpError(409, "Aucune clé API Brevo enregistrée");
      const api = brevo(key);
      const [lists, senders] = await Promise.all([api.lists(), api.senders()]);
      return json({ lists, senders });
    }

    if (action === "stats") {
      if (!key) return json({ updated: 0 });
      return json({ updated: await refreshStats(supabase, key) });
    }

    if (action === "test") {
      const to = typeof body.to === "string" ? body.to.trim() : "";
      if (!EMAIL.test(to)) throw new HttpError(400, "Adresse e-mail de test invalide");
      const campaign = await loadCampaign(supabase, body.campaignId);
      const subject = `[TEST] ${campaign.subject}`;
      const html = standaloneHtml(campaign.html!);
      if (key) {
        const conf = requireBrevoSettings(await settings(supabase));
        await brevo(key).sendTransactional({ sender: conf.sender, to, replyTo: conf.replyTo, subject, html });
      } else {
        await transport().sendMail({ from: smtpSender(), to, subject, html });
      }
      return json({ ok: true });
    }

    if (action === "send") {
      return json(await sendCampaign(supabase, body.campaignId, ["draft", "scheduled", "failed"]));
    }

    return json({ error: "Action inconnue" }, 400);
  } catch (e) {
    const status = e instanceof HttpError ? e.status : e instanceof BrevoError ? 502 : 500;
    const message = e instanceof Error ? e.message : String(e);
    if (status >= 500) console.error("newsletter-send", message);
    return json({ error: message }, status);
  }
});
