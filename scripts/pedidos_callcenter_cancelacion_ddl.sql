BEGIN;

ALTER TABLE public.pedidos_callcenter
    ADD COLUMN IF NOT EXISTS cancelado_por uuid,
    ADD COLUMN IF NOT EXISTS cancelado_por_nombre text,
    ADD COLUMN IF NOT EXISTS ts_cancelado timestamptz;

CREATE OR REPLACE FUNCTION public.registrar_autor_cancelacion_pedido()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        NEW.cancelado_por := NULL;
        NEW.cancelado_por_nombre := NULL;
        NEW.ts_cancelado := NULL;
    ELSIF OLD.estado = 'cancelado' AND NEW.estado IS DISTINCT FROM OLD.estado THEN
        -- Una confirmación de impresión o un avance tardío no reabre el pedido.
        RETURN NULL;
    ELSIF NEW.estado = 'cancelado' AND OLD.estado IS DISTINCT FROM NEW.estado THEN
        IF NEW.motivo_cancelacion IS NULL OR NEW.motivo_cancelacion !~ '[^[:space:]]' THEN
            RAISE EXCEPTION 'La observación de cancelación es obligatoria' USING ERRCODE = '23514';
        END IF;

        NEW.cancelado_por := auth.uid();
        NEW.ts_cancelado := clock_timestamp();

        SELECT NULLIF(btrim(u.username), '')
          INTO NEW.cancelado_por_nombre
          FROM public.usuarios AS u
         WHERE u.id = NEW.cancelado_por;
    ELSE
        NEW.cancelado_por := OLD.cancelado_por;
        NEW.cancelado_por_nombre := OLD.cancelado_por_nombre;
        NEW.ts_cancelado := OLD.ts_cancelado;
    END IF;

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.registrar_autor_cancelacion_pedido() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_autor_cancelacion_pedido ON public.pedidos_callcenter;

CREATE TRIGGER trg_autor_cancelacion_pedido
    BEFORE INSERT OR UPDATE ON public.pedidos_callcenter
    FOR EACH ROW
    EXECUTE FUNCTION public.registrar_autor_cancelacion_pedido();

COMMIT;
