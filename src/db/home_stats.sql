-- Chiffres de l'accueil (« N adhérents », « N événements par an »).
-- -----------------------------------------------------------------------------
--   members_count     : adhésions HelloAsso payées depuis moins d'un an, tous
--                       formulaires d'adhésion confondus. Écrit par la synchro
--                       HelloAsso (sync-events, au plus une fois par heure) : un
--                       nombre seulement, aucun nom ni e-mail.
--   members_synced_at : date de ce comptage.
--   events_per_year   : saisi dans l'admin « Page d'accueil ».
-- NULL → l'accueil garde les anciens textes (« 150+ », « 50+ »).
--
-- À coller dans l'éditeur SQL Supabase AVANT de mettre en ligne le front et la
-- fonction sync-events qui les utilisent. Idempotent.

ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS members_count     INTEGER CHECK (members_count >= 0);
ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS members_synced_at TIMESTAMPTZ;
ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS events_per_year   INTEGER CHECK (events_per_year >= 0);

-- La synchro (service role) met à jour la ligne unique de site_settings.
GRANT SELECT, UPDATE ON public.site_settings TO service_role;

-- Pas de nouvelle policy : lecture publique et écriture par les admins, comme le
-- reste de site_settings.
