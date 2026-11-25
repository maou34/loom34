import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ChevronDown, Clock, GripVertical, Monitor, Plus, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";
import AdminLayout from "@/components/admin/AdminLayout";
import BlockEditor from "@/components/admin/newsletter/BlockEditor";
import { blockSummary } from "@/lib/newsletter/summary";
import NewsletterPreview from "@/components/admin/newsletter/NewsletterPreview";
import StatusPill from "@/components/admin/newsletter/StatusPill";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useAuth } from "@/contexts/AuthContext";
import { useIsMobile } from "@/hooks/use-mobile";
import { db } from "@/db/client";
import { errorMessage } from "@/lib/utils";
import { ADDABLE_BLOCKS, BLOCK_META, newBlock, parseBlocks, type BlockType, type NewsletterBlock } from "@/lib/newsletter/blocks";
import { renderNewsletter } from "@/lib/newsletter/render";
import { callNewsletter, campaignSubtitle, useCampaign, useNewsletterContext, useNewsletterInfo } from "@/lib/newsletter/data";

type Draft = { title: string; periodLabel: string; subject: string; preheader: string; blocks: NewsletterBlock[] };
type SaveState = { kind: "saved"; at: Date } | { kind: "dirty" } | { kind: "saving" } | { kind: "error"; message: string };

const AUTOSAVE_MS = 1200;

const sinceLabel = (at: Date, now: Date) => {
  const min = Math.floor((now.getTime() - at.getTime()) / 60000);
  return min < 1 ? "à l'instant" : min === 1 ? "il y a 1 min" : min < 60 ? `il y a ${min} min` : `à ${at.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`;
};

/** « 2026-12-01T18:30 » pour un <input type="datetime-local">, en heure locale. */
const localInputValue = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

