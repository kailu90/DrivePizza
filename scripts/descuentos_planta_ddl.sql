BEGIN;

CREATE TABLE public.descuentos_planta (
    producto_id bigint PRIMARY KEY REFERENCES public.productos(id) ON DELETE CASCADE,
    porcentaje numeric(5, 2) NOT NULL CHECK (porcentaje > 0 AND porcentaje <= 100),
    activo boolean NOT NULL DEFAULT true
);

ALTER TABLE public.descuentos_planta ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.descuentos_planta FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.descuentos_planta TO authenticated;

CREATE POLICY descuentos_planta_lectura_activos
    ON public.descuentos_planta FOR SELECT TO authenticated
    USING (
        activo AND EXISTS (
            SELECT 1
            FROM public.usuarios AS usuario
            WHERE usuario.id = (SELECT auth.uid())
              AND usuario.active
              AND usuario.rol IN ('admin', 'planta-admin', 'planta')
        )
    );

COMMIT;
