-- Newsletter « Bearsletter » (SPEC § 3.10 et § 4.3), version de test.
--
-- 1. event_member_codes : codes promo HelloAsso réservés aux adhérents, envoyés
--    uniquement par e-mail. JAMAIS dans `events` (lisible par les visiteurs) :
--    table à part, lisible et modifiable par les seuls admins.
-- 2. newsletter_campaigns : les newsletters (brouillon, programmée, envoyée).
--    `html` = l'e-mail tel qu'il sera envoyé, produit par l'admin à chaque
--    enregistrement (il contient les codes : admins seulement). Aucune adresse
--    de destinataire n'est stockée ici, seulement des compteurs.
-- 3. Cron « newsletter-scheduled » : toutes les 5 minutes, l'Edge Function
--    newsletter-send envoie les newsletters programmées arrivées à échéance.
-- 4. security_audit_run() : nouvelles tables sensibles et nouveau cron attendu.

-- 1. Codes adhérents -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.event_member_codes (
    event_id   uuid PRIMARY KEY REFERENCES public.events(id) ON DELETE CASCADE,
    code       text NOT NULL CHECK (char_length(btrim(code)) BETWEEN 1 AND 40),
    updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.event_member_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.event_member_codes FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.event_member_codes TO authenticated;
GRANT ALL ON public.event_member_codes TO service_role;
CREATE POLICY "Admins manage member codes" ON public.event_member_codes
    FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE TRIGGER update_event_member_codes_updated_at BEFORE UPDATE ON public.event_member_codes
    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 2. Newsletters ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.newsletter_campaigns (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    title            text NOT NULL,                       -- nom interne : « Bearsletter – Décembre 2026 »
    period_label     text NOT NULL DEFAULT '',            -- en-tête de l'e-mail : « Décembre 2026 »
    subject          text NOT NULL DEFAULT '',
    preheader        text NOT NULL DEFAULT '',
    blocks           jsonb NOT NULL DEFAULT '[]'::jsonb,  -- cf. src/lib/newsletter/blocks.ts
    html             text,                                -- e-mail prêt à envoyer (contient les codes)
    status           text NOT NULL DEFAULT 'draft'
                     CHECK (status IN ('draft', 'scheduled', 'sending', 'sent', 'failed')),
    scheduled_at     timestamptz,
    sent_at          timestamptz,
    provider         text,                                -- 'test' (boîte locale / liste de test) ou 'brevo'
    recipients_count integer,                             -- compteurs seulement, aucune adresse
    open_rate        numeric(5, 2),
    click_rate       numeric(5, 2),
    brevo_campaign_id bigint,
    last_error       text,
    created_by       uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    updated_by       uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now(),
    CHECK (status <> 'scheduled' OR scheduled_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS newsletter_campaigns_due_idx ON public.newsletter_campaigns (scheduled_at) WHERE status = 'scheduled';
ALTER TABLE public.newsletter_campaigns ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.newsletter_campaigns FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.newsletter_campaigns TO authenticated;
GRANT ALL ON public.newsletter_campaigns TO service_role;
CREATE POLICY "Admins manage newsletters" ON public.newsletter_campaigns
    FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE TRIGGER update_newsletter_campaigns_updated_at BEFORE UPDATE ON public.newsletter_campaigns
    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 3. Envoi des newsletters programmées ----------------------------------------
SELECT cron.schedule(
    'newsletter-scheduled',
    '*/5 * * * *',
    $$
    SELECT net.http_post(
        url := public.edge_function_url('newsletter-send'),
        headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'x-notify-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'notify_message_secret')
        ),
        body := '{"action":"due"}'::jsonb,
        timeout_milliseconds := 60000
    )
    WHERE EXISTS (SELECT 1 FROM public.newsletter_campaigns WHERE status = 'scheduled' AND scheduled_at <= now());
    $$
);

-- 4. Audit de sécurité : mêmes contrôles, avec les nouvelles tables et le nouveau cron
CREATE OR REPLACE FUNCTION public.security_audit_run(p_signups_open boolean DEFAULT NULL, p_source text DEFAULT 'cron')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
    f jsonb := '[]'::jsonb;
    r record;
    k text;
    base jsonb;
    base_at timestamptz;
    snap jsonb;
    st text;
    run public.security_audit_runs;
    expected_jobs text[] := ARRAY['helloasso-sync-events', 'purge-old-contact-tickets', 'security-audit', 'newsletter-scheduled'];
    sensitive_tables text[] := ARRAY['contact_tickets', 'helloasso_token', 'security_audit_runs', 'security_audit_baseline', 'event_member_codes', 'newsletter_campaigns'];
BEGIN
    -- Tables sans RLS : les règles d'accès ne s'appliquent pas du tout
    FOR r IN
        SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity
        ORDER BY 1
    LOOP
        f := f || jsonb_build_object('level', 'critical', 'code', 'rls_disabled',
            'title', format('Protection RLS désactivée sur la table %s', r.relname),
            'detail', 'Les règles d''accès ne s''appliquent pas à cette table : la clé publique du site suffit pour la lire, voire la modifier. Corriger : ALTER TABLE public.' || r.relname || ' ENABLE ROW LEVEL SECURITY; (et vérifier ses policies).');
    END LOOP;

    -- Droits d'écriture SQL des visiteurs non connectés (seule la RLS les retient)
    FOR r IN
        SELECT c.relname, string_agg(p.priv, ', ' ORDER BY p.priv) AS privs
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        CROSS JOIN unnest(ARRAY['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) AS p(priv)
        WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
          AND has_table_privilege('anon', c.oid, p.priv)
          AND NOT (c.relname = 'contact_tickets' AND p.priv = 'INSERT')
        GROUP BY c.relname ORDER BY 1
    LOOP
        f := f || jsonb_build_object('level', 'warning', 'code', 'anon_write',
            'title', format('Les visiteurs ont le droit d''écrire dans %s (%s)', r.relname, r.privs),
            'detail', 'Seules les règles RLS les en empêchent : une policy trop large suffirait à ouvrir la table. Les nouvelles tables reçoivent ces droits par défaut. Corriger : REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.' || r.relname || ' FROM anon;');
    END LOOP;

    -- Tables sensibles lisibles par anon (privilège SQL)
    FOR r IN
        SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relname = ANY (sensitive_tables)
          AND has_table_privilege('anon', c.oid, 'SELECT')
        ORDER BY 1
    LOOP
        f := f || jsonb_build_object('level', 'warning', 'code', 'anon_read_sensitive',
            'title', format('Les visiteurs ont le droit de lire la table %s', r.relname),
            'detail', 'Table sensible : seules les règles RLS en protègent le contenu. Corriger : REVOKE SELECT ON public.' || r.relname || ' FROM anon;');
    END LOOP;

    -- Fonctions SECURITY DEFINER appelables par les visiteurs (hors triggers, non appelables)
    FOR r IN
        SELECT p.oid::regprocedure::text AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.prosecdef AND p.prorettype <> 'trigger'::regtype
          AND has_function_privilege('anon', p.oid, 'EXECUTE')
        ORDER BY 1
    LOOP
        f := f || jsonb_build_object('level', 'critical', 'code', 'anon_definer',
            'title', format('Fonction %s exécutable par les visiteurs', r.sig),
            'detail', 'Elle s''exécute avec les droits de son propriétaire (contourne la RLS). Corriger : REVOKE ALL ON FUNCTION ' || r.sig || ' FROM PUBLIC, anon;');
    END LOOP;

    -- Protection du statut administrateur (incident du 14/11/2026)
    IF NOT EXISTS (
        SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relname = 'profiles' AND t.tgname = 'protect_profile_is_admin' AND t.tgenabled <> 'D'
    ) THEN
        f := f || jsonb_build_object('level', 'critical', 'code', 'is_admin_trigger',
            'title', 'Le statut administrateur n''est plus protégé',
            'detail', 'Le trigger protect_profile_is_admin sur profiles est absent ou désactivé : un compte pourrait se rendre administrateur. Réappliquer src/db/profiles_lockdown.sql.');
    END IF;

    IF p_signups_open THEN
        f := f || jsonb_build_object('level', 'critical', 'code', 'signups_open',
            'title', 'Les inscriptions publiques sont ouvertes',
            'detail', 'N''importe qui peut créer un compte. Les refermer : dashboard Supabase → Authentication → Sign In / Providers → décocher « Allow new users to sign up ».');
    ELSIF p_signups_open IS NULL THEN
        f := f || jsonb_build_object('level', 'info', 'code', 'signups_unknown',
            'title', 'Ouverture des inscriptions non vérifiée',
            'detail', 'Le réglage d''Auth n''a pas pu être lu (audit lancé hors de l''Edge Function security-audit, ou erreur de lecture).');
    END IF;

    IF EXISTS (SELECT 1 FROM auth.users WHERE banned_until = 'infinity') THEN
        f := f || jsonb_build_object('level', 'warning', 'code', 'banned_infinity',
            'title', 'Un compte est bloqué « pour toujours » (infinity)',
            'detail', 'Supabase Auth ne sait pas lire cette valeur : la liste des comptes de l''admin tombe en erreur. Mettre une date lointaine (ex. 2999-01-01) à la place.');
    END IF;

    -- Tâches planifiées attendues
    FOR r IN
        SELECT e.name, j.active FROM unnest(expected_jobs) AS e(name) LEFT JOIN cron.job j ON j.jobname = e.name
        WHERE j.jobid IS NULL OR NOT j.active
    LOOP
        f := f || jsonb_build_object('level', 'warning', 'code', 'cron_missing',
            'title', format('Tâche planifiée %s %s', r.name, CASE WHEN r.active IS NULL THEN 'absente' ELSE 'désactivée' END),
            'detail', 'Voir cron.job dans l''éditeur SQL.');
    END LOOP;
    FOR r IN
        SELECT j.jobname, count(*) AS n, max(d.return_message) AS msg
        FROM cron.job_run_details d JOIN cron.job j ON j.jobid = d.jobid
        WHERE d.status = 'failed' AND d.start_time > now() - interval '24 hours'
        GROUP BY j.jobname ORDER BY 1
    LOOP
        f := f || jsonb_build_object('level', 'warning', 'code', 'cron_failed',
            'title', format('La tâche planifiée %s a échoué %s fois en 24 h', r.jobname, r.n),
            'detail', left(coalesce(r.msg, ''), 300));
    END LOOP;

    -- État actuel, pour la comparaison avec le passage précédent
    snap := jsonb_build_object(
        'admins', coalesce((
            SELECT jsonb_object_agg(p.id::text, coalesce(u.email, '(adresse inconnue)'))
            FROM public.profiles p LEFT JOIN auth.users u ON u.id = p.id WHERE p.is_admin), '{}'::jsonb),
        'policies', coalesce((
            SELECT jsonb_object_agg(tablename || ' · ' || policyname,
                md5(concat_ws('|', permissive, roles::text, cmd, qual, with_check)))
            FROM pg_policies WHERE schemaname = 'public'), '{}'::jsonb),
        'definer_functions', coalesce((
            SELECT jsonb_object_agg(p.oid::regprocedure::text, md5(p.prosrc || coalesce(p.proacl::text, '')))
            FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.prosecdef), '{}'::jsonb)
    );

    SELECT b.snapshot, b.taken_at INTO base, base_at FROM public.security_audit_baseline b WHERE b.id = 1;

    IF base IS NULL THEN
        f := f || jsonb_build_object('level', 'info', 'code', 'first_run',
            'title', 'Premier audit : état de référence enregistré',
            'detail', format('%s administrateur(s), %s règles d''accès. Les prochains audits signaleront tout changement.',
                (SELECT count(*) FROM jsonb_object_keys(snap -> 'admins')), (SELECT count(*) FROM jsonb_object_keys(snap -> 'policies'))));
    ELSE
        FOR k IN SELECT jsonb_object_keys(snap -> 'admins') EXCEPT SELECT jsonb_object_keys(base -> 'admins') LOOP
            f := f || jsonb_build_object('level', 'critical', 'code', 'new_admin',
                'title', format('Nouvel administrateur : %s', snap -> 'admins' ->> k),
                'detail', 'Si personne au bureau ne l''a ajouté, retirer ses droits tout de suite (Admin → Administrateurs) et bloquer le compte.');
        END LOOP;
        FOR k IN SELECT jsonb_object_keys(base -> 'admins') EXCEPT SELECT jsonb_object_keys(snap -> 'admins') LOOP
            f := f || jsonb_build_object('level', 'info', 'code', 'admin_removed',
                'title', format('Administrateur retiré : %s', base -> 'admins' ->> k), 'detail', '');
        END LOOP;

        FOR r IN
            SELECT u.email, u.created_at FROM auth.users u WHERE u.created_at > base_at ORDER BY u.created_at
        LOOP
            f := f || jsonb_build_object('level', 'warning', 'code', 'new_user',
                'title', format('Nouveau compte : %s', coalesce(r.email, '(sans adresse)')),
                'detail', 'Les inscriptions sont fermées : ce compte devrait venir d''une invitation envoyée depuis l''admin.');
        END LOOP;

        FOR k IN SELECT jsonb_object_keys(snap -> 'policies') EXCEPT SELECT jsonb_object_keys(base -> 'policies') LOOP
            f := f || jsonb_build_object('level', 'warning', 'code', 'policy_added',
                'title', format('Règle d''accès ajoutée : %s', k), 'detail', 'Vérifier qu''elle était prévue (pg_policies).');
        END LOOP;
        FOR k IN
            SELECT s.key FROM jsonb_each_text(snap -> 'policies') s JOIN jsonb_each_text(base -> 'policies') b ON b.key = s.key
            WHERE s.value <> b.value
        LOOP
            f := f || jsonb_build_object('level', 'warning', 'code', 'policy_changed',
                'title', format('Règle d''accès modifiée : %s', k), 'detail', 'Vérifier qu''elle était prévue (pg_policies).');
        END LOOP;
        FOR k IN SELECT jsonb_object_keys(base -> 'policies') EXCEPT SELECT jsonb_object_keys(snap -> 'policies') LOOP
            f := f || jsonb_build_object('level', 'warning', 'code', 'policy_removed',
                'title', format('Règle d''accès supprimée : %s', k), 'detail', 'Vérifier qu''elle était prévue.');
        END LOOP;

        FOR k IN
            SELECT s.key FROM jsonb_each_text(snap -> 'definer_functions') s
            LEFT JOIN jsonb_each_text(base -> 'definer_functions') b ON b.key = s.key
            WHERE b.value IS DISTINCT FROM s.value
        LOOP
            f := f || jsonb_build_object('level', 'warning', 'code', 'definer_changed',
                'title', format('Fonction à privilèges ajoutée ou modifiée : %s', k),
                'detail', 'Elle contourne la RLS : vérifier qu''elle était prévue et qui peut l''exécuter.');
        END LOOP;
    END IF;

    st := CASE
        WHEN f @> '[{"level": "critical"}]' THEN 'critical'
        WHEN f @> '[{"level": "warning"}]' THEN 'warning'
        ELSE 'ok' END;

    INSERT INTO public.security_audit_runs (source, status, findings)
    VALUES (CASE WHEN p_source = 'manuel' THEN 'manuel' ELSE 'cron' END, st, f)
    RETURNING * INTO run;

    INSERT INTO public.security_audit_baseline (id, taken_at, snapshot) VALUES (1, run.ran_at, snap)
    ON CONFLICT (id) DO UPDATE SET taken_at = EXCLUDED.taken_at, snapshot = EXCLUDED.snapshot;

    DELETE FROM public.security_audit_runs WHERE ran_at < now() - interval '90 days';

    RETURN to_jsonb(run);
END;
$$;
REVOKE ALL ON FUNCTION public.security_audit_run(boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.security_audit_run(boolean, text) TO service_role;
