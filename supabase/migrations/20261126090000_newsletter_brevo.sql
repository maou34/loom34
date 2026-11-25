-- Newsletter : envoi par Brevo (version de test).
--
-- 1. newsletter_settings : réglages d'envoi (liste Brevo, expéditeur, adresse de
--    réponse), une seule ligne (id = 1), admins seulement. Aucune donnée secrète :
--    seulement les 4 derniers caractères de la clé, pour l'affichage.
-- 2. La clé API Brevo est saisie dans l'admin et rangée CHIFFRÉE dans le Vault
--    (secret « brevo_api_key ») par newsletter_set_brevo_key(), réservée aux admins.
--    Elle n'est jamais relue par le navigateur : seule l'Edge Function
--    newsletter-send (service role) la lit, via newsletter_brevo_api_key().

-- 1. Réglages ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.newsletter_settings (
    id               integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    brevo_list_id    integer,
    brevo_list_name  text,
    sender_name      text NOT NULL DEFAULT 'LOOM – La Bearsletter',
    sender_email     text,
    reply_to         text NOT NULL DEFAULT 'contactloom34@gmail.com',
    brevo_key_hint   text,          -- 4 derniers caractères de la clé (affichage)
    brevo_key_set_at timestamptz,
    updated_at       timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.newsletter_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
ALTER TABLE public.newsletter_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.newsletter_settings FROM anon, authenticated;
GRANT SELECT, UPDATE ON public.newsletter_settings TO authenticated;
GRANT ALL ON public.newsletter_settings TO service_role;
CREATE POLICY "Admins read newsletter settings" ON public.newsletter_settings
    FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY "Admins update newsletter settings" ON public.newsletter_settings
    FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE TRIGGER update_newsletter_settings_updated_at BEFORE UPDATE ON public.newsletter_settings
    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 2. Clé API Brevo dans le Vault ----------------------------------------------
-- Enregistre (ou, avec une valeur vide, supprime) la clé. Admins seulement.
CREATE OR REPLACE FUNCTION public.newsletter_set_brevo_key(p_key text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path = public, pg_temp
AS $$
DECLARE
    k text := btrim(coalesce(p_key, ''));
    v_id uuid;
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Réservé aux administrateurs' USING ERRCODE = '42501';
    END IF;
    IF k = '' THEN
        DELETE FROM vault.secrets WHERE name = 'brevo_api_key';
        UPDATE public.newsletter_settings SET brevo_key_hint = NULL, brevo_key_set_at = NULL WHERE id = 1;
        RETURN jsonb_build_object('configured', false);
    END IF;
    IF length(k) < 20 OR length(k) > 200 OR k ~ '\s' THEN
        RAISE EXCEPTION 'Clé API invalide : copiez-la telle que Brevo l''affiche' USING ERRCODE = '22023';
    END IF;
    SELECT id INTO v_id FROM vault.secrets WHERE name = 'brevo_api_key';
    IF v_id IS NULL THEN
        PERFORM vault.create_secret(k, 'brevo_api_key', 'Clé API Brevo (newsletter), saisie dans l''admin');
    ELSE
        PERFORM vault.update_secret(v_id, k);
    END IF;
    UPDATE public.newsletter_settings SET brevo_key_hint = right(k, 4), brevo_key_set_at = now() WHERE id = 1;
    RETURN jsonb_build_object('configured', true, 'hint', right(k, 4));
END;
$$;
REVOKE ALL ON FUNCTION public.newsletter_set_brevo_key(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.newsletter_set_brevo_key(text) TO authenticated;

-- Lecture de la clé : Edge Function seulement (service role), jamais l'API publique.
CREATE OR REPLACE FUNCTION public.newsletter_brevo_api_key() RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path = public, pg_temp
AS $$
    SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'brevo_api_key' LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.newsletter_brevo_api_key() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.newsletter_brevo_api_key() TO service_role;
