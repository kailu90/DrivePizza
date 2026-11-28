-- Heatmap hora x dia de semana para Metricas CallCenter
-- Ejecutar en Supabase SQL editor
--
-- dow:  0=Dom, 1=Lun, 2=Mar, 3=Mie, 4=Jue, 5=Vie, 6=Sab
-- hora: 0-23 (hora Colombia UTC-5 / America/Bogota)
-- Incluye todos los estados (cancelados incluidos) para medir trafico real.

CREATE OR REPLACE FUNCTION metricas_cc_heatmap(
    p_fecha_ini timestamptz,
    p_fecha_fin timestamptz,
    p_sede      text DEFAULT NULL
)
RETURNS TABLE(dow int, hora int, pedidos bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
    SELECT
        EXTRACT(DOW  FROM fecha AT TIME ZONE 'America/Bogota')::int AS dow,
        EXTRACT(HOUR FROM fecha AT TIME ZONE 'America/Bogota')::int AS hora,
        COUNT(*)::bigint                                             AS pedidos
    FROM pedidos_callcenter
    WHERE fecha >= p_fecha_ini
      AND fecha <  p_fecha_fin
      AND (p_sede IS NULL OR sede = p_sede)
    GROUP BY 1, 2
    ORDER BY 1, 2;
$$;
