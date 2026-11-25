import { UPLOAD_URL } from "@/config";
import { prepareImageForUpload } from "@/lib/prepareImage";
import { uploadAuthHeaders } from "@/lib/uploadAuth";

/**
 * Envoie une photo au serveur d'images (même chemin que components/admin/ImageUpload.tsx :
 * préparation iPhone, session admin) et renvoie son URL publique absolue.
 * Dossier par défaut « images » : un autre dossier deviendrait un album public de la page Photos.
 */
export async function uploadImage(picked: File, folder = "images"): Promise<string> {
  const base = UPLOAD_URL.replace(/\/+$/, "");
  const file = await prepareImageForUpload(picked);
  const form = new FormData();
  form.append("files", file);
  form.append("albumId", folder);
  // /upload/ avec la barre finale (évite une redirection 301)
  const res = await fetch(`${base}/upload/`, { method: "POST", headers: await uploadAuthHeaders(), body: form, credentials: "include" });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error ?? `Envoi refusé (HTTP ${res.status})`);
  }
  const data = (await res.json()) as { items?: { relativePath?: string }[] };
  const rel = data.items?.[0]?.relativePath;
  if (!rel) throw new Error("Réponse du serveur d'images inattendue");
  return /^https?:\/\//i.test(rel) ? rel : `${base}${rel.startsWith("/") ? rel : `/${rel}`}`;
}
