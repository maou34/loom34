import MDEditor, { commands, type ICommand } from "@uiw/react-md-editor";
import "@uiw/react-md-editor/markdown-editor.css";
import { ImagePlus, Smile } from "lucide-react";
import { toast } from "sonner";
import { uploadImage } from "@/lib/uploadImage";
import { errorMessage } from "@/lib/utils";

/**
 * Champ de texte riche de la newsletter : le même éditeur Markdown que les
 * articles, avec seulement ce qu'un e-mail sait afficher (gras, italique, lien,
 * listes, citation), plus l'insertion d'une photo et d'émojis. L'aperçu est
 * celui de la newsletter, à côté.
 */

/** Émojis proposés (le sélecteur du système reste disponible : Win + . ou Ctrl + Cmd + Espace) */
const EMOJIS = [
  "🐻", "🐻‍❄️", "🧸", "🐾", "🏳️‍🌈", "🌈", "❤️", "🧡", "💛", "🤎", "🖤", "💪",
  "🍻", "🍺", "🍷", "🥂", "🍸", "🍽️", "🎉", "🥳", "🎂", "🎁", "🎟️", "🎶",
  "🔥", "✨", "⭐", "😈", "😍", "😘", "😉", "😂", "🤗", "👍", "👉", "👋",
  "📅", "📍", "⏰", "💬", "📸", "🛁", "💦", "☀️", "🌙", "🎄", "🎅", "❄️",
];

const emojiCommand = commands.group([], {
  name: "emoji",
  groupName: "emoji",
  icon: <Smile aria-hidden="true" className="h-3 w-3" />,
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

const imageCommand: ICommand = {
  name: "photo",
  keyCommand: "photo",
  icon: <ImagePlus aria-hidden="true" className="h-3 w-3" />,
  buttonProps: { "aria-label": "Insérer une photo", title: "Insérer une photo" },
  execute: (_state, api) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/jpeg,image/png,image/gif,image/webp,image/heic,image/heif,.heic,.heif";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      const id = toast.loading("Envoi de la photo…");
      try {
        const url = await uploadImage(file);
        // Le texte entre crochets décrit la photo (lu par les lecteurs d'écran, affiché si l'image est bloquée)
        api.replaceSelection(`\n\n![Description de la photo](${url})\n\n`);
        toast.success("Photo insérée : pensez à remplacer « Description de la photo »", { id });
      } catch (e) {
        toast.error("Photo non envoyée : " + errorMessage(e), { id });
      }
    };
    input.click();
  },
};

const TOOLBAR = [
  commands.bold,
  commands.italic,
  commands.strikethrough,
  commands.divider,
  commands.link,
  imageCommand,
  emojiCommand,
  commands.divider,
  commands.unorderedListCommand,
  commands.orderedListCommand,
  commands.quote,
];

export default function MarkdownField({ id, value, onChange, height = 180 }: { id: string; value: string; onChange: (v: string) => void; height?: number }) {
  return (
    <div data-color-mode="light" className="rounded-md border">
      <MDEditor
        value={value}
        onChange={(v) => onChange(v ?? "")}
        height={height}
        preview="edit"
        visibleDragbar={false}
        commands={TOOLBAR}
        extraCommands={[]}
        textareaProps={{ id }}
      />
    </div>
  );
}
