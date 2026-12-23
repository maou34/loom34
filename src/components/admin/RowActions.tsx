import { Copy, ExternalLink, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";

const iconButton =
  "inline-flex h-9 w-9 flex-none items-center justify-center rounded-lg text-loom-text-2 transition-colors hover:bg-loom-surface-2 hover:text-loom-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * Actions d'une ligne des listes admin (Événements, Articles), en icônes :
 * Dupliquer, Voir sur le site, Supprimer. Modifier = clic sur la ligne,
 * Publier / Brouillon = l'interrupteur. En mobile, seule la corbeille reste (place
 * pour le titre) : Dupliquer et Voir sur le site sont aussi sur la page d'édition.
 */
export default function RowActions({
  title,
  viewUrl,
  onDuplicate,
  onDelete,
}: {
  title: string;
  viewUrl: string;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="flex flex-none items-center">
      <button type="button" onClick={onDuplicate} className={cn(iconButton, "max-sm:hidden")} title="Dupliquer" aria-label={`Dupliquer « ${title} »`}>
        <Copy aria-hidden="true" className="h-4 w-4" />
      </button>
      <a href={viewUrl} target="_blank" rel="noopener noreferrer" className={cn(iconButton, "max-sm:hidden")} title="Voir sur le site" aria-label={`Voir « ${title} » sur le site (nouvel onglet)`}>
        <ExternalLink aria-hidden="true" className="h-4 w-4" />
      </a>
      <button
        type="button"
        onClick={onDelete}
        className={cn(iconButton, "text-red-700 hover:bg-red-50 hover:text-red-800")}
        title="Supprimer"
        aria-label={`Supprimer « ${title} »`}
      >
        <Trash2 aria-hidden="true" className="h-4 w-4" />
      </button>
    </div>
  );
}
