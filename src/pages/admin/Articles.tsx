import { errorMessage } from "@/lib/utils";
import { useState, useEffect, useMemo } from "react";
import AdminLayout from "@/components/admin/AdminLayout";
import { db } from "@/db/client";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Plus, Edit, Trash2, Eye, FileText, Search, MoreHorizontal, CheckCircle2, XCircle, Copy, Image as ImageIcon } from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { getImageUrl } from "@/config";
import { toast } from "sonner";
import PublishToggle from "@/components/admin/PublishToggle";
import { ClearFiltersButton, FilterSelect } from "@/components/admin/ListFilters";
import { ALL, useUrlFilters } from "@/lib/urlFilters";
import { 
  Dialog, 
  DialogContent, 
  DialogHeader, 
  DialogTitle, 
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import CategoriesDialog from "@/components/admin/CategoriesDialog";
import { useArticleCategories } from "@/lib/articles";
import { Star, Tags } from "lucide-react";

interface Article {
  id: string;
  title: string;
  category: string;
  date: string;
  published: boolean;
  slug: string;
  content: string;
  excerpt: string;
  image: string;
  category_id: string | null;
  is_featured: boolean;
  article_categories: { name: string } | null;
}

type ListTab = "all" | "published" | "drafts";
const LIST_TABS: { id: ListTab; label: string }[] = [
  { id: "all", label: "Tous" },
  { id: "published", label: "Publiés" },
  { id: "drafts", label: "Brouillons" },
];
const PAGE_SIZE = 20;
const FILTER_KEYS = ["categorie", "annee", "une"] as const;
const FEATURED_OPTIONS = [
  { value: "oui", label: "À la une" },
  { value: "non", label: "Pas à la une" },
];

export default function AdminArticles() {
  const [articles, setArticles] = useState<Article[]>([]);
  const [loading, setLoading] = useState(true);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [selectedArticle, setSelectedArticle] = useState<Article | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const { data: categories = [] } = useArticleCategories();
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const categoryCounts = articles.reduce<Record<string, number>>((acc, a) => {
    if (a.category_id) acc[a.category_id] = (acc[a.category_id] ?? 0) + 1;
    return acc;
  }, {});
  
  useEffect(() => {
    fetchArticles();
  }, []);

  const [searchParams, setSearchParams] = useSearchParams();
  const listTab: ListTab = LIST_TABS.some((t) => t.id === searchParams.get("onglet")) ? (searchParams.get("onglet") as ListTab) : "all";
  const setListTab = (tab: ListTab) =>
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (tab === "all") next.delete("onglet");
        else next.set("onglet", tab);
        return next;
      },
      { replace: true },
    );
  // Filtres Catégorie / Année / À la une, gardés dans l'adresse
  const { values: filters, setFilter, clearFilters, activeCount } = useUrlFilters(FILTER_KEYS);
  const categoryFilter = filters.categorie;
  const [page, setPage] = useState(0);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const tabCounts: Record<ListTab, number> = {
    all: articles.length,
    published: articles.filter((a) => a.published).length,
    drafts: articles.filter((a) => !a.published).length,
  };

  const visibleArticles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return articles.filter((a) => {
      if (listTab === "published" && !a.published) return false;
      if (listTab === "drafts" && a.published) return false;
      if (categoryFilter === "none" && a.category_id) return false;
      if (categoryFilter !== ALL && categoryFilter !== "none" && a.category_id !== categoryFilter) return false;
      if (filters.annee !== ALL && a.date.slice(0, 4) !== filters.annee) return false;
      if (filters.une === "oui" && !a.is_featured) return false;
      if (filters.une === "non" && a.is_featured) return false;
      return !q || a.title.toLowerCase().includes(q) || a.slug.toLowerCase().includes(q);
    });
  }, [articles, listTab, categoryFilter, filters.annee, filters.une, searchQuery]);
  const pageCount = Math.ceil(visibleArticles.length / PAGE_SIZE);
  const pageArticles = visibleArticles.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  // Retour à la première page quand le filtre change
  useEffect(() => setPage(0), [listTab, categoryFilter, filters.annee, filters.une, searchQuery]);
  const yearOptions = [...new Set(articles.map((a) => a.date.slice(0, 4)))]
    .sort((a, b) => b.localeCompare(a))
    .map((y) => ({ value: y, label: y }));

  async function fetchArticles() {
    try {
      setLoading(true);
      const { data, error } = await db
        .from('articles')
        .select('id, title, category, date, published, slug, content, excerpt, image, category_id, is_featured, article_categories(name)')
        .order('date', { ascending: false });

      if (error) throw error;
      setArticles(data || []);
    } catch (error) {
      console.error("Error fetching articles:", error);
      toast.error("Erreur lors du chargement des articles: " + errorMessage(error));
    } finally {
      setLoading(false);
    }
  }

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString('fr-FR', {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    });
  };

  const navigate = useNavigate();
  const newArticle = () => navigate("/admin/articles/nouveau");

  // Ancien lien « Créer » (/admin/articles?nouveau=1) : ouvre la page de création
  useEffect(() => {
    if (searchParams.has("nouveau")) navigate("/admin/articles/nouveau", { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleDeleteArticle = async () => {
    if (!selectedArticle) return;
    
    try {
      const { error } = await db
        .from('articles')
        .delete()
        .eq('id', selectedArticle.id);
        
      if (error) throw error;
      
      toast.success("Article supprimé avec succès");
      fetchArticles();
      setDeleteDialogOpen(false);
    } catch (error) {
      console.error("Error deleting article:", error);
      toast.error("Erreur lors de la suppression de l'article: " + errorMessage(error));
    }
  };

  const editArticle = (article: Article) => navigate(`/admin/articles/${article.id}`);
  const duplicateArticle = (article: Article) => navigate(`/admin/articles/nouveau?copie=${article.id}`);

  /** Publier / mettre en brouillon directement depuis la liste. */
  const togglePublished = async (article: Article) => {
    const published = !article.published;
    const setPublished = (value: boolean) =>
      setArticles((prev) => prev.map((a) => (a.id === article.id ? { ...a, published: value } : a)));
    setTogglingId(article.id);
    setPublished(published);
    try {
      const { error } = await db.from('articles').update({ published, updated_at: new Date().toISOString() }).eq('id', article.id);
      if (error) throw error;
      toast.success(published ? `« ${article.title} » est publié` : `« ${article.title} » est repassé en brouillon`, {
        action: { label: "Annuler", onClick: () => togglePublished({ ...article, published }) },
      });
    } catch (error: unknown) {
      setPublished(article.published);
      toast.error("Erreur lors du changement de statut : " + errorMessage(error));
    } finally {
      setTogglingId(null);
    }
  };

  const confirmDelete = (article: Article) => {
    setSelectedArticle(article);
    setDeleteDialogOpen(true);
  };

  return (
    <AdminLayout
      title="Articles"
      actions={
        <Button className="bg-primary text-primary-foreground hover:bg-primary/90" onClick={newArticle}>
          <Plus className="h-4 w-4 sm:mr-2" />
          <span className="sr-only sm:not-sr-only">Nouvel article</span>
        </Button>
      }
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div role="tablist" aria-label="Filtrer par statut" className="flex gap-1 rounded-xl bg-loom-surface-2 p-1 ring-1 ring-loom-border">
            {LIST_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={listTab === t.id}
                onClick={() => setListTab(t.id)}
                className={`h-9 rounded-[9px] px-3.5 text-sm ${listTab === t.id ? "bg-loom-surface font-bold shadow-sm" : "text-loom-text-2 hover:text-loom-text"}`}
              >
                {t.label} <span className="text-loom-text-muted">({tabCounts[t.id]})</span>
              </button>
            ))}
          </div>
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
            <label className="relative w-full sm:w-72">
              <span className="sr-only">Rechercher un article</span>
              <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-loom-text-muted" />
              <Input type="search" placeholder="Rechercher un article…" className="pl-9" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} />
            </label>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <FilterSelect
            label="Filtrer par catégorie"
            allLabel="Toutes les catégories"
            value={categoryFilter}
            options={[{ value: "none", label: "Sans catégorie" }, ...categories.map((c) => ({ value: c.id, label: c.name }))]}
            onChange={(v) => setFilter("categorie", v)}
          />
          <FilterSelect label="Filtrer par année" allLabel="Toutes les années" value={filters.annee} options={yearOptions} onChange={(v) => setFilter("annee", v)} />
          <FilterSelect label="Filtrer « À la une »" allLabel="À la une ou non" value={filters.une} options={FEATURED_OPTIONS} onChange={(v) => setFilter("une", v)} />
          <ClearFiltersButton count={activeCount} onClick={clearFilters} />
        </div>

        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-16 w-full rounded-xl" />
            ))}
          </div>
        ) : visibleArticles.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-loom-border-strong px-4 py-12 text-center">
            <FileText aria-hidden="true" className="h-8 w-8 text-loom-text-muted" />
            <p className="font-bold">{searchQuery || activeCount > 0 ? "Aucun article ne correspond" : listTab === "drafts" ? "Aucun brouillon" : "Aucun article"}</p>
            {listTab === "all" && !searchQuery && activeCount === 0 && (
              <Button onClick={newArticle} variant="outline" className="mt-2">
                Créer un article
              </Button>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <ul className="flex flex-col gap-2">
              {pageArticles.map((article) => (
                <li key={article.id} className="flex items-center gap-3 rounded-xl border border-loom-border bg-loom-surface p-2.5 pr-1.5 sm:gap-4 sm:p-3">
                  <span aria-hidden="true" className="flex h-12 w-12 flex-none items-center justify-center overflow-hidden rounded-lg bg-loom-surface-2 text-loom-text-muted">
                    {article.image && !article.image.includes("placehold.co") ? (
                      <img src={getImageUrl(article.image)} alt="" loading="lazy" className="h-full w-full object-cover" />
                    ) : (
                      <ImageIcon className="h-5 w-5" />
                    )}
                  </span>
                  <button type="button" onClick={() => editArticle(article)} className="flex min-w-0 flex-1 flex-col text-left">
                    <span className="flex items-center gap-1.5 font-semibold">
                      <span className="truncate">{article.title}</span>
                      {article.is_featured && <Star className="h-3.5 w-3.5 flex-none fill-current text-loom-accent-text" aria-label="À la une" />}
                    </span>
                    <span className="hidden truncate text-xs text-loom-text-muted sm:block">/articles/{article.slug}</span>
                    <span className="truncate text-sm text-loom-text-muted sm:hidden">
                      {article.article_categories?.name ?? "Sans catégorie"} · {formatDate(article.date)}
                    </span>
                  </button>
                  <span className="hidden w-40 flex-none truncate text-sm md:block">
                    {article.article_categories ? (
                      <span className="rounded-full bg-loom-surface-2 px-2 py-0.5 text-xs font-semibold text-loom-text-2">{article.article_categories.name}</span>
                    ) : (
                      <span className="text-xs text-loom-text-muted">Sans catégorie</span>
                    )}
                  </span>
                  <span className="hidden w-24 flex-none text-sm text-loom-text-muted sm:block">{formatDate(article.date)}</span>
                  <PublishToggle id={article.id} title={article.title} published={article.published} disabled={togglingId === article.id} onToggle={() => togglePublished(article)} />
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" className="h-11 w-11 flex-none p-0" aria-label={`Actions pour « ${article.title} » : modifier, dupliquer, voir sur le site, supprimer`}>
                        <MoreHorizontal className="h-5 w-5" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => editArticle(article)}>
                        <Edit className="mr-2 h-4 w-4" /> Modifier
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => duplicateArticle(article)}>
                        <Copy className="mr-2 h-4 w-4" /> Dupliquer
                      </DropdownMenuItem>
                      <DropdownMenuItem asChild>
                        <Link to={`/articles/${article.slug}`} target="_blank">
                          <Eye className="mr-2 h-4 w-4" /> Voir sur le site
                        </Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => togglePublished(article)} disabled={togglingId === article.id}>
                        {article.published ? (
                          <><XCircle className="mr-2 h-4 w-4" /> Mettre en brouillon</>
                        ) : (
                          <><CheckCircle2 className="mr-2 h-4 w-4" /> Publier</>
                        )}
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem className="text-red-600 focus:text-red-600" onClick={() => confirmDelete(article)}>
                        <Trash2 className="mr-2 h-4 w-4" /> Supprimer
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </li>
              ))}
            </ul>
            {pageCount > 1 && (
              <nav aria-label="Pagination des articles" className="flex items-center justify-between gap-3 text-sm text-loom-text-muted">
                <span aria-live="polite">
                  {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, visibleArticles.length)} sur {visibleArticles.length} articles
                </span>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage(page - 1)}>
                    Précédent
                  </Button>
                  <Button variant="outline" size="sm" disabled={page >= pageCount - 1} onClick={() => setPage(page + 1)}>
                    Suivant
                  </Button>
                </div>
              </nav>
            )}
          </div>
        )}

        <button type="button" onClick={() => setCategoriesOpen(true)} className="flex items-center gap-1.5 text-sm font-semibold text-loom-accent-text hover:underline">
          <Tags aria-hidden="true" className="h-4 w-4" /> Gérer les catégories →
        </button>
      </div>

      <CategoriesDialog
        kind="articles"
        open={categoriesOpen}
        onOpenChange={setCategoriesOpen}
        categories={categories}
        counts={categoryCounts}
        onChanged={fetchArticles}
      />

      {/* Delete Confirmation Dialog */}
      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirmer la suppression</DialogTitle>
          </DialogHeader>
          <p className="text-gray-600">
            Êtes-vous sûr de vouloir supprimer l'article <span className="font-semibold">"{selectedArticle?.title}"</span> ? 
            Cette action est irréversible.
          </p>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setDeleteDialogOpen(false)}>
              Annuler
            </Button>
            <Button variant="destructive" onClick={handleDeleteArticle}>
              Supprimer définitivement
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AdminLayout>
  );
}
