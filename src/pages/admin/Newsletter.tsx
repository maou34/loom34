import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Copy, Eye, Mail, Monitor, MoreHorizontal, Pencil, Plus, Settings, Trash2 } from "lucide-react";
import { toast } from "sonner";
import AdminLayout from "@/components/admin/AdminLayout";
import NewsletterPreview from "@/components/admin/newsletter/NewsletterPreview";
import StatusPill from "@/components/admin/newsletter/StatusPill";
import SendSettingsDialog from "@/components/admin/newsletter/SendSettingsDialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useAuth } from "@/contexts/AuthContext";
import { db } from "@/db/client";
import { errorMessage } from "@/lib/utils";
import { defaultBlocks, defaultNames, parseBlocks } from "@/lib/newsletter/blocks";
import { renderNewsletter } from "@/lib/newsletter/render";
import {
  callNewsletter,
  campaignSubtitle,
  formatRate,
  useCampaigns,
  useNewsletterContext,
  useNewsletterInfo,
  type Campaign,
} from "@/lib/newsletter/data";

type Tab = "all" | "draft" | "scheduled" | "sent";
const TABS: { id: Tab; label: string }[] = [
  { id: "all", label: "Toutes" },
  { id: "draft", label: "Brouillons" },
  { id: "scheduled", label: "Programmées" },
  { id: "sent", label: "Envoyées" },
];
const inTab = (c: Pick<Campaign, "status">, tab: Tab) =>
  tab === "all" ||
  (tab === "draft" && (c.status === "draft" || c.status === "failed")) ||
  (tab === "scheduled" && (c.status === "scheduled" || c.status === "sending")) ||
  (tab === "sent" && c.status === "sent");

type ListItem = NonNullable<ReturnType<typeof useCampaigns>["data"]>[number];

const average = (values: (number | null)[]) => {
  const nums = values.filter((v): v is number => v !== null).map(Number);
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
};

