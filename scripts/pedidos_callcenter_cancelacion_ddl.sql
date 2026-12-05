BEGIN;

ALTER TABLE public.pedidos_callcenter
    ADD COLUMN IF NOT EXISTS cancelado_por uuid,
    ADD COLUMN IF NOT EXISTS cancelado_por_nombre text,
    ADD COLUMN IF NOT EXISTS ts_cancelado timestamptz;

CREATE OR REPLACE FUNCTION public.validar_y_registrar_cancelacion_pedido()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    usuario_id uuid;
    perfil record;
    desde_api boolean := current_setting('role', true) IN ('anon', 'authenticated');
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF desde_api AND NEW.estado = 'cancelado' THEN
            RAISE EXCEPTION 'La cancelación requiere un pedido o reserva existente' USING ERRCODE = '42501';
        END IF;
        NEW.cancelado_por := NULL;
        NEW.cancelado_por_nombre := NULL;
        NEW.ts_cancelado := NULL;
    ELSIF desde_api AND (NEW.sede IS DISTINCT FROM OLD.sede OR NEW.tipo IS DISTINCT FROM OLD.tipo) THEN
        RAISE EXCEPTION 'No puedes cambiar la sede ni el tipo de un pedido existente' USING ERRCODE = '42501';
    ELSIF OLD.estado = 'cancelado' AND NEW.estado IS DISTINCT FROM OLD.estado THEN
        -- Una confirmación de impresión o un avance tardío no reabre el pedido.
        RETURN NULL;
    ELSIF NEW.estado = 'cancelado' AND OLD.estado IS DISTINCT FROM NEW.estado THEN
        usuario_id := auth.uid();
        SELECT u.rol, u.sede, u.username
          INTO perfil
          FROM public.usuarios AS u
         WHERE u.id = usuario_id
           AND u.active IS TRUE;

        IF NOT FOUND OR NOT COALESCE(
            (
                COALESCE(OLD.tipo, 'pedido') = 'pedido'
                AND OLD.estado = 'en preparacion'
                AND (
                    perfil.rol IN ('callcenter', 'admin')
                    OR (
                        perfil.rol = 'pizzeria'
                        AND NULLIF(btrim(perfil.sede), '') = OLD.sede
                    )
                )
            )
            OR (
                perfil.rol = 'callcenter'
                AND OLD.tipo = 'reserva'
                AND OLD.estado IN ('pendiente', 'recibido')
            ), FALSE
        ) THEN
            RAISE EXCEPTION 'No tienes permiso para cancelar este pedido o reserva' USING ERRCODE = '42501';
        END IF;

        IF NEW.motivo_cancelacion IS NULL OR NEW.motivo_cancelacion !~ '[^[:space:]]' THEN
            RAISE EXCEPTION 'La observación de cancelación es obligatoria' USING ERRCODE = '23514';
        END IF;

        NEW.cancelado_por := usuario_id;
        NEW.cancelado_por_nombre := NULLIF(btrim(perfil.username), '');
        NEW.ts_cancelado := clock_timestamp();
    ELSE
        IF OLD.estado = 'cancelado' THEN
            NEW.motivo_cancelacion := OLD.motivo_cancelacion;
        END IF;
        NEW.cancelado_por := OLD.cancelado_por;
        NEW.cancelado_por_nombre := OLD.cancelado_por_nombre;
        NEW.ts_cancelado := OLD.ts_cancelado;
    END IF;

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.validar_y_registrar_cancelacion_pedido() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_autor_cancelacion_pedido ON public.pedidos_callcenter;

CREATE TRIGGER trg_autor_cancelacion_pedido
    BEFORE INSERT OR UPDATE ON public.pedidos_callcenter
    FOR EACH ROW
    EXECUTE FUNCTION public.validar_y_registrar_cancelacion_pedido();

COMMIT;
