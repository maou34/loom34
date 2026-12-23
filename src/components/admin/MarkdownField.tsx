import { useRef, type ClipboardEvent, type DragEvent } from "react";
import MDEditor, { commands, type ICommand, type TextAreaTextApi } from "@uiw/react-md-editor";
import "@uiw/react-md-editor/markdown-editor.css";
import { Heading2, Heading3, ImagePlus, Smile } from "lucide-react";
import { toast } from "sonner";
import { uploadImage } from "@/lib/uploadImage";
import { errorMessage } from "@/lib/utils";

/**
 * Éditeur du texte d'un article ou d'un événement (Markdown, rendu sur le site
 * par react-markdown + remark-gfm). En plus de la mise en forme : insertion
 * d'une photo (bouton, coller ou glisser-déposer une image), envoyée au serveur
 * d'images dans le dossier caché « images », et d'émojis. Pas d'aperçu ici :
 * l'onglet « Aperçu » de la page montre le rendu réel du site.
 */

/** Émojis proposés (le sélecteur du système reste disponible : Win + . ou Ctrl + Cmd + Espace) */
const EMOJIS = [
  "🐻", "🐻‍❄️", "🧸", "🐾", "🏳️‍🌈", "🌈", "❤️", "🧡", "💛", "🤎", "🖤", "💪",
  "🍻", "🍺", "🍷", "🥂", "🍸", "🍽️", "🎉", "🥳", "🎂", "🎁", "🎟️", "🎶",
  "🔥", "✨", "⭐", "😈", "😍", "😘", "😉", "😂", "🤗", "👍", "👉", "👋",
  "📅", "📍", "⏰", "💬", "📸", "🛁", "💦", "☀️", "🌙", "🎄", "🎅", "❄️",
];

const IMAGE_ACCEPT = "image/jpeg,image/png,image/gif,image/webp,image/heic,image/heif,.heic,.heif";
const isImage = (f: File) => f.type.startsWith("image/") || /\.(heic|heif)$/i.test(f.name);

/** Markdown d'une photo : le texte entre crochets la décrit pour les lecteurs d'écran. */
const imageMarkdown = (url: string) => `\n\n![](${url})\n\n`;

let uploadCounter = 0;

export default function MarkdownField({
  id,
  value,
  onChange,
  height = 520,
  describedBy,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  height?: number;
  describedBy?: string;
}) {
  // Valeur la plus récente : une photo arrive après l'envoi, le texte a pu changer entre-temps
  const valueRef = useRef(value);
  valueRef.current = value;

  /**
   * Envoie les photos une par une. Pendant l'envoi, un repère est inséré à la
   * place du curseur, puis remplacé par la photo (ou retiré en cas d'échec).
   */
  const uploadAndInsert = async (files: File[], insert: (text: string) => void) => {
    for (const file of files) {
      const marker = `![Envoi de la photo…](envoi-${++uploadCounter})`;
      insert(`\n\n${marker}\n\n`);
      const id = toast.loading(`Envoi de « ${file.name} »…`);
      try {
        const url = await uploadImage(file);
        onChange(valueRef.current.replace(`\n\n${marker}\n\n`, imageMarkdown(url)));
        toast.success("Photo insérée", { id });
      } catch (e) {
        onChange(valueRef.current.replace(`\n\n${marker}\n\n`, "\n\n"));
        toast.error("Photo non envoyée : " + errorMessage(e), { id });
      }
    }
  };

  /** Insère du texte à la position du curseur de la zone de saisie. */
  const insertInTextarea = (el: HTMLTextAreaElement) => (text: string) => {
    const current = valueRef.current;
    const start = Math.min(el.selectionStart ?? current.length, current.length);
    const end = Math.min(el.selectionEnd ?? start, current.length);
    const next = current.slice(0, start) + text + current.slice(end);
    valueRef.current = next;
    onChange(next);
  };

  const photoCommand: ICommand = {
    name: "photo",
    keyCommand: "photo",
    icon: <ImagePlus aria-hidden="true" className="h-3.5 w-3.5" />,
    buttonProps: { "aria-label": "Insérer une photo", title: "Insérer une photo" },
    execute: (_state, api: TextAreaTextApi) => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = IMAGE_ACCEPT;
      input.multiple = true;
      input.onchange = () => {
        const files = [...(input.files ?? [])].filter(isImage);
        if (files.length) void uploadAndInsert(files, (text) => api.replaceSelection(text));
      };
      input.click();
    },
  };

  const emojiCommand = commands.group([], {
    name: "emoji",
    groupName: "emoji",
    icon: <Smile aria-hidden="true" className="h-3.5 w-3.5" />,
    buttonProps: { "aria-label": "Insérer un émoji", title: "Insérer un émoji" },
    children: ({ close, textApi }) => (
      <div className="grid w-72 grid-cols-8 gap-0.5 p-1.5" role="listbox" aria-label="Émojis">
        {EMOJIS.map((e) => (
          <button
            key={e}
            type="button"
            role="option"
            aria-selected={false}
            aria-label={`Insérer ${e}`}
            className="flex h-8 w-8 items-center justify-center rounded text-lg hover:bg-amber-100 focus-visible:bg-amber-100 focus-visible:outline-none"
            onClick={() => {
              textApi?.replaceSelection(e);
              close();
            }}
          >
            {e}
          </button>
        ))}
      </div>
    ),
  });

  const toolbar = [
    {
      ...commands.title2,
      icon: <Heading2 aria-hidden="true" className="h-4 w-4" />,
      buttonProps: { "aria-label": "Intertitre", title: "Intertitre" },
    },
    {
      ...commands.title3,
      icon: <Heading3 aria-hidden="true" className="h-4 w-4" />,
      buttonProps: { "aria-label": "Sous-intertitre", title: "Sous-intertitre" },
    },
    commands.divider,
    commands.bold,
    commands.italic,
    commands.strikethrough,
    commands.divider,
    commands.link,
    photoCommand,
    emojiCommand,
    commands.divider,
    commands.unorderedListCommand,
    commands.orderedListCommand,
    commands.quote,
    commands.hr,
  ];

  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = [...e.clipboardData.files].filter(isImage);
    if (!files.length) return;
    e.preventDefault();
    void uploadAndInsert(files, insertInTextarea(e.currentTarget));
  };

  const onDrop = (e: DragEvent<HTMLTextAreaElement>) => {
    const files = [...e.dataTransfer.files].filter(isImage);
    if (!files.length) return;
    e.preventDefault();
    void uploadAndInsert(files, insertInTextarea(e.currentTarget));
  };

  return (
    <div data-color-mode="light" className="overflow-hidden rounded-lg border border-loom-border">
      <MDEditor
        value={value}
        onChange={(v) => onChange(v ?? "")}
        height={height}
        preview="edit"
        commands={toolbar}
        extraCommands={[]}
        textareaProps={{ id, onPaste, onDrop, "aria-describedby": describedBy }}
      />
    </div>
  );
}
