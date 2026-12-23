import type { Tables } from '@/db/types';
import { closedLabel, getTicketAvailability, hasTicketing, isBookable } from '@/lib/ticketing';

type ChipEvent = Pick<Tables<'events'>, 'title' | 'registration_url' | 'ticket_member_discount' | 'admission'> &
  Parameters<typeof getTicketAvailability>[0];

export type EventChip = { label: string; tone: 'default' | 'hot' | 'muted' | 'free' | 'member'; className?: string };

/** Accès d'un événement sans billetterie HelloAsso, choisi dans l'admin (src/db/events_admission.sql). */
export type Admission = 'free' | 'booking';

/**
 * Accès effectif : null pour un événement relié à HelloAsso (ce sont les états de
 * billetterie qui parlent) ; sinon le choix de l'admin, ou à défaut « sur
 * réservation » s'il y a un lien d'inscription (lignes pas encore réglées).
 */
export function eventAdmission(event: Pick<ChipEvent, 'admission' | 'registration_url'> & Parameters<typeof hasTicketing>[0]): Admission | null {
  if (hasTicketing(event)) return null;
  if (event.admission === 'free' || event.admission === 'booking') return event.admission;
  return event.registration_url ? 'booking' : null;
}

/**
 * Pastilles d'une carte d'agenda : « Sur réservation » / « Dernières places » /
 * « Complet » / « Inscriptions closes », « Entrée libre », « Tarif adhérent ».
 * Les états de billetterie viennent de lib/ticketing (jamais recalculés ici).
 */
/**
 * Badge d'état unique d'un événement, le même sur la fiche (au-dessus du titre)
 * et sur l'image des cartes d'agenda : Événement passé, Complet / Inscriptions
 * closes, Dernières places, Sur réservation, Entrée libre (choix de l'admin), ou aucun.
 */
export function getEventBadge(event: ChipEvent, { past = false } = {}): EventChip | null {
  if (past) return { label: 'Événement passé', tone: 'muted' };
  if (hasTicketing(event)) {
    const availability = getTicketAvailability(event);
    if (!isBookable(availability)) return { label: closedLabel(availability), tone: 'muted' };
    if (availability === 'almost_full') return { label: 'Dernières places', tone: 'hot' };
    return { label: 'Sur réservation', tone: 'default' };
  }
  const admission = eventAdmission(event);
  if (admission === 'free') return { label: 'Entrée libre', tone: 'free' };
  if (admission === 'booking') return { label: 'Sur réservation', tone: 'default' };
  return null;
}

export function getEventChips(event: ChipEvent, { past = false } = {}): EventChip[] {
  const chips: EventChip[] = [];
  const badge = past ? null : getEventBadge(event);
  if (badge) chips.push(badge);
  if (event.ticket_member_discount) chips.push({ label: 'Tarif adhérent', tone: 'member' });
  return chips;
}
