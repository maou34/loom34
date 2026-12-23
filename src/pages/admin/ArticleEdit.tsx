import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Copy, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { db } from "@/db/client";
import type { Tables } from "@/db/types";
import { useAuth } from "@/contexts/AuthContext";
import EditorShell, { type EditorMode } from "@/components/admin/editor/EditorShell";
import { CoverImageField, EditorSection, Field } from "@/components/admin/editor/EditorParts";
import MarkdownField from "@/components/admin/MarkdownField";
import CategoriesDialog from "@/components/admin/CategoriesDialog";
import ArticlePageView from "@/components/article/ArticlePageView";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { slugify } from "@/lib/slug";
import { errorMessage } from "@/lib/utils";
import { useArticleCategories } from "@/lib/articles";
import { DEFAULT_COVER_IMAGE, isPlaceholderImage } from "@/lib/coverImage";

/**
 * Création / modification d'un article en pleine page (/admin/articles/nouveau,
 * /admin/articles/<id>, /admin/articles/nouveau?copie=<id> pour dupliquer).
 */

type ArticleRow = Tables<"articles">;

type ArticleForm = {
  title: string;
  excerpt: string;
  image: string;
  content: string;
  published: boolean;
  slug: string;
  category_id: string;
  is_featured: boolean;
  /** Date affichée sur l'article (AAAA-MM-JJ) */
  date: string;
};

/** Longueur conseillée du chapô (≈ deux lignes dans les cartes) */
const EXCERPT_MAX = 160;

const localDay = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const todayDay = () => localDay(new Date().toISOString());

const emptyForm = (): ArticleForm => ({
  title: "",
  excerpt: "",
  image: "",
  content: "",
  published: false,
  slug: "",
  category_id: "",
  is_featured: false,
  date: todayDay(),
});

const formFromRow = (row: ArticleRow): ArticleForm => ({
  title: row.title,
  excerpt: row.excerpt,
  image: row.image,
  content: row.content,
  published: row.published,
  slug: row.slug,
  category_id: row.category_id ?? "",
  is_featured: row.is_featured,
  date: localDay(row.date),
});

type Errors = Partial<Record<keyof ArticleForm, string>>;

const FIELD_IDS: Record<keyof ArticleForm, string> = {
  title: "article-title",
  excerpt: "article-excerpt",
  image: "article-image",
  content: "article-content",
  published: "article-published",
  slug: "article-slug",
  category_id: "article-category",
  is_featured: "article-featured",
  date: "article-date",
};

const describedBy = (key: keyof ArticleForm, errors: Errors, hint = true) =>
  [errors[key] && `${FIELD_IDS[key]}-error`, hint && `${FIELD_IDS[key]}-hint`].filter(Boolean).join(" ") || undefined;

const describeSaveError = (error: unknown) => {
  const code = error && typeof error === "object" && "code" in error ? (error as { code?: unknown }).code : undefined;
  const message = errorMessage(error);
  if (code === "23505" && message.includes("slug")) return "un autre article utilise déjà cette adresse de page";
  return message;
};

