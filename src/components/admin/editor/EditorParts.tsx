import { useRef, useState, type DragEvent, type ReactNode } from "react";
import { ImagePlus, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Label } from "@/components/ui/label";
import { uploadImage } from "@/lib/uploadImage";
import { isPlaceholderImage } from "@/lib/coverImage";
import { cn, errorMessage } from "@/lib/utils";

/**
 * Briques des pages d'édition pleine page (événement, article) : sections en
 * carte, champ avec libellé / aide / erreur, image de couverture.
 */

export function EditorSection({ title, description, children, className }: { title: string; description?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("flex flex-col gap-4 rounded-2xl border border-loom-border bg-loom-surface p-4 sm:p-5", className)}>
      <div className="flex flex-col gap-1">
        <h2 className="text-base font-bold">{title}</h2>
        {description && <p className="text-sm text-loom-text-muted">{description}</p>}
      </div>
      {children}
    </section>
  );
}

/**
 * Libellé + champ + aide + erreur. Le champ (enfant) doit porter id={id} et
 * aria-describedby={describedBy(id, hint, error)}.
 */
export function Field({
  id,
  label,
  required,
  hint,
  error,
  aside,
  children,
}: {
  id: string;
  label: string;
  required?: boolean;
  hint?: ReactNode;
  error?: string | null;
  /** À droite du libellé (compteur, lien) */
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <Label htmlFor={id} className="font-semibold">
          {label}
          {required ? <span aria-hidden="true" className="text-loom-accent-text"> *</span> : <span className="font-normal text-loom-text-muted"> (facultatif)</span>}
        </Label>
        {aside}
      </div>
      {children}
      {error && (
        <p id={`${id}-error`} className="text-sm font-medium text-red-700">
          {error}
        </p>
      )}
      {hint && (
        <p id={`${id}-hint`} className="text-xs text-loom-text-muted">
          {hint}
        </p>
      )}
    </div>
  );
}

/**
 * Image de couverture : aperçu au format affiché sur le site, bouton « Choisir
 * une image » ou glisser-déposer. Envoi au serveur d'images (dossier « images »).
 */
export function CoverImageField({ id, value, onChange, hint }: { id: string; value: string; onChange: (url: string) => void; hint?: ReactNode }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const empty = isPlaceholderImage(value);

  const upload = async (file?: File | null) => {
    if (!file) return;
    if (!file.type.startsWith("image/") && !/\.(heic|heif)$/i.test(file.name)) {
      toast.error("Ce fichier n'est pas une image (JPEG, PNG, WebP, GIF ou HEIC).");
      return;
    }
    setUploading(true);
    try {
      onChange(await uploadImage(file));
      toast.success("Image envoyée");
    } catch (e) {
      toast.error("Image non envoyée : " + errorMessage(e));
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    void upload(e.dataTransfer.files?.[0]);
  };

  return (
    // Vignette à gauche sur grand écran (l'image entière n'a pas besoin de toute la largeur), pleine largeur sur mobile
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
        className={cn(
          "relative flex aspect-[1200/628] w-full flex-none items-center justify-center overflow-hidden rounded-xl border-2 border-dashed bg-loom-surface-2 sm:w-64",
          dragOver ? "border-loom-accent-text" : "border-loom-border",
        )}
      >
        {!empty ? (
          <img src={value} alt="Image de couverture actuelle" className="h-full w-full object-contain" />
        ) : (
          <p className="flex flex-col items-center gap-1 px-4 text-center text-sm text-loom-text-muted">
            <ImagePlus aria-hidden="true" className="h-5 w-5" /> Glissez une image ici
          </p>
        )}
        {uploading && (
          <div className="absolute inset-0 flex items-center justify-center gap-2 bg-loom-surface/80 text-sm font-semibold">
            <Loader2 aria-hidden="true" className="h-5 w-5 animate-spin" /> Envoi…
          </div>
        )}
      </div>
      <div className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={inputRef}
          id={id}
          type="file"
          accept="image/jpeg,image/png,image/gif,image/webp,image/heic,image/heif,.heic,.heif"
          className="sr-only"
          onChange={(e) => void upload(e.target.files?.[0])}
          disabled={uploading}
        />
        <label
          htmlFor={id}
          className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-loom-border bg-loom-surface px-3 text-sm font-semibold hover:bg-loom-surface-2 focus-within:ring-2 focus-within:ring-ring"
        >
          <ImagePlus aria-hidden="true" className="h-4 w-4" /> {empty ? "Choisir une image" : "Changer l'image"}
        </label>
        {!empty && (
          <button type="button" onClick={() => onChange("")} className="h-9 rounded-lg px-3 text-sm font-semibold text-loom-text-muted hover:text-loom-text hover:underline">
            Retirer
          </button>
        )}
      </div>
      {hint && <p className="text-xs text-loom-text-muted">{hint}</p>}
      </div>
    </div>
  );
}