/** Admin « Newsletter » (SPEC § 4.3, maquettes admin/Newsletter et Mobile-Newsletter). */
export default function AdminNewsletter() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = (TABS.find((t) => t.id === searchParams.get("onglet"))?.id ?? "all") as Tab;
  const { data: campaigns, isLoading } = useCampaigns();
  const { data: info, error: infoError } = useNewsletterInfo();
  const { data: ctx } = useNewsletterContext();
  const [creating, setCreating] = useState(false);
  const [toDelete, setToDelete] = useState<ListItem | null>(null);
  const [preview, setPreview] = useState<{ title: string; html: string } | null>(null);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["newsletter", "campaigns"] });

  const setTab = (next: Tab) =>
    setSearchParams(
      (p) => {
        if (next === "all") p.delete("onglet");
        else p.set("onglet", next);
        return p;
      },
      { replace: true },
    );

  const list = useMemo(() => campaigns ?? [], [campaigns]);
  const counts = useMemo(() => Object.fromEntries(TABS.map((t) => [t.id, list.filter((c) => inTab(c, t.id)).length])) as Record<Tab, number>, [list]);
  const shown = list.filter((c) => inTab(c, tab));

  const kpis = useMemo(() => {
    const sent = list.filter((c) => c.status === "sent").slice(0, 6);
    const next = list
      .filter((c) => c.status === "scheduled" && c.scheduled_at)
      .sort((a, b) => a.scheduled_at!.localeCompare(b.scheduled_at!))[0];
    return {
      open: average(sent.map((c) => c.open_rate)),
      click: average(sent.map((c) => c.click_rate)),
      next,
    };
  }, [list]);

  const createCampaign = async () => {
    setCreating(true);
    try {
      const { title, period } = defaultNames();
      const { data, error } = await db
        .from("newsletter_campaigns")
        .insert({ title, period_label: period, blocks: defaultBlocks(), created_by: user?.id, updated_by: user?.id })
        .select("id")
        .single();
      if (error) throw new Error(error.message);
      await refresh();
      navigate(`/admin/newsletter/${data.id}`);
    } catch (e) {
      toast.error("Impossible de créer la newsletter : " + errorMessage(e));
    } finally {
      setCreating(false);
    }
  };

  const duplicate = async (c: ListItem) => {
    try {
      const { data: full, error: readErr } = await db.from("newsletter_campaigns").select("title, period_label, subject, preheader, blocks").eq("id", c.id).single();
      if (readErr) throw new Error(readErr.message);
      const { data, error } = await db
        .from("newsletter_campaigns")
        .insert({ ...full, title: `${full.title} (copie)`, created_by: user?.id, updated_by: user?.id })
        .select("id")
        .single();
      if (error) throw new Error(error.message);
      await refresh();
      toast.success("Newsletter dupliquée, en brouillon");
      navigate(`/admin/newsletter/${data.id}`);
    } catch (e) {
      toast.error("Impossible de dupliquer : " + errorMessage(e));
    }
  };

  const openPreview = async (c: ListItem) => {
    try {
      const { data, error } = await db.from("newsletter_campaigns").select("subject, preheader, period_label, blocks, html, status").eq("id", c.id).single();
      if (error) throw new Error(error.message);
      // Envoyée : l'e-mail tel qu'il est parti ; sinon, rendu à jour
      const html =
        data.status === "sent" && data.html
          ? data.html
          : ctx
            ? renderNewsletter({ subject: data.subject, preheader: data.preheader, periodLabel: data.period_label, blocks: parseBlocks(data.blocks) }, ctx)
            : data.html;
      if (!html) throw new Error("aperçu indisponible");
      setPreview({ title: c.title, html });
    } catch (e) {
      toast.error("Aperçu impossible : " + errorMessage(e));
    }
  };

  const remove = async () => {
    if (!toDelete) return;
    const { error } = await db.from("newsletter_campaigns").delete().eq("id", toDelete.id);
    if (error) toast.error("Suppression impossible : " + error.message);
    else toast.success(`« ${toDelete.title} » supprimée`);
    setToDelete(null);
    refresh();
  };

  const testMode = info?.mode !== "brevo";
  const recipientsValue = info ? (info.recipients === null ? "—" : String(info.recipients)) : infoError ? "?" : "…";
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Mode Brevo : relit les taux d'ouverture et de clic des derniers envois
  const brevoMode = info?.mode === "brevo";
  useEffect(() => {
    if (!brevoMode) return;
    callNewsletter<{ updated: number }>({ action: "stats" })
      .then((r) => r.updated > 0 && queryClient.invalidateQueries({ queryKey: ["newsletter", "campaigns"] }))
      .catch((e) => console.warn("Statistiques Brevo :", errorMessage(e)));
  }, [brevoMode, queryClient]);

  const actionsMenu = (c: ListItem) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="h-11 w-11 flex-none p-0" aria-label={`Actions pour « ${c.title} » : ouvrir, dupliquer, aperçu, supprimer`}>
          <MoreHorizontal className="h-5 w-5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem asChild>
          <Link to={`/admin/newsletter/${c.id}`}>
            <Pencil className="mr-2 h-4 w-4" /> {c.status === "draft" || c.status === "failed" ? "Modifier" : "Ouvrir"}
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => duplicate(c)}>
          <Copy className="mr-2 h-4 w-4" /> Dupliquer
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => openPreview(c)}>
          <Eye className="mr-2 h-4 w-4" /> Aperçu
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem className="text-red-600 focus:text-red-600" disabled={c.status === "sending"} onClick={() => setToDelete(c)}>
          <Trash2 className="mr-2 h-4 w-4" /> Supprimer
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <AdminLayout
      title="Newsletter"
      actions={
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setSettingsOpen(true)} aria-label="Réglages d'envoi">
            <Settings className="h-4 w-4 lg:mr-2" />
            <span className="hidden lg:inline">Réglages d'envoi</span>
          </Button>
          <Button className="hidden bg-primary text-primary-foreground hover:bg-primary/90 lg:inline-flex" onClick={createCampaign} disabled={creating}>
            <Plus className="mr-2 h-4 w-4" /> Nouvelle newsletter
          </Button>
        </div>
      }
    >
      <div className="space-y-6">
        <p className="hidden text-loom-text-2 lg:block">La Bearsletter envoyée aux adhérents de l'association.</p>

        <section aria-label="Chiffres clés" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi label="Destinataires" value={recipientsValue} hint={testMode ? "adresses de la liste de test" : info?.listName ? `liste Brevo « ${info.listName} »` : "liste Brevo à choisir"} />
          <Kpi label="Taux d'ouverture moyen" value={formatRate(kpis.open)} hint={kpis.open === null ? (testMode ? "pas de statistiques en mode test" : "après un premier envoi Brevo") : "sur les 6 derniers envois"} />
          <Kpi className="hidden lg:flex" label="Taux de clic moyen" value={formatRate(kpis.click)} hint={kpis.click === null ? (testMode ? "pas de statistiques en mode test" : "après un premier envoi Brevo") : "sur les 6 derniers envois"} />
          <Kpi
            className="hidden lg:flex"
            label="Prochain envoi"
            value={kpis.next ? new Date(kpis.next.scheduled_at!).toLocaleDateString("fr-FR", { day: "numeric", month: "short" }) : "—"}
            hint={kpis.next ? kpis.next.title : "aucun envoi programmé"}
          />
        </section>

        <div className="flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-amber-950 lg:hidden">
          <Monitor aria-hidden="true" className="mt-0.5 h-5 w-5 flex-none" />
          <p>La rédaction se fait sur ordinateur. Ici : consulter, s'envoyer un test et envoyer une newsletter prête.</p>
        </div>

        <div role="tablist" aria-label="Filtrer les newsletters" className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl bg-loom-surface-2 p-1 ring-1 ring-loom-border">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`h-9 flex-none rounded-[9px] px-3.5 text-sm ${tab === t.id ? "bg-loom-surface font-bold shadow-sm" : "text-loom-text-2 hover:text-loom-text"}`}
            >
              {t.label} <span className="text-loom-text-muted">({counts[t.id]})</span>
            </button>
          ))}
        </div>

        {isLoading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-16 w-full rounded-xl" />
            ))}
          </div>
        ) : shown.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-loom-border-strong px-4 py-12 text-center">
            <Mail aria-hidden="true" className="h-8 w-8 text-loom-text-muted" />
            <p className="font-bold">{tab === "all" ? "Aucune newsletter pour l'instant" : "Aucune newsletter dans cet onglet"}</p>
            {tab === "all" && (
              <Button variant="outline" className="mt-2 hidden lg:inline-flex" onClick={createCampaign} disabled={creating}>
                Créer la première newsletter
              </Button>
            )}
          </div>
        ) : (
          <>
            {/* Ordinateur : tableau */}
            <div className="hidden overflow-hidden rounded-2xl border border-loom-border lg:block">
              <table className="w-full text-left">
                <thead className="bg-loom-surface-2 text-sm text-loom-text-2">
                  <tr>
                    <th scope="col" className="px-5 py-3 font-medium">Newsletter</th>
                    <th scope="col" className="w-40 px-3 py-3 font-medium">Statut</th>
                    <th scope="col" className="w-28 px-3 py-3 text-right font-medium">Ouvertures</th>
                    <th scope="col" className="w-24 px-3 py-3 text-right font-medium">Clics</th>
                    <th scope="col" className="w-14 px-2 py-3"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((c) => (
                    <tr key={c.id} className="border-t border-loom-border">
                      <td className="px-5 py-3.5">
                        <Link to={`/admin/newsletter/${c.id}`} className="flex flex-col text-loom-text no-underline hover:underline">
                          <span className="font-bold">{c.title}</span>
                          <span className="text-sm text-loom-text-muted">{campaignSubtitle(c)}</span>
                        </Link>
                      </td>
                      <td className="px-3 py-3.5">
                        <StatusPill status={c.status} />
                      </td>
                      <td className="px-3 py-3.5 text-right tabular-nums">{formatRate(c.open_rate)}</td>
                      <td className="px-3 py-3.5 text-right tabular-nums">{formatRate(c.click_rate)}</td>
                      <td className="px-2 py-1.5 text-right">{actionsMenu(c)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile : cartes */}
            <ul className="flex flex-col gap-3 lg:hidden">
              {shown.map((c) => (
                <li key={c.id}>
                  <Link to={`/admin/newsletter/${c.id}`} className="flex items-center gap-3 rounded-2xl border border-loom-border bg-loom-surface p-3 text-loom-text no-underline">
                    <span aria-hidden="true" className="flex h-12 w-12 flex-none items-center justify-center rounded-xl bg-amber-100 text-amber-900">
                      <Mail className="h-5 w-5" />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="truncate font-bold">{c.title}</span>
                      <span className="truncate text-sm text-loom-text-muted">
                        {campaignSubtitle(c)}
                        {c.open_rate !== null && ` · ${formatRate(c.open_rate)} d'ouverture`}
                      </span>
                      <StatusPill status={c.status} />
                    </span>
                    <ChevronRight aria-hidden="true" className="h-5 w-5 flex-none text-loom-text-muted" />
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}

        <section aria-labelledby="h-recipients" className="flex flex-col gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-5 text-amber-950 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 id="h-recipients" className="font-bold">
              {testMode
                ? "Destinataires : liste de test (sans Brevo)"
                : info?.listName
                  ? `Destinataires : liste Brevo « ${info.listName} »`
                  : "Destinataires : liste Brevo à choisir"}
            </h2>
            <p className="text-sm">
              {testMode
                ? `La newsletter part uniquement vers la liste de test${info?.recipients != null ? ` (${info.recipients} adresse${info.recipients > 1 ? "s" : ""})` : ""}, sans statistiques. Enregistrez une clé API Brevo dans « Réglages d'envoi » pour envoyer via Brevo.`
                : info?.listName
                  ? "La liste est tenue dans Brevo : personne n'a besoin de compte sur le site, les désinscriptions sont gérées automatiquement, et les taux d'ouverture et de clic remontent ici."
                  : "Une clé API Brevo est enregistrée : choisissez la liste et l'expéditeur dans « Réglages d'envoi »."}
            </p>
            {info?.warning && <p className="mt-1 text-sm font-semibold text-red-700">{info.warning}</p>}
            {infoError && <p className="mt-1 text-sm font-semibold text-red-700">Service d'envoi injoignable : {errorMessage(infoError)}</p>}
          </div>
          <Button variant="outline" className="flex-none bg-white" onClick={() => setSettingsOpen(true)}>
            <Settings className="mr-2 h-4 w-4" /> Réglages d'envoi
          </Button>
        </section>
      </div>

      <SendSettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} />

      <Dialog open={!!preview} onOpenChange={(open) => !open && setPreview(null)}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Aperçu · {preview?.title}</DialogTitle>
            <DialogDescription>L'e-mail tel que les destinataires le reçoivent.</DialogDescription>
          </DialogHeader>
          {preview && <NewsletterPreview html={preview.html} />}
        </DialogContent>
      </Dialog>

      <Dialog open={!!toDelete} onOpenChange={(open) => !open && setToDelete(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Supprimer « {toDelete?.title} » ?</DialogTitle>
            <DialogDescription>
              {toDelete?.status === "sent"
                ? "Elle a déjà été envoyée : seule sa trace dans l'admin disparaît."
                : toDelete?.status === "scheduled"
                  ? "Elle est programmée : elle ne partira pas."
                  : "Le brouillon sera définitivement perdu."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setToDelete(null)}>
              Annuler
            </Button>
            <Button variant="destructive" onClick={remove}>
              Supprimer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AdminLayout>
  );
}

function Kpi({ label, value, hint, className = "" }: { label: string; value: string; hint: string; className?: string }) {
  return (
    <div className={`flex min-w-0 flex-col gap-1 rounded-2xl border border-loom-border bg-loom-surface p-4 ${className}`}>
      <span className="text-sm text-loom-text-2">{label}</span>
      <span className="text-[28px] font-extrabold leading-tight text-amber-900">{value}</span>
      <span className="truncate text-sm text-loom-text-muted">{hint}</span>
    </div>
  );
}

