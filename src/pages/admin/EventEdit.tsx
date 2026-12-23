import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Copy, Info, Link2, Loader2, Ticket, Trash2, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { db } from "@/db/client";
import type { Database, Tables } from "@/db/types";
import { useAuth } from "@/contexts/AuthContext";
import EditorShell, { type EditorMode } from "@/components/admin/editor/EditorShell";
import { CoverImageField, EditorSection, Field } from "@/components/admin/editor/EditorParts";
import MarkdownField from "@/components/admin/MarkdownField";
import EventPageView from "@/components/event/EventPageView";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { slugify } from "@/lib/slug";
import { errorMessage } from "@/lib/utils";
import { eventCity } from "@/lib/eventPlace";
import { geocodeAddress } from "@/lib/geocode";
import { todayISO } from "@/lib/eventDates";
import { DEFAULT_COVER_IMAGE, isPlaceholderImage } from "@/lib/coverImage";
import { formatPriceSummary, getCapacity, isSaleEnded, parseRegistrationLink, registrationLinkValue } from "@/lib/ticketing";
import type { Admission } from "@/lib/eventChips";

/**
 * Création / modification d'un événement en pleine page (/admin/events/nouveau,
 * /admin/events/<id>, /admin/events/nouveau?copie=<id> pour dupliquer).
 */

type EventRow = Tables<"events">;

type EventForm = {
  title: string;
  date: string;
  time: string;
  location: string;
  description: string;
  image: string;
  published: boolean;
  slug: string;
  /** « Lien d'inscription » : billetterie HelloAsso reconnue automatiquement, sinon lien externe */
  link: string;
  ticket_capacity: string;
  ticket_member_discount: boolean;
  /** Sans billetterie HelloAsso : « Entrée libre » ou « Sur réservation », obligatoire */
  admission: "" | Admission;
};

const EMPTY_FORM: EventForm = {
  title: "",
  date: "",
  time: "",
  location: "",
  description: "",
  image: "",
  published: false,
  slug: "",
  link: "",
  ticket_capacity: "",
  ticket_member_discount: false,
  admission: "",
};

/** Ligne fictive pour l'aperçu d'un événement pas encore enregistré. */
const BLANK_ROW: EventRow = {
  id: "apercu",
  title: "",
  description: "",
  date: todayISO(),
  time: "",
  location: "",
  image: "",
  slug: "",
  published: false,
  created_at: "",
  updated_at: "",
  author_id: null,
  registration_url: null,
  helloasso_form_slug: null,
  helloasso_form_type: "Event",
  ticket_capacity: null,
  helloasso_capacity: null,
  tickets_sold: null,
  tickets_sold_discounted: null,
  ticket_member_discount: false,
  ticket_prices: null,
  helloasso_synced_at: null,
  tickets_remaining: null,
  helloasso_sale_start_date: null,
  helloasso_sale_end_date: null,
  helloasso_auto_published_at: null,
  latitude: null,
  longitude: null,
  admission: null,
};

/** Accès d'un événement sans billetterie HelloAsso (badge sur la fiche et les cartes d'agenda). */
const ADMISSION_OPTIONS: { value: Admission; label: string; hint: string }[] = [
  { value: "free", label: "Entrée libre", hint: "Badge « Entrée libre » ; la page indique « Entrée libre, pas besoin de réserver »." },
  { value: "booking", label: "Sur réservation", hint: "Badge « Sur réservation » ; avec un lien ci-dessus, bouton « S'inscrire » vers ce lien." },
];

const LOCATION_EXAMPLE = "Le Marvelous - 3 rue Saint-Ravy 34000 Montpellier";

const formFromRow = (row: EventRow): EventForm => ({
  title: row.title,
  date: row.date,
  time: row.time,
  location: row.location,
  description: row.description,
  image: row.image,
  published: row.published,
  slug: row.slug,
  link: registrationLinkValue(row),
  ticket_capacity: row.ticket_capacity?.toString() ?? "",
  ticket_member_discount: row.ticket_member_discount,
  admission: row.admission === "free" || row.admission === "booking" ? row.admission : "",
});

