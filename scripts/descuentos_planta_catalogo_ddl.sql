BEGIN;

-- Partir de la tabla inicial, con o sin la migración anterior de creación.
DROP POLICY IF EXISTS descuentos_planta_creacion ON public.descuentos_planta;
ALTER TABLE public.descuentos_planta
    ADD COLUMN IF NOT EXISTS nombre text,
    ADD COLUMN IF NOT EXISTS descripcion text,
    ADD COLUMN id bigint GENERATED ALWAYS AS IDENTITY;

ALTER TABLE public.descuentos_planta DROP CONSTRAINT descuentos_planta_pkey;
ALTER TABLE public.descuentos_planta ADD PRIMARY KEY (id);

UPDATE public.descuentos_planta AS descuento
SET nombre = COALESCE(NULLIF(left(btrim(producto.name), 100), ''), 'Descuento ' || descuento.id)
FROM public.productos AS producto
WHERE producto.id = descuento.producto_id
  AND NULLIF(btrim(descuento.nombre), '') IS NULL;

ALTER TABLE public.descuentos_planta
    ALTER COLUMN nombre SET NOT NULL,
    DROP CONSTRAINT IF EXISTS descuentos_planta_nombre_valido,
    DROP CONSTRAINT IF EXISTS descuentos_planta_descripcion_valida,
    ADD CONSTRAINT descuentos_planta_nombre_valido CHECK (char_length(btrim(nombre)) BETWEEN 1 AND 100),
    ADD CONSTRAINT descuentos_planta_descripcion_valida CHECK (char_length(descripcion) <= 500);

CREATE TABLE public.descuentos_planta_asignaciones (
    producto_id bigint PRIMARY KEY REFERENCES public.productos(id) ON DELETE CASCADE,
    descuento_id bigint NOT NULL REFERENCES public.descuentos_planta(id)
);

INSERT INTO public.descuentos_planta_asignaciones (producto_id, descuento_id)
SELECT producto_id, id FROM public.descuentos_planta;

ALTER TABLE public.descuentos_planta DROP COLUMN producto_id;
GRANT INSERT (nombre, porcentaje, descripcion) ON public.descuentos_planta TO authenticated;

CREATE POLICY descuentos_planta_creacion
    ON public.descuentos_planta FOR INSERT TO authenticated
    WITH CHECK (
        activo AND EXISTS (
            SELECT 1 FROM public.usuarios AS usuario
            WHERE usuario.id = (SELECT auth.uid())
              AND usuario.active
              AND usuario.rol IN ('admin', 'planta-admin')
        )
    );

ALTER TABLE public.descuentos_planta_asignaciones ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.descuentos_planta_asignaciones FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.descuentos_planta_asignaciones TO authenticated;

CREATE POLICY descuentos_planta_asignacion_admin
    ON public.descuentos_planta_asignaciones FOR ALL TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.usuarios AS usuario
            WHERE usuario.id = (SELECT auth.uid())
              AND usuario.active
              AND usuario.rol IN ('admin', 'planta-admin')
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.usuarios AS usuario
            WHERE usuario.id = (SELECT auth.uid())
              AND usuario.active
              AND usuario.rol IN ('admin', 'planta-admin')
        )
        AND EXISTS (
            SELECT 1 FROM public.productos AS producto
            WHERE producto.id = descuentos_planta_asignaciones.producto_id
              AND producto.active IS DISTINCT FROM false
        )
        AND EXISTS (
            SELECT 1 FROM public.descuentos_planta AS descuento
            WHERE descuento.id = descuentos_planta_asignaciones.descuento_id
              AND descuento.activo
        )
    );

COMMIT;