/** Admin « Newsletter · édition » (SPEC § 4.3, maquette admin/Newsletter-Edition). */
export default function AdminNewsletterEdit() {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { data: campaign, isLoading, error: loadError } = useCampaign(id);
  const { data: ctx, error: ctxError } = useNewsletterContext();
  const { data: info } = useNewsletterInfo();

  const [draft, setDraft] = useState<Draft | null>(null);
  const [save, setSave] = useState<SaveState>({ kind: "saved", at: new Date() });
  const [openBlock, setOpenBlock] = useState<string | null>(null);
  const [mobilePreview, setMobilePreview] = useState(false);
  // Sur téléphone, l'aperçu est toujours celui du mobile (pas d'onglets)
  const isMobile = useIsMobile();
  const [testTo, setTestTo] = useState("");
  const [busy, setBusy] = useState<null | "test" | "send" | "schedule" | "unschedule">(null);
  const [confirmSend, setConfirmSend] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduleAt, setScheduleAt] = useState("");
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (user?.email && !testTo) setTestTo(user.email);
  }, [user?.email, testTo]);

  // Le brouillon local est initialisé une fois, depuis la base
  useEffect(() => {
    if (!campaign || draft) return;
    setDraft({
      title: campaign.title,
      periodLabel: campaign.period_label,
      subject: campaign.subject,
      preheader: campaign.preheader,
      blocks: parseBlocks(campaign.blocks),
    });
    setSave({ kind: "saved", at: new Date(campaign.updated_at) });
  }, [campaign, draft]);

  const status = campaign?.status ?? "draft";
  const editable = status === "draft" || status === "failed";

  const html = useMemo(
    () => (draft && ctx ? renderNewsletter({ subject: draft.subject, preheader: draft.preheader, periodLabel: draft.periodLabel, blocks: draft.blocks }, ctx) : ""),
    [draft, ctx],
  );

  // Enregistrement : le dernier état connu, pour l'envoi immédiat d'un brouillon modifié
  const latest = useRef({ draft, html });
  latest.current = { draft, html };

  const persist = useCallback(async () => {
    const { draft: d, html: h } = latest.current;
    if (!d || !id || !h) return;
    setSave({ kind: "saving" });
    const { error } = await db
      .from("newsletter_campaigns")
      .update({
        title: d.title.trim() || "Newsletter sans titre",
        period_label: d.periodLabel,
        subject: d.subject,
        preheader: d.preheader,
        blocks: d.blocks,
        html: h,
        updated_by: user?.id ?? null,
      })
      .eq("id", id)
      .in("status", ["draft", "failed"]);
    if (error) {
      setSave({ kind: "error", message: error.message });
      throw new Error(error.message);
    }
    setSave({ kind: "saved", at: new Date() });
    queryClient.invalidateQueries({ queryKey: ["newsletter", "campaigns"] });
  }, [id, user?.id, queryClient]);

  // Enregistrement automatique, AUTOSAVE_MS après la dernière modification
  const dirtyRef = useRef(false);
  useEffect(() => {
    if (!dirtyRef.current || !editable) return;
    const t = window.setTimeout(() => {
      dirtyRef.current = false;
      persist().catch((e) => toast.error("Enregistrement impossible : " + errorMessage(e)));
    }, AUTOSAVE_MS);
    return () => clearTimeout(t);
  }, [draft, editable, persist]);

  // Avant de quitter l'onglet avec des modifications en attente
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (dirtyRef.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);

  const update = (patch: Partial<Draft>) => {
    dirtyRef.current = true;
    setSave({ kind: "dirty" });
    setDraft((d) => (d ? { ...d, ...patch } : d));
  };
  const updateBlock = (b: NewsletterBlock) => update({ blocks: draft!.blocks.map((x) => (x.id === b.id ? b : x)) });
  /** Déplace le bloc `from` pour qu'il occupe la position `to` (index après retrait). */
  const moveBlock = (from: number, to: number) => {
    if (to < 0 || to >= draft!.blocks.length || to === from) return;
    const blocks = [...draft!.blocks];
    const [b] = blocks.splice(from, 1);
    blocks.splice(to, 0, b);
    update({ blocks });
  };
  const removeBlock = (blockId: string, title: string) => {
    const before = draft!.blocks;
    update({ blocks: before.filter((b) => b.id !== blockId) });
    toast(`Bloc « ${title} » retiré`, { action: { label: "Annuler", onClick: () => update({ blocks: before }) } });
  };

  // Glisser-déposer natif (édition sur ordinateur seulement) : le bloc n'est
  // déplaçable que lorsqu'on tient sa poignée, pour ne pas gêner la saisie.
  const [armed, setArmed] = useState<string | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  /** Position d'insertion visée : avant le bloc d'index `drop` (length = à la fin) */
  const [drop, setDrop] = useState<number | null>(null);
  const endDrag = () => {
    setArmed(null);
    setDragging(null);
    setDrop(null);
  };
  const onDropBlock = () => {
    if (dragging !== null && drop !== null) moveBlock(dragging, drop > dragging ? drop - 1 : drop);
    endDrag();
  };
  const addBlock = (type: BlockType) => {
    const b = newBlock(type);
    update({ blocks: [...draft!.blocks, b] });
    setOpenBlock(b.id);
  };

  /** Enregistre tout de suite les modifications en attente (avant un test ou un envoi). */
  const flush = async () => {
    if (editable && (dirtyRef.current || !campaign?.html)) {
      dirtyRef.current = false;
      await persist();
    }
  };
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["newsletter"] });

  const sendTest = async () => {
    setBusy("test");
    try {
      await flush();
      await callNewsletter({ action: "test", campaignId: id!, to: testTo.trim() });
      toast.success(`Test envoyé à ${testTo.trim()}`);
    } catch (e) {
      toast.error("Test non envoyé : " + errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const sendNow = async () => {
    setBusy("send");
    try {
      await flush();
      const res = await callNewsletter<{ recipients: number; mode: string }>({ action: "send", campaignId: id! });
      toast.success(
        res.mode === "brevo"
          ? `Newsletter confiée à Brevo pour ${res.recipients} contact${res.recipients > 1 ? "s" : ""}`
          : `Newsletter envoyée à ${res.recipients} destinataire${res.recipients > 1 ? "s" : ""}`,
      );
      setConfirmSend(false);
      await refresh();
      navigate("/admin/newsletter?onglet=sent");
    } catch (e) {
      toast.error("Envoi impossible : " + errorMessage(e));
      refresh();
    } finally {
      setBusy(null);
    }
  };

  const schedule = async () => {
    const at = new Date(scheduleAt);
    if (Number.isNaN(at.getTime()) || at.getTime() < Date.now() + 4 * 60_000) {
      toast.error("Choisissez une date et une heure au moins 5 minutes plus tard");
      return;
    }
    setBusy("schedule");
    try {
      await flush();
      const { error } = await db.from("newsletter_campaigns").update({ status: "scheduled", scheduled_at: at.toISOString(), last_error: null }).eq("id", id!).in("status", ["draft", "failed"]);
      if (error) throw new Error(error.message);
      toast.success(`Programmée pour le ${at.toLocaleString("fr-FR", { dateStyle: "full", timeStyle: "short" })}`);
      setScheduleOpen(false);
      await refresh();
    } catch (e) {
      toast.error("Programmation impossible : " + errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const unschedule = async () => {
    setBusy("unschedule");
    const { error } = await db.from("newsletter_campaigns").update({ status: "draft", scheduled_at: null }).eq("id", id!).eq("status", "scheduled");
    setBusy(null);
    if (error) return toast.error("Impossible d'annuler : " + error.message);
    toast.success("Programmation annulée : la newsletter est de nouveau un brouillon");
    refresh();
  };

  const saveLabel =
    save.kind === "saving"
      ? "enregistrement…"
      : save.kind === "dirty"
        ? "modifications en cours…"
        : save.kind === "error"
          ? `non enregistré : ${save.message}`
          : `enregistré automatiquement ${sinceLabel(save.at, now)}`;

  const recipients = info?.recipients ?? null;
  const recipientsLabel =
    recipients === null
      ? ""
      : info?.mode === "test"
        ? `À ${recipients} adresse${recipients > 1 ? "s" : ""} de test`
        : `À ${recipients} contact${recipients > 1 ? "s" : ""} · liste « ${info?.listName ?? "?"} »`;
  /** Ce qui empêche l'envoi */
  const missing = !draft?.subject.trim()
    ? "Il manque l'objet de l'e-mail"
    : info?.mode === "brevo" && !info.listName
      ? "Choisissez la liste Brevo (Réglages d'envoi)"
      : info?.warning
        ? "Brevo injoignable (voir la page Newsletter)"
        : recipients === 0
          ? "Aucun destinataire"
          : null;

  if (loadError || (!isLoading && !campaign)) {
    return (
      <AdminLayout title="Newsletter">
        <p className="mb-4">{loadError ? `Chargement impossible : ${errorMessage(loadError)}` : "Cette newsletter n'existe pas (ou plus)."}</p>
        <Button asChild variant="outline">
          <Link to="/admin/newsletter">Retour aux newsletters</Link>
        </Button>
      </AdminLayout>
    );
  }

  return (
    <AdminLayout title={draft?.title || "Newsletter"} actions={campaign && <StatusPill status={campaign.status} />}>
      {!draft || !campaign ? (
        <div className="space-y-3">
          <Skeleton className="h-10 w-1/2" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-3">
            <Button asChild variant="outline" size="icon" className="h-11 w-11">
              <Link to="/admin/newsletter" aria-label="Retour à la liste des newsletters">
                <ArrowLeft className="h-5 w-5" />
              </Link>
            </Button>
            <p className={`text-sm ${save.kind === "error" ? "font-semibold text-red-700" : "text-loom-text-muted"}`} aria-live="polite">
              {editable ? `${status === "failed" ? "Échec du dernier envoi" : "Brouillon"} · ${saveLabel}` : campaignSubtitle(campaign)}
            </p>
          </div>

          {status === "failed" && campaign.last_error && (
            <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              Le dernier envoi a échoué : {campaign.last_error}. Vous pouvez corriger et renvoyer.
            </p>
          )}
          {ctxError && (
            <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              Données du site illisibles (événements, codes, partenaires) : {errorMessage(ctxError)}
            </p>
          )}

          <ActionBar
            editable={editable}
            status={status}
            testTo={testTo}
            setTestTo={setTestTo}
            busy={busy}
            recipientsLabel={recipientsLabel}
            onTest={sendTest}
            onSchedule={() => {
              setScheduleAt(localInputValue(new Date(Date.now() + 60 * 60_000)));
              setScheduleOpen(true);
            }}
            onSend={() => setConfirmSend(true)}
            onUnschedule={unschedule}
            canSend={!!ctx && !!info && !missing}
            missing={missing}
          />

          <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
            {/* Colonne d'édition (ordinateur seulement : SPEC « pas de rédaction sur mobile ») */}
            <div className={editable ? "hidden space-y-6 lg:block" : "hidden"}>
              <section className="space-y-4 rounded-2xl border border-loom-border p-4 md:p-5" aria-label="E-mail">
                <div className="space-y-1.5">
                  <Label htmlFor="nl-subject">Objet de l'e-mail</Label>
                  <Input id="nl-subject" value={draft.subject} maxLength={150} onChange={(e) => update({ subject: e.target.value })} placeholder="🐻 La Bearsletter de décembre : …" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="nl-preheader">
                    Texte d'aperçu <span className="font-normal text-loom-text-muted">(affiché après l'objet dans la boîte de réception)</span>
                  </Label>
                  <Input id="nl-preheader" value={draft.preheader} maxLength={150} onChange={(e) => update({ preheader: e.target.value })} />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="nl-title">Nom dans l'admin</Label>
                    <Input id="nl-title" value={draft.title} maxLength={120} onChange={(e) => update({ title: e.target.value })} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="nl-period">Période (en-tête de l'e-mail)</Label>
                    <Input id="nl-period" value={draft.periodLabel} maxLength={60} onChange={(e) => update({ periodLabel: e.target.value })} placeholder="Décembre 2026" />
                  </div>
                </div>
              </section>

              <section aria-labelledby="h-blocks" className="space-y-3">
                <div className="flex items-baseline justify-between">
                  <h2 id="h-blocks" className="text-lg font-bold">
                    Contenu
                  </h2>
                  <span className="text-sm text-loom-text-muted">Glisser ⠿ pour réordonner</span>
                </div>
                {!ctx ? (
                  <Skeleton className="h-40 w-full" />
                ) : (
                  <ol className="space-y-3">
                    {draft.blocks.map((block, i) => {
                      const meta = BLOCK_META[block.type];
                      const summary = blockSummary(block, ctx);
                      const open = openBlock === block.id;
                      return (
                        <li
                          key={block.id}
                          draggable={armed === block.id}
                          onDragStart={(e) => {
                            e.dataTransfer.effectAllowed = "move";
                            e.dataTransfer.setData("text/plain", block.id);
                            setDragging(i);
                          }}
                          onDragOver={(e) => {
                            if (dragging === null) return;
                            e.preventDefault();
                            const r = e.currentTarget.getBoundingClientRect();
                            setDrop(e.clientY < r.top + r.height / 2 ? i : i + 1);
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            onDropBlock();
                          }}
                          onDragEnd={endDrag}
                          className={`relative rounded-2xl border bg-loom-surface ${open ? "border-amber-400 shadow-sm" : "border-loom-border"} ${dragging === i ? "opacity-40" : ""}`}
                        >
                          {/* Repère d'insertion pendant le glisser-déposer */}
                          {dragging !== null && drop === i && drop !== dragging && drop !== dragging + 1 && (
                            <span aria-hidden="true" className="absolute -top-2 left-2 right-2 h-1 rounded-full bg-amber-500" />
                          )}
                          {dragging !== null && i === draft.blocks.length - 1 && drop === draft.blocks.length && dragging !== i && (
                            <span aria-hidden="true" className="absolute -bottom-2 left-2 right-2 h-1 rounded-full bg-amber-500" />
                          )}
                          <div className="flex items-center gap-2 p-3 pl-1.5 pr-1.5">
                            <button
                              type="button"
                              className="flex h-11 w-7 flex-none cursor-grab items-center justify-center rounded-md text-loom-text-muted hover:bg-loom-surface-2 hover:text-loom-text active:cursor-grabbing"
                              aria-label={`Déplacer le bloc ${summary.title} (glisser, ou flèches haut et bas)`}
                              onMouseDown={() => setArmed(block.id)}
                              onMouseUp={() => dragging === null && setArmed(null)}
                              onKeyDown={(e) => {
                                if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                                  e.preventDefault();
                                  moveBlock(i, e.key === "ArrowUp" ? i - 1 : i + 1);
                                }
                              }}
                            >
                              <GripVertical aria-hidden="true" className="h-5 w-5" />
                            </button>
                            <span aria-hidden="true" className="flex h-11 w-11 flex-none items-center justify-center rounded-xl bg-amber-100 text-xl">
                              {meta.icon}
                            </span>
                            <button
                              type="button"
                              className="flex min-w-0 flex-1 flex-col text-left"
                              aria-expanded={open}
                              aria-controls={`panel-${block.id}`}
                              onClick={() => setOpenBlock(open ? null : block.id)}
                            >
                              <span className="flex items-center gap-1.5 font-bold">
                                <span className="truncate">{summary.title}</span>
                                <ChevronDown aria-hidden="true" className={`h-4 w-4 flex-none transition-transform ${open ? "rotate-180" : ""}`} />
                              </span>
                              <span className="truncate text-sm text-loom-text-muted">{summary.desc}</span>
                            </button>
                            <Button
                              variant="ghost"
                              className="h-11 w-11 flex-none p-0 text-loom-text-muted hover:bg-red-50 hover:text-red-700"
                              aria-label={`Retirer le bloc ${summary.title}`}
                              title="Retirer le bloc"
                              onClick={() => removeBlock(block.id, summary.title)}
                            >
                              <Trash2 className="h-5 w-5" />
                            </Button>
                          </div>
                          {open && (
                            <div id={`panel-${block.id}`} className="border-t border-loom-border p-4">
                              <BlockEditor block={block} onChange={updateBlock} ctx={ctx} />
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                )}
                {/* modal={false} : pas de verrouillage du défilement. Sinon l'éditeur Markdown
                    monté à l'ajout d'un bloc texte empêchait Radix de le lever, et la page
                    ne défilait plus (même souci que components/ui/dialog.tsx). */}
                <DropdownMenu modal={false}>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-loom-border-strong font-semibold text-amber-900 hover:bg-amber-50"
                    >
                      <Plus aria-hidden="true" className="h-5 w-5" /> Ajouter un bloc : texte, article, photo, bouton…
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="center" className="w-64">
                    {ADDABLE_BLOCKS.map((type) => (
                      <DropdownMenuItem key={type} onClick={() => addBlock(type)}>
                        <span aria-hidden="true" className="mr-2">
                          {BLOCK_META[type].icon}
                        </span>
                        {BLOCK_META[type].label}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              </section>
            </div>

            {/* Aperçu */}
            <aside aria-labelledby="h-preview" className={`space-y-3 ${editable ? "lg:sticky lg:top-6 lg:self-start" : "lg:col-span-2 lg:mx-auto lg:w-full lg:max-w-[760px]"}`}>
              {editable && (
                <p className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 lg:hidden">
                  <Monitor aria-hidden="true" className="mt-0.5 h-4 w-4 flex-none" />
                  La rédaction se fait sur ordinateur. Ici : consulter, s'envoyer un test et envoyer.
                </p>
              )}
              <div className="flex items-center justify-between gap-3">
                <h2 id="h-preview" className="text-lg font-bold">
                  Aperçu
                </h2>
                <div role="tablist" aria-label="Format de l'aperçu" className="hidden gap-1 rounded-xl bg-loom-surface-2 p-1 ring-1 ring-loom-border sm:flex">
                  {[false, true].map((m) => (
                    <button
                      key={String(m)}
                      type="button"
                      role="tab"
                      aria-selected={mobilePreview === m}
                      onClick={() => setMobilePreview(m)}
                      className={`h-9 rounded-[9px] px-3.5 text-sm ${mobilePreview === m ? "bg-loom-surface font-bold shadow-sm" : "text-loom-text-2"}`}
                    >
                      {m ? "Mobile" : "Ordinateur"}
                    </button>
                  ))}
                </div>
              </div>
              {/* Envoyée : l'e-mail tel qu'il est parti ; sinon le rendu à jour */}
              {(!editable && campaign.html) || html ? (
                <NewsletterPreview html={!editable && campaign.html ? campaign.html : html} mobile={mobilePreview || isMobile} />
              ) : (
                <Skeleton className="h-[600px] w-full rounded-2xl" />
              )}
            </aside>
          </div>
        </div>
      )}

      <Dialog open={confirmSend} onOpenChange={(o) => !busy && setConfirmSend(o)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Envoyer « {draft?.title} » maintenant ?</DialogTitle>
            <DialogDescription>
              {info?.mode === "test"
                ? `Mode test : elle part vers les ${recipients ?? "?"} adresses de la liste de test, pas vers les adhérents.`
                : `Brevo l'envoie aux ${recipients ?? "?"} contacts de la liste « ${info?.listName ?? "?"} ».`}{" "}
              Un envoi ne peut pas être annulé.
            </DialogDescription>
          </DialogHeader>
          <p className="rounded-lg bg-loom-surface-2 p-3 text-sm">
            <span className="font-semibold">Objet :</span> {draft?.subject || "—"}
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmSend(false)} disabled={busy === "send"}>
              Annuler
            </Button>
            <Button className="bg-primary text-primary-foreground hover:bg-primary/90" onClick={sendNow} disabled={busy === "send"}>
              <Send className="mr-2 h-4 w-4" /> {busy === "send" ? "Envoi…" : "Envoyer"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={scheduleOpen} onOpenChange={(o) => !busy && setScheduleOpen(o)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Programmer l'envoi</DialogTitle>
            <DialogDescription>La newsletter partira automatiquement à cette heure (à 5 minutes près). Elle ne sera plus modifiable, sauf en annulant la programmation.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="nl-schedule">Date et heure (heure de Paris)</Label>
            <Input id="nl-schedule" type="datetime-local" value={scheduleAt} min={localInputValue(new Date())} onChange={(e) => setScheduleAt(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setScheduleOpen(false)} disabled={busy === "schedule"}>
              Annuler
            </Button>
            <Button className="bg-primary text-primary-foreground hover:bg-primary/90" onClick={schedule} disabled={busy === "schedule"}>
              <Clock className="mr-2 h-4 w-4" /> Programmer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AdminLayout>
  );
}

function ActionBar(props: {
  editable: boolean;
  status: string;
  testTo: string;
  setTestTo: (v: string) => void;
  busy: string | null;
  recipientsLabel: string;
  canSend: boolean;
  /** Ce qui empêche l'envoi, affiché à la place du nombre de destinataires */
  missing: string | null;
  onTest: () => void;
  onSchedule: () => void;
  onSend: () => void;
  onUnschedule: () => void;
}) {
  const { editable, status, testTo, setTestTo, busy, recipientsLabel, canSend } = props;
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-loom-border bg-loom-surface-2 p-3 lg:flex-row lg:items-center lg:justify-between">
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          props.onTest();
        }}
      >
        <Label htmlFor="nl-test-to" className="font-normal text-loom-text-2">
          Test à
        </Label>
        <Input id="nl-test-to" type="email" required value={testTo} onChange={(e) => setTestTo(e.target.value)} className="h-11 w-full min-w-0 bg-loom-surface sm:w-64" />
        <Button type="submit" variant="outline" className="h-11" disabled={!!busy || !testTo.trim()}>
          {busy === "test" ? "Envoi du test…" : "Envoyer un test"}
        </Button>
      </form>
      {editable ? (
        <div className="flex flex-wrap items-center gap-2 lg:justify-end">
          {!canSend && props.missing ? (
            <span className="text-sm font-semibold text-orange-800">{props.missing}</span>
          ) : (
            recipientsLabel && <span className="text-sm text-loom-text-muted">{recipientsLabel}</span>
          )}
          <Button variant="outline" className="hidden h-11 lg:inline-flex" onClick={props.onSchedule} disabled={!!busy || !canSend}>
            <Clock className="mr-2 h-4 w-4" /> Programmer
          </Button>
          <Button className="h-11 bg-primary text-primary-foreground hover:bg-primary/90" onClick={props.onSend} disabled={!!busy || !canSend}>
            Envoyer maintenant
          </Button>
        </div>
      ) : status === "scheduled" ? (
        <Button variant="outline" className="h-11" onClick={props.onUnschedule} disabled={!!busy}>
          Annuler la programmation
        </Button>
      ) : null}
    </div>
  );
}