export default function ArticleEdit() {
  const { id = "nouveau" } = useParams();
  const isNew = id === "nouveau";
  const [searchParams] = useSearchParams();
  const copyFrom = isNew ? searchParams.get("copie") : null;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { data: categories = [], refetch: refetchCategories } = useArticleCategories();

  const [saved, setSaved] = useState<ArticleRow | null>(null);
  const [form, setForm] = useState<ArticleForm>(emptyForm);
  const [snapshot, setSnapshot] = useState<ArticleForm>(emptyForm);
  const [loading, setLoading] = useState(!isNew || !!copyFrom);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [mode, setMode] = useState<EditorMode>("edit");
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [categoriesOpen, setCategoriesOpen] = useState(false);

  // Nombre d'articles par catégorie, pour la fenêtre « Gérer les catégories »
  const { data: categoryCounts = {}, refetch: refetchCounts } = useQuery({
    queryKey: ["admin", "articleCategoryCounts"],
    enabled: categoriesOpen,
    queryFn: async () => {
      const { data, error } = await db.from("articles").select("category_id");
      if (error) throw new Error(error.message);
      return (data ?? []).reduce<Record<string, number>>((acc, a) => {
        if (a.category_id) acc[a.category_id] = (acc[a.category_id] ?? 0) + 1;
        return acc;
      }, {});
    },
  });

  useEffect(() => {
    let cancelled = false;
    const sourceId = isNew ? copyFrom : id;
    if (!sourceId) {
      setSaved(null);
      setForm(emptyForm());
      setSnapshot(emptyForm());
      setLoading(false);
      return;
    }
    setLoading(true);
    void (async () => {
      const { data, error } = await db.from("articles").select("*").eq("id", sourceId).maybeSingle();
      if (cancelled) return;
      if (error || !data) {
        toast.error(error ? "Chargement impossible : " + errorMessage(error) : "Article introuvable");
        navigate("/admin/articles", { replace: true });
        return;
      }
      if (isNew) {
        setSaved(null);
        setForm({
          ...formFromRow(data),
          title: `${data.title} (copie)`,
          published: false,
          is_featured: false,
          slug: slugify(`${data.title} copie`),
          date: todayDay(),
        });
        setSnapshot(emptyForm());
        toast.info("Article dupliqué en brouillon : pensez à changer le titre.");
      } else {
        setSaved(data);
        setForm(formFromRow(data));
        setSnapshot(formFromRow(data));
      }
      setErrors({});
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [id, isNew, copyFrom, navigate]);

  const dirty = useMemo(() => JSON.stringify(form) !== JSON.stringify(snapshot), [form, snapshot]);
  const category = categories.find((c) => c.id === form.category_id) ?? null;

  const set = <K extends keyof ArticleForm>(key: K, value: ArticleForm[K]) => {
    setForm((prev) => {
      const next = { ...prev, [key]: value };
      // Adresse de la page tirée du titre tant que l'article n'a jamais été publié
      if (key === "title" && !saved?.published) next.slug = slugify(String(value));
      return next;
    });
    if (errors[key]) setErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  const validate = (): Errors => {
    const e: Errors = {};
    if (!form.title.trim()) e.title = "Le titre est obligatoire.";
    if (!form.excerpt.trim()) e.excerpt = "Le chapô est obligatoire : il s'affiche dans les listes d'articles.";
    if (!form.content.trim()) e.content = "Le texte de l'article est obligatoire.";
    if (!category) e.category_id = "Choisissez une catégorie.";
    if (!form.date) e.date = "La date est obligatoire.";
    if (!slugify(form.slug)) e.slug = "L'adresse de la page est obligatoire.";
    return e;
  };

  /** Un seul article « À la une » (index unique en base) : on retire l'ancien avant d'en marquer un nouveau. */
  const clearFeatured = async (exceptId?: string) => {
    let query = db.from("articles").update({ is_featured: false }).eq("is_featured", true);
    if (exceptId) query = query.neq("id", exceptId);
    const { error } = await query;
    if (error) throw error;
  };

  /** Date choisie : la date enregistrée si le jour n'a pas changé, sinon midi heure locale. */
  const dateValue = () => (saved && localDay(saved.date) === form.date ? saved.date : new Date(`${form.date}T12:00:00`).toISOString());

  const save = async () => {
    const found = validate();
    setErrors(found);
    const firstError = (Object.keys(found) as (keyof ArticleForm)[])[0];
    if (firstError || !category) {
      toast.error("Il manque des informations : voir les champs signalés en rouge.");
      setMode("edit");
      if (firstError) setTimeout(() => document.getElementById(FIELD_IDS[firstError])?.focus(), 0);
      return;
    }

    setSaving(true);
    try {
      const payload = {
        title: form.title.trim(),
        excerpt: form.excerpt.trim(),
        content: form.content,
        image: isPlaceholderImage(form.image) ? DEFAULT_COVER_IMAGE : form.image,
        published: form.published,
        slug: slugify(form.slug),
        // Ancienne colonne texte, toujours NOT NULL : gardée égale au nom de la catégorie
        category: category.name,
        category_id: category.id,
        is_featured: form.is_featured,
        date: dateValue(),
      };
      if (form.is_featured && !saved?.is_featured) await clearFeatured(saved?.id);

      if (!saved) {
        const { data, error } = await db
          .from("articles")
          .insert({ ...payload, author_id: user?.id })
          .select("*")
          .single();
        if (error) throw error;
        setSaved(data);
        setForm(formFromRow(data));
        setSnapshot(formFromRow(data));
        toast.success("Article créé");
        navigate(`/admin/articles/${data.id}`, { replace: true });
      } else {
        const { data, error } = await db
          .from("articles")
          .update({ ...payload, updated_at: new Date().toISOString() })
          .eq("id", saved.id)
          .select("*")
          .single();
        if (error) throw error;
        setSaved(data);
        setForm(formFromRow(data));
        setSnapshot(formFromRow(data));
        toast.success("Modifications enregistrées");
      }
      void queryClient.invalidateQueries({ queryKey: ["article"] });
    } catch (error) {
      toast.error("Enregistrement impossible : " + describeSaveError(error));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!saved) return;
    const { error } = await db.from("articles").delete().eq("id", saved.id);
    if (error) {
      toast.error("Suppression impossible : " + errorMessage(error));
      return;
    }
    toast.success(`« ${saved.title} » supprimé`);
    setSnapshot(form);
    navigate("/admin/articles");
  };

  if (loading) {
    return (
      <EditorShell
        title={isNew ? "Nouvel article" : "Modifier l'article"}
        backTo="/admin/articles"
        backLabel="Articles"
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

  const previewArticle = {
    id: saved?.id ?? "apercu",
    title: form.title || "Titre de l'article",
    slug: form.slug,
    excerpt: form.excerpt,
    image: isPlaceholderImage(form.image) ? DEFAULT_COVER_IMAGE : form.image,
    date: form.date ? new Date(`${form.date}T12:00:00`).toISOString() : new Date().toISOString(),
    is_featured: form.is_featured,
    content: form.content,
    article_categories: category ? { id: category.id, name: category.name } : null,
  };

  const excerptTooLong = form.excerpt.length > EXCERPT_MAX;

  const main = (
    <EditorSection title="Contenu">
      <Field id={FIELD_IDS.title} label="Titre" required error={errors.title}>
        <Input
          id={FIELD_IDS.title}
          value={form.title}
          onChange={(e) => set("title", e.target.value)}
          placeholder="Ex. Retour sur le Loto 2027"
          className="h-12 text-lg font-semibold"
          aria-invalid={!!errors.title}
          aria-describedby={describedBy("title", errors, false)}
        />
      </Field>

      <Field
        id={FIELD_IDS.excerpt}
        label="Chapô"
        required
        error={errors.excerpt}
        aside={
          <span className={`text-xs ${excerptTooLong ? "font-medium text-orange-700" : "text-loom-text-muted"}`} aria-live="polite">
            {form.excerpt.length}/{EXCERPT_MAX}
          </span>
        }
        hint={`Une ou deux phrases qui donnent envie de lire : sous le titre de l'article et dans les listes (coupé au-delà de ${EXCERPT_MAX} caractères).`}
      >
        <Textarea
          id={FIELD_IDS.excerpt}
          value={form.excerpt}
          onChange={(e) => set("excerpt", e.target.value)}
          rows={3}
          aria-invalid={!!errors.excerpt}
          aria-describedby={describedBy("excerpt", errors)}
        />
      </Field>

      <Field id={FIELD_IDS.image} label="Image de couverture">
        <CoverImageField
          id={FIELD_IDS.image}
          value={form.image}
          onChange={(url) => set("image", url)}
          hint="Format paysage conseillé : 1200 × 628 px. Elle illustre aussi l'article quand il est partagé sur Facebook ou WhatsApp. Sans image, le logo LOOM est utilisé."
        />
      </Field>

      <Field
        id={FIELD_IDS.content}
        label="Texte de l'article"
        required
        error={errors.content}
        hint="Mise en forme avec la barre d'outils (intertitres, gras, listes…). Pour ajouter une photo dans le texte : bouton photo, ou collez / glissez l'image dans la zone de texte."
      >
        <MarkdownField id={FIELD_IDS.content} value={form.content} onChange={(v) => set("content", v)} height={640} describedBy={describedBy("content", errors)} />
      </Field>
    </EditorSection>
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
        <Field id={FIELD_IDS.date} label="Date de l'article" required error={errors.date} hint="Affichée sur l'article ; les actualités sont classées de la plus récente à la plus ancienne.">
          <Input
            id={FIELD_IDS.date}
            type="date"
            value={form.date}
            onChange={(e) => set("date", e.target.value)}
            aria-invalid={!!errors.date}
            aria-describedby={describedBy("date", errors)}
          />
        </Field>
        {saved && (
          <div className="flex flex-wrap gap-2 border-t border-loom-border pt-3">
            <Button variant="outline" size="sm" onClick={() => navigate(`/admin/articles/nouveau?copie=${saved.id}`)}>
              <Copy aria-hidden="true" className="mr-1.5 h-4 w-4" /> Dupliquer
            </Button>
            <Button variant="outline" size="sm" className="text-red-700 hover:text-red-800" onClick={() => setDeleteOpen(true)}>
              <Trash2 aria-hidden="true" className="mr-1.5 h-4 w-4" /> Supprimer
            </Button>
          </div>
        )}
      </EditorSection>

      <EditorSection title="Classement">
        <Field
          id={FIELD_IDS.category_id}
          label="Catégorie"
          required
          error={errors.category_id}
          aside={
            <button type="button" className="text-xs font-semibold text-loom-link hover:underline" onClick={() => setCategoriesOpen(true)}>
              Gérer les catégories
            </button>
          }
        >
          <Select value={form.category_id} onValueChange={(v) => set("category_id", v)}>
            <SelectTrigger id={FIELD_IDS.category_id} aria-invalid={!!errors.category_id} aria-describedby={describedBy("category_id", errors, false)}>
              <SelectValue placeholder="Choisir une catégorie" />
            </SelectTrigger>
            <SelectContent>
              {categories.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>

        <div className="flex items-start gap-3">
          <Switch id={FIELD_IDS.is_featured} checked={form.is_featured} onCheckedChange={(v) => set("is_featured", v)} className="mt-0.5" aria-describedby={`${FIELD_IDS.is_featured}-hint`} />
          <div className="flex flex-col gap-0.5">
            <label htmlFor={FIELD_IDS.is_featured} className="cursor-pointer font-semibold">
              À la une
            </label>
            <p id={`${FIELD_IDS.is_featured}-hint`} className="text-xs text-loom-text-muted">
              Mis en avant en grand sur l'accueil et la page Actualités. Un seul article à la fois : l'activer ici le retire de l'ancien. Sans article à la une,
              c'est le plus récent qui est mis en avant.
            </p>
          </div>
        </div>
      </EditorSection>

      <EditorSection title="Adresse de la page">
        <Field
          id={FIELD_IDS.slug}
          label="Fin de l'adresse"
          required
          error={errors.slug}
          hint={
            <>
              lgbt-loom.fr/articles/<strong>{slugify(form.slug) || "…"}</strong>
              <br />
              {saved?.published
                ? "Si vous la changez, l'ancienne adresse redirige vers la nouvelle."
                : "Remplie à partir du titre tant que l'article n'a pas été publié."}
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
        title={isNew ? "Nouvel article" : "Modifier l'article"}
        backTo="/admin/articles"
        backLabel="Articles"
        status={
          <span className="flex items-center gap-2">
            <span
              className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold ${saved?.published ? "bg-green-100 text-green-800" : "bg-loom-surface-2 text-loom-text-2"}`}
            >
              {saved ? (saved.published ? "Publié" : "Brouillon") : "Pas encore enregistré"}
            </span>
            {saving && <Loader2 aria-label="Enregistrement…" className="h-4 w-4 animate-spin" />}
            {!dirty && saved && !saving && <CheckCircle2 aria-label="Enregistré" className="h-4 w-4 text-green-700" />}
          </span>
        }
        viewUrl={saved?.published ? `/articles/${saved.slug}` : null}
        mode={mode}
        onModeChange={setMode}
        dirty={dirty}
        saving={saving}
        onSave={save}
        saveLabel={saved ? "Enregistrer" : "Créer l'article"}
        main={main}
        sidebar={sidebar}
        preview={<ArticlePageView article={previewArticle} />}
      />

      <CategoriesDialog
        kind="articles"
        open={categoriesOpen}
        onOpenChange={setCategoriesOpen}
        categories={categories}
        counts={categoryCounts}
        onChanged={() => {
          void refetchCategories();
          void refetchCounts();
        }}
      />

      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Supprimer l'article ?</DialogTitle>
          </DialogHeader>
          <p className="text-loom-text-2">« {saved?.title} » sera supprimé définitivement du site.</p>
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
