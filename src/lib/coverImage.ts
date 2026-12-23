/** Image de couverture par défaut (comme les événements importés de HelloAsso sans image). */
export const DEFAULT_COVER_IMAGE = '/loom_logo_square.jpg';

/** Pas de vraie image choisie : vide, image par défaut, ou ancien remplissage placehold.co. */
export const isPlaceholderImage = (url?: string | null) => !url || url === DEFAULT_COVER_IMAGE || url.includes('placehold.co');