/** "" → null (pas de jauge) ; entier > 0 → nombre ; sinon undefined (invalide). */
const parseCapacity = (value: string): number | null | undefined => {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isInteger(n) && n > 0 ? n : undefined;
};

const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString("fr-FR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

/** 23505 sur helloasso_form_slug : billetterie déjà reliée à un autre événement. */
const describeSaveError = (error: unknown) => {
  const code = error && typeof error === "object" && "code" in error ? (error as { code?: unknown }).code : undefined;
  const message = errorMessage(error);
  if (code === "23505" && message.includes("helloasso_form_slug")) return "cette billetterie HelloAsso est déjà reliée à un autre événement";
  if (code === "23505" && message.includes("slug")) return "un autre événement utilise déjà cette adresse de page";
  return message;
};

type Errors = Partial<Record<keyof EventForm, string>>;

const FIELD_IDS: Record<keyof EventForm, string> = {
  title: "event-title",
  date: "event-date",
  time: "event-time",
  location: "event-location",
  description: "event-description",
  image: "event-image",
  published: "event-published",
  slug: "event-slug",
  link: "event-link",
  ticket_capacity: "event-capacity",
  ticket_member_discount: "event-discount",
  admission: "event-admission",
};

const describedBy = (key: keyof EventForm, errors: Errors, hint = true) =>
  [errors[key] && `${FIELD_IDS[key]}-error`, hint && `${FIELD_IDS[key]}-hint`].filter(Boolean).join(" ") || undefined;

export default function EventEdit() {
  const { id = "nouveau" } = useParams();
  const isNew = id === "nouveau";
  const [searchParams] = useSearchParams();
  const copyFrom = isNew ? searchParams.get("copie") : null;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();

  const [saved, setSaved] = useState<EventRow | null>(null);
  const [form, setForm] = useState<EventForm>(EMPTY_FORM);
  const [snapshot, setSnapshot] = useState<EventForm>(EMPTY_FORM);
  const [loading, setLoading] = useState(!isNew || !!copyFrom);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [mode, setMode] = useState<EditorMode>("edit");
  const [deleteOpen, setDeleteOpen] = useState(false);
  /**
   * Code adhérent (code promo HelloAsso réservé aux adhérents) : table privée
   * event_member_codes, lisible par les seuls admins, reprise par la newsletter.
   * Jamais une colonne de `events`, que les visiteurs peuvent lire.
   */
  const [memberCode, setMemberCode] = useState("");
  const [memberCodeSnapshot, setMemberCodeSnapshot] = useState("");

  // Chargement : l'événement à modifier, ou celui à dupliquer
  useEffect(() => {
    let cancelled = false;
    const sourceId = isNew ? copyFrom : id;
    if (!sourceId) {
      setSaved(null);
      setForm(EMPTY_FORM);
      setSnapshot(EMPTY_FORM);
      setLoading(false);
      return;
    }
    setLoading(true);
    void (async () => {
      const { data, error } = await db.from("events").select("*").eq("id", sourceId).maybeSingle();
      if (cancelled) return;
      if (error || !data) {
        toast.error(error ? "Chargement impossible : " + errorMessage(error) : "Événement introuvable");
        navigate("/admin/events", { replace: true });
        return;
      }
      if (isNew) {
        // Copie : brouillon sans date ; une billetterie HelloAsso ne peut être reliée qu'à un seul événement
        const copy: EventForm = {
          ...formFromRow(data),
          date: "",
          published: false,
          slug: `${data.slug}-copie-${Date.now().toString(36)}`,
          link: data.registration_url ?? "",
        };
        setSaved(null);
        setForm(copy);
        setSnapshot(EMPTY_FORM);
        toast.info("Événement dupliqué en brouillon : il reste à choisir la date.");
        setMemberCode("");
        setMemberCodeSnapshot("");
      } else {
        setSaved(data);
        setForm(formFromRow(data));
        setSnapshot(formFromRow(data));
        const { data: mc, error: mcError } = await db.from("event_member_codes").select("code").eq("event_id", data.id).maybeSingle();
        if (mcError) console.error("Code adhérent illisible :", mcError.message);
        if (cancelled) return;
        setMemberCode(mc?.code ?? "");
        setMemberCodeSnapshot(mc?.code ?? "");
      }
      setErrors({});
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [id, isNew, copyFrom, navigate]);

  const dirty = useMemo(
    () => JSON.stringify(form) !== JSON.stringify(snapshot) || memberCode !== memberCodeSnapshot,
    [form, snapshot, memberCode, memberCodeSnapshot],
  );
  const link = useMemo(() => parseRegistrationLink(form.link), [form.link]);
  const linkedHelloAsso = link.kind === "helloasso" ? link.slug : null;
  const syncedForm = !!saved?.helloasso_form_slug && saved.helloasso_form_slug === linkedHelloAsso;

  const set = <K extends keyof EventForm>(key: K, value: EventForm[K]) => {
    setForm((prev) => {
      const next = { ...prev, [key]: value };
      // Adresse de la page tirée du titre tant que l'événement n'a jamais été publié
      if (key === "title" && !saved?.published) next.slug = slugify(String(value));
      return next;
    });
    if (errors[key]) setErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  const validate = (): Errors => {
    const e: Errors = {};
    if (!form.title.trim()) e.title = "Le titre est obligatoire.";
    if (!form.date) e.date = "La date est obligatoire.";
    if (!form.time.trim()) e.time = "L'heure est obligatoire.";
    if (!form.location.trim()) e.location = "Le lieu est obligatoire.";
    else if (form.date >= todayISO() && !eventCity(form.location)) {
      e.location = `Ville non reconnue : indiquez le code postal et la ville (ex. « ${LOCATION_EXAMPLE} »).`;
    }
    if (!form.description.trim()) e.description = "La description est obligatoire.";
    if (!slugify(form.slug)) e.slug = "L'adresse de la page est obligatoire.";
    if (link.kind === "invalid") e.link = link.reason;
    if (parseCapacity(form.ticket_capacity) === undefined) e.ticket_capacity = "Un nombre entier de places, supérieur à 0.";
    if (link.kind !== "helloasso" && !form.admission) e.admission = "Choisissez « Entrée libre » ou « Sur réservation ».";
    return e;
  };

  /** Code adhérent : seulement pour une billetterie HelloAsso ; vide = supprimé. */
  const saveMemberCode = async (eventId: string) => {
    if (link.kind !== "helloasso" || memberCode.trim() === memberCodeSnapshot) return;
    const code = memberCode.trim();
    const { error } = code
      ? await db.from("event_member_codes").upsert({ event_id: eventId, code })
      : await db.from("event_member_codes").delete().eq("event_id", eventId);
    if (error) throw new Error(`code adhérent : ${error.message}`);
    setMemberCode(code);
    setMemberCodeSnapshot(code);
  };

  /** Plan OpenStreetMap : recalculé seulement si le lieu a changé (ou n'a pas encore de coordonnées). */
  const coordinates = async () => {
    if (saved && saved.location === form.location && saved.latitude !== null && saved.longitude !== null) return {};
    const found = await geocodeAddress(form.location);
    if (!found) toast.warning("Adresse introuvable sur OpenStreetMap : la page affichera le lien d'itinéraire, sans plan.");
    return found ?? { latitude: null, longitude: null };
  };

  const save = async () => {
    const found = validate();
    setErrors(found);
    const firstError = (Object.keys(found) as (keyof EventForm)[])[0];
    if (firstError) {
      toast.error("Il manque des informations : voir les champs signalés en rouge.");
      setMode("edit");
      setTimeout(() => document.getElementById(FIELD_IDS[firstError])?.focus(), 0);
      return;
    }

    setSaving(true);
    try {
      const formSlug = link.kind === "helloasso" ? link.slug : null;
      const payload = {
        title: form.title.trim(),
        date: form.date,
        time: form.time.trim(),
        location: form.location.trim(),
        description: form.description,
        image: isPlaceholderImage(form.image) ? DEFAULT_COVER_IMAGE : form.image,
        published: form.published,
        slug: slugify(form.slug),
        registration_url: link.kind === "link" ? link.url : null,
        helloasso_form_slug: formSlug,
        ...(link.kind === "helloasso" ? { helloasso_form_type: link.formType } : {}),
        ticket_capacity: parseCapacity(form.ticket_capacity) ?? null,
        ticket_member_discount: link.kind === "helloasso" && form.ticket_member_discount,
        admission: link.kind === "helloasso" ? null : form.admission || null,
        ...(await coordinates()),
      };

      if (!saved) {
        const { data, error } = await db
          .from("events")
          .insert({ ...payload, author_id: user?.id })
          .select("*")
          .single();
        if (error) throw error;
        setSaved(data);
        setForm(formFromRow(data));
        setSnapshot(formFromRow(data));
        await saveMemberCode(data.id);
        toast.success("Événement créé");
        navigate(`/admin/events/${data.id}`, { replace: true });
      } else {
        const update: Database["public"]["Tables"]["events"]["Update"] = {
          ...payload,
          updated_at: new Date().toISOString(),
          // Billetterie changée ou retirée : les chiffres synchronisés concernaient
          // l'ancienne, on les vide jusqu'à la prochaine synchro. La jauge saisie ici reste.
          ...(formSlug !== saved.helloasso_form_slug && {
            tickets_sold: null,
            tickets_sold_discounted: null,
            ticket_prices: null,
            helloasso_capacity: null,
            helloasso_synced_at: null,
            helloasso_sale_start_date: null,
            helloasso_sale_end_date: null,
            helloasso_auto_published_at: null,
          }),
        };
        const { data, error } = await db.from("events").update(update).eq("id", saved.id).select("*").single();
        if (error) throw error;
        setSaved(data);
        setForm(formFromRow(data));
        setSnapshot(formFromRow(data));
        await saveMemberCode(data.id);
        toast.success("Modifications enregistrées");
      }
      void queryClient.invalidateQueries({ queryKey: ["event"] });
    } catch (error) {
      toast.error("Enregistrement impossible : " + describeSaveError(error));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!saved) return;
    const { error } = await db.from("events").delete().eq("id", saved.id);
    if (error) {
      toast.error("Suppression impossible : " + errorMessage(error));
      return;
    }
    toast.success(`« ${saved.title} » supprimé`);
    setSnapshot(form); // plus rien à protéger
    navigate("/admin/events");
  };

  // Aperçu : la ligne enregistrée (chiffres de billetterie) + le formulaire en cours
  const previewRow: EventRow = {
    ...(saved ?? BLANK_ROW),
    title: form.title || "Titre de l'événement",
    date: form.date || todayISO(),
    time: form.time,
    location: form.location || "Lieu à préciser",
    description: form.description,
    image: isPlaceholderImage(form.image) ? DEFAULT_COVER_IMAGE : form.image,
    published: form.published,
    slug: form.slug,
    registration_url: link.kind === "link" ? link.url : null,
    helloasso_form_slug: linkedHelloAsso,
    ticket_capacity: parseCapacity(form.ticket_capacity) ?? null,
    ticket_member_discount: link.kind === "helloasso" && form.ticket_member_discount,
    admission: link.kind === "helloasso" ? null : form.admission || null,
    ...(syncedForm ? {} : { ticket_prices: null, tickets_sold: null, helloasso_capacity: null, tickets_remaining: null, helloasso_sale_end_date: null }),
    // Lieu modifié : l'ancien plan ne correspond plus
    ...(saved && saved.location !== form.location ? { latitude: null, longitude: null } : {}),
  };

  const fromHelloAsso = syncedForm ? "Repris de HelloAsso à chaque synchronisation : modifiez-le sur HelloAsso." : undefined;

  if (loading) {
    return (
      <EditorShell
        title={isNew ? "Nouvel événement" : "Modifier l'événement"}
        backTo="/admin/events"
        backLabel="Événements"
        mode="edit"
        onModeChange={() => {}}
        dirty={false}
        saving
        onSave={() => {}}
        main={<Skeleton className="h-[480px] rounded-2xl" />}
        sidebar={<Skeleton className="h-[360px] rounded-2xl" />}
        preview={null}
      />
    );
  }

  const statusChip = (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold ${saved?.published ? "bg-green-100 text-green-800" : "bg-loom-surface-2 text-loom-text-2"}`}>
      {saved ? (saved.published ? "Publié" : "Brouillon") : "Pas encore enregistré"}
    </span>
  );

  const salePeriod = (() => {
    if (!syncedForm || !saved) return null;
    if (saved.helloasso_sale_end_date && isSaleEnded(saved)) return "Inscriptions closes (fin des ventes HelloAsso passée).";
    if (!saved.published && saved.helloasso_sale_start_date && new Date(saved.helloasso_sale_start_date) > new Date()) {
      return `Publication automatique à l'ouverture des ventes, le ${formatDateTime(saved.helloasso_sale_start_date)}.`;
    }
    if (saved.helloasso_sale_end_date) return `Inscriptions jusqu'au ${formatDateTime(saved.helloasso_sale_end_date)}.`;
    return null;
  })();

  const main = (
    <>
      {syncedForm && (
        <p className="flex gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <Info aria-hidden="true" className="mt-0.5 h-4 w-4 flex-none" />
          <span>
            Événement relié à une billetterie HelloAsso : le <strong>titre</strong>, la <strong>date</strong>, l'<strong>heure</strong>, le{" "}
            <strong>lieu</strong> et l'<strong>image</strong> sont repris de HelloAsso toutes les 15 minutes. Modifiez-les sur HelloAsso, sinon vos
            changements ici seront remplacés. La description se modifie ici.
          </span>
        </p>
      )}

      <EditorSection title="Présentation">
        <Field id={FIELD_IDS.title} label="Titre" required error={errors.title} hint={fromHelloAsso}>
          <Input
            id={FIELD_IDS.title}
            value={form.title}
            onChange={(e) => set("title", e.target.value)}
            placeholder="Ex. Soirée Bear-Bear à la Table du Maroc"
            className="h-12 text-lg font-semibold"
            aria-invalid={!!errors.title}
            aria-describedby={describedBy("title", errors, !!fromHelloAsso)}
          />
        </Field>

        <Field
          id={FIELD_IDS.image}
          label="Image de couverture"
          hint={fromHelloAsso}
        >
          <CoverImageField
            id={FIELD_IDS.image}
            value={form.image}
            onChange={(url) => set("image", url)}
            hint="Format paysage conseillé : 1200 × 628 px (comme une couverture d'événement Facebook). Sans image, le logo LOOM est utilisé."
          />
        </Field>

        <Field
          id={FIELD_IDS.description}
          label="Description"
          required
          error={errors.description}
          hint="Mise en forme avec la barre d'outils. Pour ajouter une photo dans le texte : bouton photo, ou collez / glissez l'image dans la zone de texte."
        >
          <MarkdownField
            id={FIELD_IDS.description}
            value={form.description}
            onChange={(v) => set("description", v)}
            describedBy={describedBy("description", errors)}
          />
        </Field>
      </EditorSection>
    </>
  );

  const sidebar = (
    <>
      <EditorSection title="Publication">
        <div className="flex items-start gap-3">
          <Switch
            id={FIELD_IDS.published}
            checked={form.published}
            onCheckedChange={(v) => set("published", v)}
            className="mt-0.5 data-[state=checked]:bg-green-600"
          />
          <label htmlFor={FIELD_IDS.published} className="flex cursor-pointer flex-col gap-0.5">
            <span className="font-semibold">{form.published ? "Publié" : "Brouillon"}</span>
            <span className="text-sm text-loom-text-muted">
              {form.published ? "Visible sur le site après enregistrement." : "Visible seulement dans l'admin."}
            </span>
          </label>
        </div>
        {salePeriod && <p className="text-sm text-loom-text-2">{salePeriod}</p>}
        {saved && (
          <div className="flex flex-wrap gap-2 border-t border-loom-border pt-3">
            <Button variant="outline" size="sm" onClick={() => navigate(`/admin/events/nouveau?copie=${saved.id}`)}>
              <Copy aria-hidden="true" className="mr-1.5 h-4 w-4" /> Dupliquer
            </Button>
            <Button variant="outline" size="sm" className="text-red-700 hover:text-red-800" onClick={() => setDeleteOpen(true)}>
              <Trash2 aria-hidden="true" className="mr-1.5 h-4 w-4" /> Supprimer
            </Button>
          </div>
        )}
      </EditorSection>

      <EditorSection title="Date et lieu">
        <div className="grid grid-cols-[minmax(0,1fr)_7.5rem] gap-3">
          <Field id={FIELD_IDS.date} label="Date" required error={errors.date}>
            <Input
              id={FIELD_IDS.date}
              type="date"
              value={form.date}
              onChange={(e) => set("date", e.target.value)}
              aria-invalid={!!errors.date}
              aria-describedby={describedBy("date", errors, false)}
            />
          </Field>
          <Field id={FIELD_IDS.time} label="Heure" required error={errors.time}>
            <Input
              id={FIELD_IDS.time}
              type="time"
              value={form.time}
              onChange={(e) => set("time", e.target.value)}
              aria-invalid={!!errors.time}
              aria-describedby={describedBy("time", errors, false)}
            />
          </Field>
        </div>
        <Field
          id={FIELD_IDS.location}
          label="Lieu"
          required
          error={errors.location}
          hint={
            fromHelloAsso ?? (
              <>
                Nom du lieu, adresse, code postal et ville, ex. « {LOCATION_EXAMPLE} ». La ville sert au filtre de l'agenda, l'adresse au plan et à
                l'itinéraire.
              </>
            )
          }
        >
          <Input
            id={FIELD_IDS.location}
            value={form.location}
            onChange={(e) => set("location", e.target.value)}
            aria-invalid={!!errors.location}
            aria-describedby={describedBy("location", errors)}
          />
        </Field>
        {saved && saved.location === form.location && form.location && (
          <p className="text-xs text-loom-text-muted">
            {saved.latitude !== null ? "✓ Plan d'accès affiché sur la page." : "Adresse introuvable sur OpenStreetMap : pas de plan, seulement le lien d'itinéraire."}
          </p>
        )}
      </EditorSection>

      <EditorSection
        title="Inscription"
        description="Collez le lien de la billetterie HelloAsso, ou de tout autre formulaire d'inscription. Les billetteries HelloAsso de LOOM sont reconnues automatiquement."
      >
        <Field id={FIELD_IDS.link} label="Lien d'inscription" error={errors.link}>
          <Input
            id={FIELD_IDS.link}
            type="url"
            inputMode="url"
            value={form.link}
            onChange={(e) => set("link", e.target.value)}
            placeholder="https://www.helloasso.com/associations/…"
            aria-invalid={!!errors.link}
            aria-describedby={[errors.link && `${FIELD_IDS.link}-error`, `${FIELD_IDS.link}-status`].filter(Boolean).join(" ")}
          />
        </Field>

        <div id={`${FIELD_IDS.link}-status`} aria-live="polite" className="text-sm">
          {link.kind === "helloasso" && (
            <div className="flex flex-col gap-1 rounded-xl border border-green-200 bg-green-50 px-3 py-2.5 text-green-900">
              <span className="flex items-center gap-1.5 font-semibold">
                <Ticket aria-hidden="true" className="h-4 w-4" /> Billetterie HelloAsso reconnue
              </span>
              <span>
                Tarifs, places restantes et paiement s'affichent sur la page.{" "}
                {syncedForm
                  ? saved?.helloasso_synced_at
                    ? `Dernière synchronisation : ${formatDateTime(saved.helloasso_synced_at)}.`
                    : "Synchronisation dans les 15 minutes."
                  : "Les chiffres arriveront à la prochaine synchronisation (15 minutes au plus) après l'enregistrement."}
              </span>
            </div>
          )}
          {link.kind === "link" && (
            <p className="flex gap-1.5 rounded-xl bg-loom-surface-2 px-3 py-2.5 text-loom-text-2">
              {link.note ? <TriangleAlert aria-hidden="true" className="mt-0.5 h-4 w-4 flex-none text-loom-accent-text" /> : <Link2 aria-hidden="true" className="mt-0.5 h-4 w-4 flex-none" />}
              <span>{link.note ?? "Lien externe : le bouton « S'inscrire » de la page ouvrira ce lien."}</span>
            </p>
          )}
          {link.kind === "none" && <p className="text-loom-text-muted">Pas de lien : la page n'aura pas de bouton « S'inscrire ».</p>}
        </div>

        {link.kind !== "helloasso" && (
          <fieldset className="flex flex-col gap-2" aria-describedby={errors.admission ? `${FIELD_IDS.admission}-error` : undefined}>
            <legend className="mb-1.5 text-sm font-semibold">
              Accès<span aria-hidden="true" className="text-loom-accent-text"> *</span>
            </legend>
            {ADMISSION_OPTIONS.map((option, i) => (
              <label
                key={option.value}
                className={`flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-2.5 ${
                  form.admission === option.value ? "border-loom-primary-bg bg-loom-highlight-bg" : "border-loom-border hover:bg-loom-surface-2"
                }`}
              >
                <input
                  type="radio"
                  name="admission"
                  id={i === 0 ? FIELD_IDS.admission : undefined}
                  value={option.value}
                  checked={form.admission === option.value}
                  onChange={() => set("admission", option.value)}
                  className="mt-1 h-4 w-4 accent-[hsl(var(--primary))]"
                />
                <span className="flex flex-col">
                  <span className="font-semibold">{option.label}</span>
                  <span className="text-xs text-loom-text-muted">{option.hint}</span>
                </span>
              </label>
            ))}
            {errors.admission && (
              <p id={`${FIELD_IDS.admission}-error`} className="text-sm font-medium text-red-700">
                {errors.admission}
              </p>
            )}
          </fieldset>
        )}

        {link.kind === "helloasso" && (
          <>
            {syncedForm && saved && (
              <dl className="grid grid-cols-2 gap-2 text-sm">
                <div className="rounded-lg bg-loom-surface-2 px-3 py-2">
                  <dt className="text-loom-text-muted">Inscrits</dt>
                  <dd className="font-bold">
                    {saved.tickets_sold ?? "—"}
                    {getCapacity(saved) ? ` / ${getCapacity(saved)}` : ""}
                    {saved.tickets_sold_discounted ? <span className="font-normal text-loom-text-muted"> · dont {saved.tickets_sold_discounted} tarif réduit</span> : null}
                  </dd>
                </div>
                <div className="rounded-lg bg-loom-surface-2 px-3 py-2">
                  <dt className="text-loom-text-muted">Prix</dt>
                  <dd className="font-bold">{formatPriceSummary(saved.ticket_prices) ?? "—"}</dd>
                </div>
              </dl>
            )}

            <Field
              id={FIELD_IDS.ticket_capacity}
              label="Jauge"
              error={errors.ticket_capacity}
              hint={
                syncedForm && saved?.helloasso_capacity
                  ? `HelloAsso : ${saved.helloasso_capacity} places (limite du tarif). À remplir seulement pour la remplacer.`
                  : "Reprise de la limite du tarif HelloAsso. À remplir seulement si la limite n'est réglée qu'au niveau global sur HelloAsso, qui ne la transmet pas."
              }
            >
              <Input
                id={FIELD_IDS.ticket_capacity}
                type="number"
                min={1}
                step={1}
                inputMode="numeric"
                value={form.ticket_capacity}
                onChange={(e) => set("ticket_capacity", e.target.value)}
                placeholder={syncedForm && saved?.helloasso_capacity ? `${saved.helloasso_capacity} (HelloAsso)` : "Ex. 30"}
                aria-invalid={!!errors.ticket_capacity}
                aria-describedby={describedBy("ticket_capacity", errors)}
              />
            </Field>

            <div className="flex items-start gap-3">
              <Switch
                id={FIELD_IDS.ticket_member_discount}
                checked={form.ticket_member_discount}
                onCheckedChange={(v) => set("ticket_member_discount", v)}
                className="mt-0.5"
                aria-describedby={`${FIELD_IDS.ticket_member_discount}-hint`}
              />
              <div className="flex flex-col gap-0.5">
                <label htmlFor={FIELD_IDS.ticket_member_discount} className="cursor-pointer font-semibold">
                  Tarif réduit adhérent (code promo)
                </label>
                <p id={`${FIELD_IDS.ticket_member_discount}-hint`} className="text-xs text-loom-text-muted">
                  Affiche « Tarif réduit pour les adhérents, avec le code promo LOOM » sous le prix. HelloAsso ne dit pas si un code promo existe :
                  à cocher si vous en avez créé un.
                </p>
              </div>
            </div>

            {form.ticket_member_discount && (
              <div className="flex flex-col gap-1.5 rounded-xl border border-dashed border-amber-400 bg-amber-50 p-3">
                <label htmlFor="event-member-code" className="text-sm font-semibold">
                  Code adhérent (privé) <span className="font-normal text-loom-text-muted">(facultatif)</span>
                </label>
                <Input
                  id="event-member-code"
                  value={memberCode}
                  maxLength={40}
                  autoComplete="off"
                  onChange={(e) => setMemberCode(e.target.value.toUpperCase())}
                  placeholder="Ex. SECSAN2026"
                  className="max-w-xs font-mono uppercase tracking-wide"
                  aria-describedby="event-member-code-hint"
                />
                <p id="event-member-code-hint" className="text-xs text-loom-text-muted">
                  Le code promo HelloAsso réservé aux adhérents. Il n'apparaît <strong>jamais</strong> sur le site public : seule la newsletter
                  l'envoie aux adhérents.
                </p>
              </div>
            )}
          </>
        )}
      </EditorSection>

      <EditorSection title="Adresse de la page">
        <Field
          id={FIELD_IDS.slug}
          label="Fin de l'adresse"
          required
          error={errors.slug}
          hint={
            <>
              lgbt-loom.fr/events/<strong>{slugify(form.slug) || "…"}</strong>
              <br />
              {saved?.published
                ? "Si vous la changez, l'ancienne adresse redirige vers la nouvelle."
                : "Remplie à partir du titre tant que l'événement n'a pas été publié."}
            </>
          }
        >
          <Input
            id={FIELD_IDS.slug}
            value={form.slug}
            onChange={(e) => set("slug", e.target.value)}
            onBlur={() => set("slug", slugify(form.slug))}
            aria-invalid={!!errors.slug}
            aria-describedby={describedBy("slug", errors)}
          />
        </Field>
      </EditorSection>
    </>
  );

  return (
    <>
      <EditorShell
        title={isNew ? "Nouvel événement" : "Modifier l'événement"}
        backTo="/admin/events"
        backLabel="Événements"
        status={
          <span className="flex items-center gap-2">
            {statusChip}
            {saving && <Loader2 aria-label="Enregistrement…" className="h-4 w-4 animate-spin" />}
            {!dirty && saved && !saving && <CheckCircle2 aria-label="Enregistré" className="h-4 w-4 text-green-700" />}
          </span>
        }
        viewUrl={saved?.published ? `/events/${saved.slug}` : null}
        mode={mode}
        onModeChange={setMode}
        dirty={dirty}
        saving={saving}
        onSave={save}
        saveLabel={saved ? "Enregistrer" : "Créer l'événement"}
        main={main}
        sidebar={sidebar}
        preview={<EventPageView event={previewRow} preview />}
      />

      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Supprimer l'événement ?</DialogTitle>
          </DialogHeader>
          <p className="text-loom-text-2">
            « {saved?.title} » sera supprimé définitivement du site.{" "}
            {saved?.helloasso_form_slug &&
              "La billetterie HelloAsso n'est pas touchée : tant qu'elle est à venir sur HelloAsso, elle sera réimportée ici en brouillon à la prochaine synchronisation."}
          </p>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setDeleteOpen(false)}>
              Annuler
            </Button>
            <Button variant="destructive" onClick={remove}>
              Supprimer définitivement
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
