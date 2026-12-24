import type { ReactNode } from "react";
import { Link } from "react-router";
import ImageUpload from "@/components/admin/ImageUpload";
import MarkdownField from "@/components/admin/newsletter/MarkdownField";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getImageUrl } from "@/config";
import { todayISO } from "@/lib/eventDates";
import type { NewsletterBlock } from "@/lib/newsletter/blocks";
import { agendaEvents, eventConditions, type RenderContext } from "@/lib/newsletter/render";
import { meetupWhenShort } from "@/lib/regularMeetups";
import { shortDate } from "@/lib/newsletter/summary";


const checkbox = "h-5 w-5 flex-none accent-[#623804]";
const select =
  "flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <p className="text-xs text-loom-text-muted">{hint}</p>}
    </div>
  );
}

const CodeChip = ({ code }: { code: string }) => (
  <span className="rounded-md border-[1.5px] border-dashed border-amber-500 bg-amber-50 px-2 py-0.5 font-mono text-xs font-bold tracking-wide text-amber-950">{code}</span>
);

/** Formulaire d'un bloc, affiché quand on l'ouvre dans la liste. */
export default function BlockEditor({ block, onChange, ctx }: { block: NewsletterBlock; onChange: (b: NewsletterBlock) => void; ctx: RenderContext }) {
  const id = (name: string) => `${block.id}-${name}`;
  const set = <T extends NewsletterBlock>(patch: Partial<T>) => onChange({ ...block, ...patch } as NewsletterBlock);
  const textHint = "Barre d'outils : gras, italique, lien, photo, émoji, listes. Ligne vide = nouveau paragraphe. Après une photo, remplacez « Description de la photo ».";

  switch (block.type) {
    case "edito":
    case "text":
      return (
        <div className="space-y-3">
          <Field id={id("title")} label="Titre">
            <Input id={id("title")} value={block.title} onChange={(e) => set({ title: e.target.value })} />
          </Field>
          <Field id={id("text")} label="Texte" hint={textHint}>
            <MarkdownField id={id("text")} value={block.text} onChange={(text) => set({ text })} height={220} />
          </Field>
        </div>
      );

    case "featured": {
      const upcoming = ctx.events.filter((e) => e.date >= todayISO());
      const ev = ctx.events.find((e) => e.id === block.eventId);
      return (
        <div className="space-y-3">
          <Field id={id("event")} label="Événement mis en avant">
            <select id={id("event")} className={select} value={block.eventId ?? ""} onChange={(e) => set({ eventId: e.target.value || null })}>
              <option value="">— Choisir un événement publié à venir —</option>
              {upcoming.map((e) => (
                <option key={e.id} value={e.id}>
                  {shortDate(e.date)} · {e.title}
                </option>
              ))}
            </select>
          </Field>
          <Field id={id("text")} label="Accroche (facultatif)" hint="Vide : le début de la description de l'événement.">
            <MarkdownField id={id("text")} value={block.text} onChange={(text) => set({ text })} height={150} />
          </Field>
          <label className="flex items-center gap-3">
            <input type="checkbox" className={checkbox} checked={block.showCode} onChange={(e) => set({ showCode: e.target.checked })} />
            <span>Afficher le code adhérent</span>
            {ev && (ev.code ? <CodeChip code={ev.code} /> : <span className="text-sm text-loom-text-muted">(pas de code sur cet événement)</span>)}
          </label>
        </div>
      );
    }

    case "agenda": {
      const items = agendaEvents(block, ctx.events);
      const inRange = (date: string) => date >= block.from && date <= block.to;
      // Une case décochée retire un événement de la période ; pour un événement d'une autre date, elle l'enlève de la liste
      const toggle = (eventId: string, date: string, included: boolean) =>
        inRange(date)
          ? set({ excluded: included ? block.excluded.filter((x) => x !== eventId) : [...block.excluded, eventId] })
          : set({ extra: block.extra.filter((x) => x !== eventId) });
      const others = ctx.events.filter((e) => e.date >= todayISO() && !inRange(e.date) && !block.extra.includes(e.id));
      return (
        <div className="space-y-3">
          <fieldset className="space-y-1.5">
            <legend className="text-sm font-medium">Événements de la période</legend>
            <div className="grid grid-cols-2 gap-2">
              <Input type="date" aria-label="Du" value={block.from} onChange={(e) => e.target.value && set({ from: e.target.value })} />
              <Input type="date" aria-label="Au" value={block.to} min={block.from} onChange={(e) => e.target.value && set({ to: e.target.value })} />
            </div>
          </fieldset>
          {items.length === 0 ? (
            <p className="rounded-lg bg-loom-surface-2 p-3 text-sm text-loom-text-muted">Aucun événement publié sur cette période.</p>
          ) : (
            <ul className="space-y-2">
              {items.map((e) => {
                const included = !inRange(e.date) || !block.excluded.includes(e.id);
                return (
                  <li key={e.id} className={`rounded-lg bg-loom-surface-2 p-2.5 ${included ? "" : "opacity-60"}`}>
                    <label className="flex items-center gap-3">
                      <input type="checkbox" className={checkbox} checked={included} onChange={(ev) => toggle(e.id, e.date, ev.target.checked)} />
                      <span className="w-14 flex-none font-bold text-orange-800">{shortDate(e.date)}</span>
                      <span className="min-w-0 flex-1">
                        {e.title}
                        {!inRange(e.date) && <span className="ml-2 rounded-full bg-loom-surface px-2 py-0.5 text-xs text-loom-text-muted">autre date</span>}
                      </span>
                      {e.code ? <CodeChip code={e.code} /> : <span className="flex-none text-xs text-loom-text-muted">sans code</span>}
                    </label>
                    {included && (
                      <Input
                        aria-label={`Mention pour « ${e.title} » (facultatif)`}
                        placeholder="Mention facultative : Entrée libre, Boisson offerte avec la carte…"
                        value={block.notes[e.id] ?? ""}
                        onChange={(ev) => set({ notes: { ...block.notes, [e.id]: ev.target.value } })}
                        className="mt-2 h-9 bg-loom-surface text-sm"
                      />
                    )}
                    {included && (
                      <label className="mt-2 flex items-start gap-3 text-sm">
                        <input
                          type="checkbox"
                          className={checkbox}
                          checked={block.conditions.includes(e.id)}
                          onChange={(ev) =>
                            set({ conditions: ev.target.checked ? [...block.conditions, e.id] : block.conditions.filter((x) => x !== e.id) })
                          }
                        />
                        <span>
                          Afficher les conditions sous l'événement
                          <span className="block text-xs text-loom-text-muted">« {eventConditions(e, block.showCodes)} »</span>
                        </span>
                      </label>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {others.length > 0 && (
            <Field id={id("extra")} label="Ajouter un événement d'une autre date">
              <select
                id={id("extra")}
                className={select}
                value=""
                onChange={(e) => e.target.value && set({ extra: [...block.extra, e.target.value] })}
              >
                <option value="">— Choisir un événement publié à venir —</option>
                {others.map((e) => (
                  <option key={e.id} value={e.id}>
                    {shortDate(e.date)} · {e.title}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <label className="flex items-center gap-3">
            <input type="checkbox" className={checkbox} checked={block.showCodes} onChange={(e) => set({ showCodes: e.target.checked })} />
            <span>Afficher les codes adhérents</span>
          </label>
          <p className="text-xs text-loom-text-muted">
            Codes repris de la fiche de chaque événement (champ privé « Code adhérent », jamais affiché sur le site public) :{" "}
            <Link to="/admin/events" className="underline">
              Événements
            </Link>
            .
          </p>
        </div>
      );
    }

    case "meetups":
      return (
        <div className="space-y-3">
          <Field id={id("title")} label="Titre">
            <Input id={id("title")} value={block.title} onChange={(e) => set({ title: e.target.value })} />
          </Field>
          {ctx.meetups.length ? (
            <ul className="space-y-1.5 rounded-lg bg-loom-surface-2 p-3 text-sm">
              {ctx.meetups.map((m, i) => (
                <li key={i}>
                  <span className="font-bold text-orange-800">{meetupWhenShort(m)}</span> · {m.title}
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-lg bg-loom-surface-2 p-3 text-sm text-loom-text-muted">Aucun rendez-vous régulier : le bloc n'apparaît pas dans l'e-mail.</p>
          )}
          <p className="text-xs text-loom-text-muted">
            Repris de{" "}
            <Link to="/admin/events" className="underline">
              Événements → Rendez-vous réguliers
            </Link>{" "}
            (les mêmes que sur l'accueil du site).
          </p>
        </div>
      );

    case "perks": {
      const withLogo = ctx.partners.filter((p) => p.logo);
      const chosen = block.partnerIds ?? withLogo.slice(0, 6).map((p) => p.id);
      const togglePartner = (pid: string, on: boolean) =>
        set({ partnerIds: on ? ctx.partners.filter((p) => p.id === pid || chosen.includes(p.id)).map((p) => p.id) : chosen.filter((x) => x !== pid) });
      return (
        <div className="space-y-3">
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Avantages de la carte</legend>
            {block.perks.map((p, i) => (
              <div key={i} className="flex gap-2">
                <Input
                  aria-label={`Émoji de l'avantage ${i + 1}`}
                  value={p.icon}
                  maxLength={4}
                  className="w-16 text-center"
                  onChange={(e) => set({ perks: block.perks.map((x, j) => (j === i ? { ...x, icon: e.target.value } : x)) })}
                />
                <Input
                  aria-label={`Avantage ${i + 1}`}
                  value={p.text}
                  onChange={(e) => set({ perks: block.perks.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })}
                />
              </div>
            ))}
          </fieldset>
          <Field id={id("pbutton")} label="Texte du bouton" hint="Mène à la page Partenaires du site.">
            <Input id={id("pbutton")} value={block.buttonLabel} onChange={(e) => set({ buttonLabel: e.target.value })} />
          </Field>
          <Field id={id("ptitle")} label="Titre au-dessus des logos">
            <Input id={id("ptitle")} value={block.partnersTitle} onChange={(e) => set({ partnersTitle: e.target.value })} />
          </Field>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Partenaires affichés ({chosen.length})</legend>
            <div className="flex flex-wrap gap-2 text-sm">
              <button type="button" className="rounded-md border px-2.5 py-1 hover:bg-loom-surface-2" onClick={() => set({ partnerIds: ctx.partners.map((p) => p.id) })}>
                Tous
              </button>
              <button type="button" className="rounded-md border px-2.5 py-1 hover:bg-loom-surface-2" onClick={() => set({ partnerIds: [] })}>
                Aucun
              </button>
              <button type="button" className="rounded-md border px-2.5 py-1 hover:bg-loom-surface-2" onClick={() => set({ partnerIds: null })}>
                Les 6 premiers (automatique)
              </button>
            </div>
            <ul className="grid max-h-72 gap-1.5 overflow-y-auto rounded-lg bg-loom-surface-2 p-2 sm:grid-cols-2">
              {ctx.partners.map((p) => (
                <li key={p.id}>
                  <label className="flex items-center gap-2 rounded-md p-1.5 hover:bg-loom-surface">
                    <input type="checkbox" className={checkbox} checked={chosen.includes(p.id)} onChange={(e) => togglePartner(p.id, e.target.checked)} />
                    {p.logo ? <img src={getImageUrl(p.logo)} alt="" className="h-7 w-7 flex-none rounded bg-white object-contain" /> : <span className="h-7 w-7 flex-none rounded bg-white" />}
                    <span className="min-w-0 truncate text-sm">{p.name}</span>
                  </label>
                </li>
              ))}
            </ul>
            <p className="text-xs text-loom-text-muted">
              {block.partnerIds === null
                ? "Automatique : les 6 premiers partenaires (ordre alphabétique) qui ont un logo. Cocher ou décocher passe en choix manuel."
                : "Choix manuel, 6 logos par ligne. Un partenaire sans logo apparaît avec son nom."}
            </p>
          </fieldset>
        </div>
      );
    }

    case "shop":
      return (
        <div className="space-y-3">
          <Field id={id("title")} label="Titre">
            <Input id={id("title")} value={block.title} onChange={(e) => set({ title: e.target.value })} />
          </Field>
          <Field id={id("text")} label="Texte" hint={textHint}>
            <MarkdownField id={id("text")} value={block.text} onChange={(text) => set({ text })} height={130} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field id={id("fr")} label="Prix France">
              <Input id={id("fr")} value={block.priceFr} onChange={(e) => set({ priceFr: e.target.value })} />
            </Field>
            <Field id={id("eu")} label="Prix UE">
              <Input id={id("eu")} value={block.priceEu} onChange={(e) => set({ priceEu: e.target.value })} />
            </Field>
          </div>
          <Field id={id("url")} label="Lien du bouton" hint="Vide : le lien Boutique de l'admin « Navigation ».">
            <Input id={id("url")} type="url" placeholder={ctx.shopUrl} value={block.url} onChange={(e) => set({ url: e.target.value })} />
          </Field>
          <ImageField value={block.image} onChange={(image) => set({ image })} />
        </div>
      );

    case "signature":
      return (
        <div className="space-y-3">
          <Field id={id("l1")} label="Première ligne">
            <Input id={id("l1")} value={block.line1} onChange={(e) => set({ line1: e.target.value })} />
          </Field>
          <Field id={id("l2")} label="Deuxième ligne">
            <Input id={id("l2")} value={block.line2} onChange={(e) => set({ line2: e.target.value })} />
          </Field>
          <Field id={id("team")} label="Signature">
            <Input id={id("team")} value={block.team} onChange={(e) => set({ team: e.target.value })} />
          </Field>
          <Field id={id("cta")} label="Bouton d'adhésion" hint="Mène au lien Adhérer de l'admin « Navigation ». Vide : pas de bouton.">
            <Input id={id("cta")} value={block.cta} onChange={(e) => set({ cta: e.target.value })} />
          </Field>
        </div>
      );

    case "article":
      return (
        <Field id={id("article")} label="Article">
          <select id={id("article")} className={select} value={block.articleId ?? ""} onChange={(e) => set({ articleId: e.target.value || null })}>
            <option value="">— Choisir un article publié —</option>
            {ctx.articles.map((a) => (
              <option key={a.id} value={a.id}>
                {a.title}
              </option>
            ))}
          </select>
        </Field>
      );

    case "image":
      return (
        <div className="space-y-3">
          <ImageField value={block.image} onChange={(image) => set({ image })} />
          <Field id={id("alt")} label="Description de la photo" hint="Lue par les lecteurs d'écran et affichée si l'image est bloquée.">
            <Input id={id("alt")} value={block.alt} onChange={(e) => set({ alt: e.target.value })} />
          </Field>
          <Field id={id("link")} label="Lien au clic (facultatif)">
            <Input id={id("link")} type="url" placeholder="https://…" value={block.link} onChange={(e) => set({ link: e.target.value })} />
          </Field>
        </div>
      );

    case "button":
      return (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id={id("label")} label="Texte du bouton">
            <Input id={id("label")} value={block.label} onChange={(e) => set({ label: e.target.value })} />
          </Field>
          <Field id={id("url")} label="Lien">
            <Input id={id("url")} type="url" placeholder="https://…" value={block.url} onChange={(e) => set({ url: e.target.value })} />
          </Field>
        </div>
      );
  }
}

function ImageField({ value, onChange }: { value: string; onChange: (path: string) => void }) {
  return (
    <div className="space-y-2">
      <Label>Photo</Label>
      {value && (
        <div className="flex items-center gap-3">
          <img src={getImageUrl(value)} alt="" className="h-16 w-16 rounded-lg object-cover" />
          <button type="button" className="text-sm font-semibold text-red-700 underline" onClick={() => onChange("")}>
            Retirer la photo
          </button>
        </div>
      )}
      {/* Dossier par défaut « images » (comme les logos partenaires) : un autre
          dossier deviendrait un album public de la page Photos */}
      <ImageUpload onUploadComplete={(url) => onChange(url)} />
    </div>
  );
}
