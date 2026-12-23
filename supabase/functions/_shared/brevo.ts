// Client minimal de l'API Brevo v3 (https://developers.brevo.com/reference), pour la
// newsletter. La clé vient de BREVO_API_KEY (supabase secrets) ou, à défaut, du
// Vault (saisie dans l'admin, lue par public.newsletter_brevo_api_key()).
// BREVO_API_URL ne sert qu'aux tests (faux serveur local).

export type BrevoList = { id: number; name: string; subscribers: number };
export type BrevoSender = { id: number; name: string; email: string; active: boolean };
export type BrevoStats = { delivered: number; uniqueViews: number; uniqueClicks: number; status: string };

export class BrevoError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const baseUrl = () => (Deno.env.get("BREVO_API_URL") || "https://api.brevo.com/v3").replace(/\/+$/, "");

export function brevo(apiKey: string) {
  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetch(`${baseUrl()}${path}`, {
      method,
      headers: { "api-key": apiKey, accept: "application/json", ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    const data = text ? (() => { try { return JSON.parse(text); } catch { return null; } })() : null;
    if (!res.ok) {
      const detail = data?.message || data?.code || text.slice(0, 200) || res.statusText;
      const hint =
        res.status === 401
          ? "clé API refusée (clé incorrecte, supprimée, ou adresse IP non autorisée dans Brevo → Sécurité)"
          : detail;
      throw new BrevoError(res.status, `Brevo (HTTP ${res.status}) : ${hint}`);
    }
    return data as T;
  }

  const toList = (l: { id: number; name: string; uniqueSubscribers?: number; totalSubscribers?: number }): BrevoList => ({
    id: l.id,
    name: l.name,
    subscribers: l.uniqueSubscribers ?? l.totalSubscribers ?? 0,
  });

  return {
    async lists(): Promise<BrevoList[]> {
      const out: BrevoList[] = [];
      for (let offset = 0; offset < 1000; offset += 50) {
        const page = await call<{ lists?: Parameters<typeof toList>[0][]; count?: number }>("GET", `/contacts/lists?limit=50&offset=${offset}&sort=desc`);
        out.push(...(page.lists ?? []).map(toList));
        if (!page.lists || page.lists.length < 50) break;
      }
      return out;
    },
    async list(id: number): Promise<BrevoList> {
      return toList(await call("GET", `/contacts/lists/${id}`));
    },
    async senders(): Promise<BrevoSender[]> {
      const data = await call<{ senders?: BrevoSender[] }>("GET", "/senders");
      return (data.senders ?? []).map((s) => ({ id: s.id, name: s.name, email: s.email, active: !!s.active }));
    },
    /** E-mail unique (test) : API transactionnelle */
    async sendTransactional(p: { sender: { name: string; email: string }; to: string; replyTo?: string; subject: string; html: string }) {
      await call("POST", "/smtp/email", {
        sender: p.sender,
        to: [{ email: p.to }],
        ...(p.replyTo ? { replyTo: { email: p.replyTo } } : {}),
        subject: p.subject,
        htmlContent: p.html,
      });
    },
    /** Crée la campagne vers une liste puis l'envoie tout de suite. Renvoie son id Brevo. */
    async sendCampaign(p: {
      name: string;
      subject: string;
      previewText: string;
      sender: { name: string; email: string };
      replyTo?: string;
      html: string;
      listId: number;
    }): Promise<number> {
      const created = await call<{ id: number }>("POST", "/emailCampaigns", {
        name: p.name,
        subject: p.subject,
        ...(p.previewText ? { previewText: p.previewText } : {}),
        sender: p.sender,
        ...(p.replyTo ? { replyTo: p.replyTo } : {}),
        htmlContent: p.html,
        recipients: { listIds: [p.listId] },
      });
      await call("POST", `/emailCampaigns/${created.id}/sendNow`);
      return created.id;
    },
    async campaignStats(id: number): Promise<BrevoStats> {
      const c = await call<{ status?: string; statistics?: { globalStats?: Record<string, number> } }>("GET", `/emailCampaigns/${id}?statistics=globalStats`);
      const g = c.statistics?.globalStats ?? {};
      return { delivered: g.delivered ?? 0, uniqueViews: g.uniqueViews ?? 0, uniqueClicks: g.uniqueClicks ?? 0, status: c.status ?? "" };
    },
  };
}
