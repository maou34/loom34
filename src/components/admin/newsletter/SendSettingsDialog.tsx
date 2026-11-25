import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, ShieldCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { db } from "@/db/client";
import { errorMessage } from "@/lib/utils";
import { callNewsletter, useNewsletterSettings, type BrevoList, type BrevoSender } from "@/lib/newsletter/data";

const select =
  "flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60";

/**
 * Réglages d'envoi de la newsletter : clé API Brevo (écrite dans le Vault par
 * newsletter_set_brevo_key, jamais réaffichée), liste des destinataires,
 * expéditeur (adresses validées dans Brevo) et adresse de réponse.
 */
export default function SendSettingsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const queryClient = useQueryClient();
  const { data: settings } = useNewsletterSettings();
  const configured = !!settings?.brevo_key_hint;
  const [key, setKey] = useState("");
  const [savingKey, setSavingKey] = useState(false);
  const [listId, setListId] = useState("");
  const [senderEmail, setSenderEmail] = useState("");
  const [senderName, setSenderName] = useState("");
  const [replyTo, setReplyTo] = useState("");
  const [saving, setSaving] = useState(false);

  // Listes et expéditeurs du compte Brevo (via l'Edge Function, avec la clé du Vault)
  const brevoConfig = useQuery({
    queryKey: ["newsletter", "brevo-config", settings?.brevo_key_hint],
    enabled: open && configured,
    retry: false,
    queryFn: () => callNewsletter<{ lists: BrevoList[]; senders: BrevoSender[] }>({ action: "brevo-config" }),
  });

  useEffect(() => {
    if (!open || !settings) return;
    setKey("");
    setListId(settings.brevo_list_id ? String(settings.brevo_list_id) : "");
    setSenderEmail(settings.sender_email ?? "");
    setSenderName(settings.sender_name);
    setReplyTo(settings.reply_to);
  }, [open, settings]);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["newsletter"] });

  const saveKey = async (value: string) => {
    setSavingKey(true);
    try {
      const { error } = await db.rpc("newsletter_set_brevo_key", { p_key: value });
      if (error) throw new Error(error.message);
      setKey("");
      toast.success(value ? "Clé API enregistrée (chiffrée)" : "Clé API supprimée : retour au mode test");
      await refresh();
    } catch (e) {
      toast.error("Clé non enregistrée : " + errorMessage(e));
    } finally {
      setSavingKey(false);
    }
  };

  const lists = brevoConfig.data?.lists ?? [];
  const senders = (brevoConfig.data?.senders ?? []).filter((s) => s.active);

  const saveSettings = async () => {
    const list = lists.find((l) => String(l.id) === listId);
    if (!list) return toast.error("Choisissez la liste des destinataires");
    if (!senderEmail) return toast.error("Choisissez l'expéditeur");
    if (replyTo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(replyTo)) return toast.error("Adresse de réponse invalide");
    setSaving(true);
    const { error } = await db
      .from("newsletter_settings")
      .update({ brevo_list_id: list.id, brevo_list_name: list.name, sender_email: senderEmail, sender_name: senderName.trim() || "LOOM", reply_to: replyTo.trim() || "contactloom34@gmail.com" })
      .eq("id", 1);
    setSaving(false);
    if (error) return toast.error("Réglages non enregistrés : " + error.message);
    toast.success(`Réglages enregistrés : envoi à la liste « ${list.name} » (${list.subscribers} contacts)`);
    refresh();
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Réglages d'envoi</DialogTitle>
          <DialogDescription>Brevo envoie la newsletter à une liste de contacts et gère les désinscriptions et les statistiques.</DialogDescription>
        </DialogHeader>

        <section className="space-y-3 rounded-xl border border-loom-border p-4" aria-labelledby="h-key">
          <h3 id="h-key" className="flex items-center gap-2 font-bold">
            <KeyRound aria-hidden="true" className="h-4 w-4" /> Clé API Brevo
          </h3>
          {configured ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-green-50 p-3 text-sm text-green-900">
              <span className="flex items-center gap-2">
                <ShieldCheck aria-hidden="true" className="h-4 w-4" />
                Clé enregistrée, se termine par <span className="font-mono font-bold">…{settings?.brevo_key_hint}</span>
                {settings?.brevo_key_set_at && ` (le ${new Date(settings.brevo_key_set_at).toLocaleDateString("fr-FR")})`}
              </span>
              <Button variant="ghost" size="sm" className="text-red-700 hover:bg-red-50 hover:text-red-800" disabled={savingKey} onClick={() => saveKey("")}>
                <Trash2 className="mr-1.5 h-4 w-4" /> Supprimer
              </Button>
            </div>
          ) : (
            <p className="text-sm text-loom-text-2">Aucune clé : la newsletter part en mode test (liste de test, sans Brevo).</p>
          )}
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (key.trim()) saveKey(key);
            }}
          >
            <Label htmlFor="brevo-key">{configured ? "Remplacer la clé" : "Coller la clé API"}</Label>
            <div className="flex gap-2">
              <Input
                id="brevo-key"
                type="password"
                autoComplete="off"
                spellCheck={false}
                placeholder="xkeysib-…"
                value={key}
                onChange={(e) => setKey(e.target.value)}
                className="font-mono"
              />
              <Button type="submit" disabled={savingKey || !key.trim()}>
                Enregistrer
              </Button>
            </div>
            <p className="text-xs text-loom-text-muted">
              Dans Brevo : profil → <strong>SMTP &amp; API</strong> → <strong>Clés API</strong> → « Générer une nouvelle clé » (nommez-la « Site LOOM »).
              Elle est rangée chiffrée et ne sera plus jamais affichée ici. Si Brevo bloque les adresses IP inconnues (Sécurité → IP autorisées), désactivez ce blocage.
            </p>
          </form>
        </section>

        {configured && (
          <section className="space-y-3 rounded-xl border border-loom-border p-4" aria-labelledby="h-send">
            <h3 id="h-send" className="font-bold">
              Destinataires et expéditeur
            </h3>
            {brevoConfig.isLoading ? (
              <p className="text-sm text-loom-text-muted">Lecture du compte Brevo…</p>
            ) : brevoConfig.error ? (
              <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
                {errorMessage(brevoConfig.error)}
              </p>
            ) : (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="brevo-list">Liste des destinataires</Label>
                  <select id="brevo-list" className={select} value={listId} onChange={(e) => setListId(e.target.value)}>
                    <option value="">— Choisir une liste Brevo —</option>
                    {lists.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name} ({l.subscribers} contact{l.subscribers > 1 ? "s" : ""})
                      </option>
                    ))}
                  </select>
                  <p className="text-xs font-semibold text-orange-800">Pour les essais, choisissez une liste de test avec quelques adresses seulement.</p>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="brevo-sender">Expéditeur</Label>
                  <select id="brevo-sender" className={select} value={senderEmail} onChange={(e) => {
                    setSenderEmail(e.target.value);
                    const s = senders.find((x) => x.email === e.target.value);
                    if (s && !senderName.trim()) setSenderName(s.name);
                  }}>
                    <option value="">— Choisir une adresse validée dans Brevo —</option>
                    {senders.map((s) => (
                      <option key={s.id} value={s.email}>
                        {s.name} &lt;{s.email}&gt;
                      </option>
                    ))}
                  </select>
                  <p className="text-xs text-loom-text-muted">
                    De préférence une adresse en @lgbt-loom.fr (domaine authentifié dans Brevo) : depuis une adresse Gmail, les e-mails risquent d'arriver en spam.
                  </p>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="brevo-sender-name">Nom affiché</Label>
                    <Input id="brevo-sender-name" value={senderName} maxLength={70} onChange={(e) => setSenderName(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="brevo-reply">Réponses envoyées à</Label>
                    <Input id="brevo-reply" type="email" value={replyTo} onChange={(e) => setReplyTo(e.target.value)} />
                  </div>
                </div>
              </>
            )}
          </section>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Fermer
          </Button>
          {configured && !brevoConfig.error && (
            <Button className="bg-primary text-primary-foreground hover:bg-primary/90" onClick={saveSettings} disabled={saving || brevoConfig.isLoading}>
              Enregistrer les réglages
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
