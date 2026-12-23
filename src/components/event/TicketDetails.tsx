import { card } from '@/components/site/styles';
import { cn } from '@/lib/utils';
import { formatEuros, parseTicketPrices, type TicketingInfo } from '@/lib/ticketing';

/**
 * « Ce que comprend le billet » : la description de chaque tarif HelloAsso (menu
 * d'un repas…), recopiée par sync-events dans ticket_prices. HelloAsso n'envoie
 * que du texte brut : on garde ses retours à la ligne (whitespace-pre-line), rien
 * d'autre. Rien ne s'affiche si aucun tarif n'a de description.
 */
export default function TicketDetails({ ticketing, className }: { ticketing: TicketingInfo; className?: string }) {
  const prices = parseTicketPrices(ticketing.ticket_prices);
  const described = prices.filter((p) => p.description);
  if (described.length === 0) return null;
  // Plusieurs tarifs : chaque texte sous le nom et le prix de son tarif
  const showTierNames = prices.length > 1;

  return (
    <section aria-labelledby="h-billet" className={cn(card, 'flex flex-col gap-4 rounded-[18px] p-5 sm:p-6', className)}>
      <h2 id="h-billet" className="text-lg font-extrabold">
        {showTierNames ? 'Ce que comprennent les tarifs' : 'Ce que comprend le billet'}
      </h2>
      {described.map((price, i) => (
        <div key={`${price.label}-${i}`} className="flex flex-col gap-1">
          {showTierNames && (
            <h3 className="font-bold">
              {price.label.trim() || 'Tarif'} · {price.price_cents === 0 ? 'Gratuit' : formatEuros(price.price_cents)}
            </h3>
          )}
          <p className="whitespace-pre-line text-loom-text-2 sm:text-lg">{price.description}</p>
        </div>
      ))}
    </section>
  );
}
