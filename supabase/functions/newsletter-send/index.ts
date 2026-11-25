// newsletter-send : envoi de la newsletter « Bearsletter ».
//
// Appelée :
//   - par l'admin Newsletter, avec la session d'un admin (vérifiée ici,
//     verify_jwt = false dans config.toml) : actions « info », « test », « send » ;
//   - par le cron pg_cron `newsletter-scheduled` (toutes les 5 min, migration
//     20261125120000_newsletter.sql) avec l'en-tête `x-notify-secret` (même secret
//     que notify-new-message) : action « due », qui envoie les newsletters
//     programmées arrivées à échéance.
//
// Le HTML de l'e-mail est produit par l'admin (src/lib/newsletter/render.ts) et
// enregistré dans newsletter_campaigns.html ; ici on remplace seulement le lien de
// désinscription et le lien « Voir dans le navigateur ».
//
// MODE TEST (seul mode branché pour l'instant) : les destinataires sont la liste
// du secret NEWSLETTER_TEST_RECIPIENTS (adresses séparées par des virgules) et
// l'e-mail part en SMTP (SMTP_HOST/SMTP_PORT[/SMTP_USER/SMTP_PASS/SMTP_SECURE],
// en local la boîte de test de Supabase ; sinon le Gmail de l'association,
// GMAIL_USER / GMAIL_APP_PASSWORD). Aucune adresse n'est écrite en base, seulement
// le nombre de destinataires. L'envoi par Brevo (vraie liste des adhérents, stats
// d'ouverture et de clic) viendra quand le compte Brevo sera décidé : avec un
// BREVO_API_KEY, la fonction refuse d'envoyer plutôt que de partir en mode test.
// @ts-types="npm:@types/nodemailer@6.4.17"
import nodemailer from "npm:nodemailer@6.9.16";
import { requireEnv } from "../_shared/helloasso.ts";
import { safeEqual, serviceClient } from "../_shared/sync.ts";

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
type Campaign = { id: string; title: string; subject: string; html: string | null; status: string };

const EMAIL = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/;
const MAX_TEST_RECIPIENTS = 50;

const mode = (): "test" | "brevo" => (Deno.env.get("BREVO_API_KEY") ? "brevo" : "test");

function testRecipients(): string[] {
  const list = (Deno.env.get("NEWSLETTER_TEST_RECIPIENTS") ?? "")
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter((s) => EMAIL.test(s));
  return [...new Set(list)].slice(0, MAX_TEST_RECIPIENTS);
}

function sender() {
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

/** Liens propres au service d'envoi : en mode test, désinscription par e-mail à l'asso. */
function finalizeHtml(html: string): string {
  const contact = Deno.env.get("NEWSLETTER_CONTACT_EMAIL") || "contactloom34@gmail.com";
  const unsubscribe = `mailto:${contact}?subject=${encodeURIComponent("Désinscription de la Bearsletter")}`;
  return html.replaceAll("{{UNSUBSCRIBE_URL}}", unsubscribe).replace(/<!--mirror-->[\s\S]*?<!--\/mirror-->/g, "");
}

async function loadCampaign(supabase: Supabase, id: unknown): Promise<Campaign> {
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(400, "Newsletter inconnue");
  const { data, error } = await supabase.from("newsletter_campaigns").select("id, title, subject, html, status").eq("id", id).maybeSingle();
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
async function sendCampaign(supabase: Supabase, id: string, from: string[]): Promise<{ recipients: number }> {
  if (mode() === "brevo") throw new HttpError(501, "L'envoi par Brevo n'est pas encore branché");
  const recipients = testRecipients();
  if (recipients.length === 0) throw new HttpError(409, "Aucun destinataire : renseignez NEWSLETTER_TEST_RECIPIENTS");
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
    const html = finalizeHtml(campaign.html!);
    const smtp = transport();
    for (const to of recipients) {
      await smtp.sendMail({ from: sender(), to, subject: campaign.subject, html });
    }
    const { error } = await supabase
      .from("newsletter_campaigns")
      .update({ status: "sent", sent_at: new Date().toISOString(), provider: "test", recipients_count: recipients.length })
      .eq("id", id);
    if (error) throw new Error(error.message);
    return { recipients: recipients.length };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await supabase.from("newsletter_campaigns").update({ status: "failed", last_error: message.slice(0, 500) }).eq("id", id);
    throw e;
  }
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

    if (action === "info") {
      return json({ mode: mode(), recipients: mode() === "test" ? testRecipients().length : 0, from: sender().address });
    }

    if (action === "test") {
      const to = typeof body.to === "string" ? body.to.trim() : "";
      if (!EMAIL.test(to)) throw new HttpError(400, "Adresse e-mail de test invalide");
      const campaign = await loadCampaign(supabase, body.campaignId);
      await transport().sendMail({ from: sender(), to, subject: `[TEST] ${campaign.subject}`, html: finalizeHtml(campaign.html!) });
      return json({ ok: true });
    }

    if (action === "send") {
      return json(await sendCampaign(supabase, body.campaignId, ["draft", "scheduled", "failed"]));
    }

    return json({ error: "Action inconnue" }, 400);
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    const message = e instanceof Error ? e.message : String(e);
    if (status === 500) console.error("newsletter-send", message);
    return json({ error: message }, status);
  }
});
