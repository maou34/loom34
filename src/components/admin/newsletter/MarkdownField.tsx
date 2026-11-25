import MDEditor, { commands } from "@uiw/react-md-editor";
import "@uiw/react-md-editor/markdown-editor.css";

/**
 * Champ de texte riche de la newsletter : le même éditeur Markdown que les
 * articles, avec seulement ce qu'un e-mail sait afficher (gras, italique, lien,
 * listes, citation). L'aperçu est celui de la newsletter, à côté.
 */
const TOOLBAR = [
  commands.bold,
  commands.italic,
  commands.strikethrough,
  commands.divider,
  commands.link,
  commands.divider,
  commands.unorderedListCommand,
  commands.orderedListCommand,
  commands.quote,
];

export default function MarkdownField({ id, value, onChange, height = 180 }: { id: string; value: string; onChange: (v: string) => void; height?: number }) {
  return (
    <div data-color-mode="light" className="overflow-hidden rounded-md border">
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
