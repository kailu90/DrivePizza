BEGIN;

CREATE FUNCTION public.fid_rol_callcenter()
RETURNS text
LANGUAGE sql STABLE
SET search_path = pg_catalog, public
AS $$
    SELECT usuario.rol::text
    FROM public.usuarios AS usuario
    WHERE usuario.id = (SELECT auth.uid())
      AND usuario.active
      AND usuario.rol IN ('callcenter', 'callcenter-admin', 'admin');
$$;

REVOKE ALL ON FUNCTION public.fid_rol_callcenter() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fid_rol_callcenter() TO authenticated;

ALTER TABLE public.fid_config ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fid_config_open ON public.fid_config;
REVOKE INSERT, UPDATE, DELETE ON public.fid_config FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.fid_config TO anon, authenticated;
GRANT UPDATE (pesos_por_punto, puntos_expiran_dias) ON public.fid_config TO authenticated;

CREATE POLICY fid_config_publica_activa ON public.fid_config
    FOR SELECT TO anon, authenticated USING (activo);
CREATE POLICY fid_config_callcenter_admin ON public.fid_config
    FOR SELECT TO authenticated
    USING (sede IS NULL AND (SELECT public.fid_rol_callcenter()) IN ('callcenter-admin', 'admin'));
CREATE POLICY fid_config_edicion_callcenter ON public.fid_config
    FOR UPDATE TO authenticated
    USING (sede IS NULL AND (SELECT public.fid_rol_callcenter()) IN ('callcenter-admin', 'admin'));

DROP POLICY IF EXISTS fid_premios_read_all ON public.fid_premios;
DROP POLICY IF EXISTS fid_premios_write ON public.fid_premios;
DROP POLICY IF EXISTS pc_public_select ON public.fid_premios;
CREATE POLICY pc_public_select ON public.fid_premios
    FOR SELECT TO anon, authenticated USING (activo);
CREATE POLICY fid_premios_callcenter_admin ON public.fid_premios
    FOR ALL TO authenticated
    USING ((SELECT public.fid_rol_callcenter()) IN ('callcenter-admin', 'admin'));
REVOKE INSERT, UPDATE, DELETE ON public.fid_premios FROM PUBLIC, anon;
GRANT SELECT ON public.fid_premios TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.fid_premios TO authenticated;

DO $$
DECLARE
    secuencia regclass := pg_get_serial_sequence('public.fid_premios', 'id')::regclass;
BEGIN
    IF secuencia IS NOT NULL THEN
        EXECUTE format('GRANT USAGE ON SEQUENCE %s TO authenticated', secuencia);
    END IF;
END;
$$;

DROP POLICY IF EXISTS fid_cupones_open ON public.fid_cupones;
DROP POLICY IF EXISTS cup_public_select ON public.fid_cupones;
CREATE POLICY cup_public_select ON public.fid_cupones
    FOR SELECT TO anon, authenticated USING (activo);
REVOKE INSERT, UPDATE, DELETE ON public.fid_cupones FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.fid_cupones TO anon, authenticated;

DROP POLICY IF EXISTS fid_movimientos_admin_read ON public.fid_movimientos;
DROP POLICY IF EXISTS fid_movimientos_admin_insert ON public.fid_movimientos;
REVOKE INSERT, UPDATE, DELETE ON public.fid_movimientos FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.fid_movimientos TO authenticated;
CREATE POLICY fid_movimientos_lectura_callcenter ON public.fid_movimientos
    FOR SELECT TO authenticated USING ((SELECT public.fid_rol_callcenter()) IS NOT NULL);

ALTER TABLE public.fid_redempciones
    ADD COLUMN atendido_por uuid,
    ADD COLUMN atendido_en timestamptz;
DROP POLICY IF EXISTS fid_redempciones_admin_read ON public.fid_redempciones;
DROP POLICY IF EXISTS fid_redempciones_admin_update ON public.fid_redempciones;
REVOKE INSERT, UPDATE, DELETE ON public.fid_redempciones FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.fid_redempciones TO authenticated;
CREATE POLICY fid_redempciones_lectura_callcenter ON public.fid_redempciones
    FOR SELECT TO authenticated USING ((SELECT public.fid_rol_callcenter()) IS NOT NULL);

CREATE FUNCTION public.fid_callcenter_estado_redencion(p_id uuid, p_estado text)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_rol text := public.fid_rol_callcenter();
BEGIN
    IF v_rol IS NULL OR p_estado IS NULL OR p_estado NOT IN ('usado', 'anulado')
        OR (p_estado = 'anulado' AND v_rol NOT IN ('admin', 'callcenter-admin')) THEN
        RAISE EXCEPTION 'Acción no permitida' USING ERRCODE = '42501';
    END IF;

    UPDATE public.fid_redempciones
    SET estado = p_estado, atendido_por = auth.uid(), atendido_en = now()
    WHERE id = p_id AND estado = 'activo'
      AND (p_estado = 'anulado' OR expira_at IS NULL OR expira_at > now());

    RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.fid_callcenter_estado_redencion(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fid_callcenter_estado_redencion(uuid, text) TO authenticated;

CREATE FUNCTION public.fid_callcenter_dar_bono(p_telefono text, p_puntos integer, p_motivo text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
    IF COALESCE(public.fid_rol_callcenter(), '') NOT IN ('admin', 'callcenter-admin') THEN
        RAISE EXCEPTION 'Acción no permitida' USING ERRCODE = '42501';
    END IF;

    PERFORM 1 FROM public.clientes
    WHERE telefono = right(regexp_replace(p_telefono, '\D', '', 'g'), 10)
    FOR UPDATE;
    RETURN public.fid_admin_dar_bono(p_telefono, p_puntos, p_motivo);
END;
$$;

REVOKE ALL ON FUNCTION public.fid_admin_dar_bono(text, integer, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fid_callcenter_dar_bono(text, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fid_callcenter_dar_bono(text, integer, text) TO authenticated;

COMMIT;
