import { useEffect, type MouseEvent, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { ArrowLeft, ExternalLink, Eye, Loader2, PencilLine, Save } from "lucide-react";
import { toast } from "sonner";
import AdminLayout from "@/components/admin/AdminLayout";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type EditorMode = "edit" | "preview";

/**
 * Cadre des pages d'édition pleine page (événement, article) :
 * - en-tête : retour à la liste, onglets Modifier / Aperçu, Enregistrer (Ctrl+S) ;
 * - Modifier : contenu au centre, colonne de réglages à droite (dessous en mobile) ;
 * - Aperçu : la page telle qu'elle apparaîtra sur le site, liens désactivés ;
 * - modifications non enregistrées : confirmation avant de quitter.
 */
export default function EditorShell({
  title,
  backTo,
  backLabel,
  status,
  viewUrl,
  mode,
  onModeChange,
  dirty,
  saving,
  onSave,
  saveLabel = "Enregistrer",
  main,
  sidebar,
  preview,
}: {
  title: string;
  backTo: string;
  backLabel: string;
  status?: ReactNode;
  /** « Voir sur le site » (contenu publié et enregistré) */
  viewUrl?: string | null;
  mode: EditorMode;
  onModeChange: (mode: EditorMode) => void;
  dirty: boolean;
  saving: boolean;
  onSave: () => void;
  saveLabel?: string;
  main: ReactNode;
  sidebar: ReactNode;
  preview: ReactNode;
}) {
  const navigate = useNavigate();

  // Fermeture de l'onglet / rechargement avec des modifications en cours
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  // Ctrl+S / Cmd+S : enregistrer
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (!saving) onSave();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onSave, saving]);

  const leave = (e: MouseEvent) => {
    if (!dirty) return;
    e.preventDefault();
    if (window.confirm("Des modifications ne sont pas enregistrées. Quitter quand même ?")) navigate(backTo);
  };

  // Aperçu : les liens de la page ne doivent pas faire quitter l'édition
  const blockLinks = (e: MouseEvent) => {
    const link = (e.target as HTMLElement).closest("a");
    if (!link) return;
    e.preventDefault();
    toast.info("Les liens sont désactivés dans l'aperçu.");
  };

  const tabClass = (active: boolean) =>
    cn(
      "inline-flex h-9 items-center gap-1.5 rounded-[9px] px-3.5 text-sm",
      active ? "bg-loom-surface font-bold shadow-sm" : "text-loom-text-2 hover:text-loom-text",
    );

  return (
    <AdminLayout
      title={title}
      actions={
        <Button onClick={onSave} disabled={saving} className="bg-primary text-primary-foreground hover:bg-primary/90">
          {saving ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin sm:mr-2" /> : <Save aria-hidden="true" className="h-4 w-4 sm:mr-2" />}
          <span className="sr-only sm:not-sr-only">{saveLabel}</span>
        </Button>
      }
    >
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <Link to={backTo} onClick={leave} className="inline-flex items-center gap-1.5 text-sm font-semibold text-loom-link hover:underline">
            <ArrowLeft aria-hidden="true" className="h-4 w-4" /> {backLabel}
          </Link>
          <div role="tablist" aria-label="Affichage" className="flex gap-1 rounded-xl bg-loom-surface-2 p-1 ring-1 ring-loom-border">
            <button type="button" role="tab" aria-selected={mode === "edit"} onClick={() => onModeChange("edit")} className={tabClass(mode === "edit")}>
              <PencilLine aria-hidden="true" className="h-4 w-4" /> Modifier
            </button>
            <button type="button" role="tab" aria-selected={mode === "preview"} onClick={() => onModeChange("preview")} className={tabClass(mode === "preview")}>
              <Eye aria-hidden="true" className="h-4 w-4" /> Aperçu
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-sm sm:ml-auto">
            {status}
            {dirty && <span className="text-loom-accent-text">Modifications non enregistrées</span>}
            {viewUrl && (
              <a href={viewUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-loom-link hover:underline">
                Voir sur le site <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />
                <span className="sr-only"> (nouvel onglet)</span>
              </a>
            )}
          </div>
        </div>

        {mode === "edit" ? (
          <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
            <div className="flex min-w-0 flex-col gap-5">{main}</div>
            <div className="flex min-w-0 flex-col gap-5">{sidebar}</div>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-loom-text-muted">
              Aperçu de la page telle qu'elle apparaîtra sur le site, avec les modifications non enregistrées. Les liens sont désactivés.
            </p>
            {/* Le site public en clair : l'admin n'a pas de mode nuit */}
            <div onClickCapture={blockLinks} className="overflow-hidden rounded-2xl border border-loom-border bg-loom-bg py-2 text-loom-text shadow-sm">
              {preview}
            </div>
          </div>
        )}
      </div>
    </AdminLayout>
  );
}
