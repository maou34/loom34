-- Accès à un événement sans billetterie HelloAsso : « Entrée libre » ou « Sur réservation ».
-- -----------------------------------------------------------------------------
-- Choisi dans l'admin (pages/admin/EventEdit.tsx), obligatoire pour enregistrer un
-- événement qui n'est pas relié à une billetterie HelloAsso. Remplace l'ancienne
-- règle sur le titre (« apér'ours » ⇒ entrée libre), supprimée en décembre 2026.
--   'free'    → badge « Entrée libre », « Entrée libre, pas besoin de réserver. »
--   'booking' → badge « Sur réservation » (bouton « S'inscrire » si un lien est donné)
--   NULL      → événement relié à HelloAsso (états de billetterie), ou ligne pas
--               encore réglée (le site se rabat sur « Sur réservation » s'il y a un
--               lien d'inscription, sinon aucun badge).
--
-- À coller dans l'éditeur SQL Supabase AVANT de mettre en ligne le front qui
-- l'utilise (l'admin enregistre cette colonne). Idempotent.

ALTER TABLE public.events ADD COLUMN IF NOT EXISTS admission TEXT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'events_admission_check') THEN
    ALTER TABLE public.events ADD CONSTRAINT events_admission_check CHECK (admission IN ('free', 'booking'));
  END IF;
END $$;

-- Événements existants sans billetterie HelloAsso : lien d'inscription ⇒ sur
-- réservation, sinon entrée libre. Ne touche pas aux lignes déjà réglées.
UPDATE public.events
SET admission = CASE WHEN registration_url IS NOT NULL AND btrim(registration_url) <> '' THEN 'booking' ELSE 'free' END
WHERE helloasso_form_slug IS NULL AND admission IS NULL;

-- Pas de nouvelle policy ni de GRANT : la colonne suit les règles existantes de la
-- table (lecture publique des événements publiés, écriture par les admins).
