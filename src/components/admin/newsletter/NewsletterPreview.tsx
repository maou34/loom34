import { useCallback, useEffect, useRef, useState } from "react";
import { UNSUBSCRIBE_PLACEHOLDER } from "@/lib/newsletter/render";

/** HTML de l'e-mail adapté à l'aperçu : liens ouverts dans un nouvel onglet, marqueurs neutralisés. */
const previewHtml = (html: string) =>
  html
    .replace("<head>", '<head><base target="_blank">')
    // Le service d'envoi actuel (mode test) ne fournit pas de version en ligne
    .replace(/<!--mirror-->[\s\S]*?<!--\/mirror-->/g, "")
    .split(UNSUBSCRIBE_PLACEHOLDER)
    .join("#")
    .split("{{MIRROR_URL}}")
    .join("#");

/** Largeurs simulées : boîte mail sur ordinateur, téléphone. */
const DESKTOP_WIDTH = 680;
const MOBILE_WIDTH = 375;

/**
 * Aperçu de la newsletter dans une iframe isolée (sans scripts), à la hauteur
 * de son contenu. L'e-mail est affiché à sa vraie largeur (680 px en mode
 * ordinateur, 375 px en mobile) puis réduit pour tenir dans la colonne : sinon
 * une colonne étroite déclencherait la version mobile de l'e-mail.
 */
export default function NewsletterPreview({ html, mobile = false, title = "Aperçu de la newsletter" }: { html: string; mobile?: boolean; title?: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(800);
  const [available, setAvailable] = useState(DESKTOP_WIDTH);
  const width = mobile ? MOBILE_WIDTH : DESKTOP_WIDTH;
  const scale = Math.min(1, available / width);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setAvailable(entry.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const measure = useCallback(() => {
    const doc = ref.current?.contentDocument;
    if (doc?.body) setHeight(Math.max(400, doc.documentElement.scrollHeight));
  }, []);

  // Les images se chargent après l'iframe : on remesure quelques fois
  useEffect(() => {
    const timers = [300, 1000, 2500].map((ms) => window.setTimeout(measure, ms));
    return () => timers.forEach(clearTimeout);
  }, [html, mobile, measure]);

  return (
    <div ref={box} className="overflow-hidden rounded-2xl bg-[#EFE7DC] p-2 sm:p-3">
      <div className="mx-auto" style={{ width: width * scale, height: height * scale }}>
        <iframe
          ref={ref}
          title={title}
          srcDoc={previewHtml(html)}
          sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
          onLoad={measure}
          className="block origin-top-left rounded-xl border-0 bg-[#EFE7DC]"
          style={{ width, height, transform: `scale(${scale})` }}
        />
      </div>
    </div>
  );
}
