-- ============================================================
-- Drive Pizza Platform — Backfill de puntos históricos
-- Procesa pedidos en estado 'despachado' o 'entregado' de los
-- últimos 6 meses y asigna puntos a los clientes con cuenta web.
--
-- SEGURO: no modifica ningún campo de pedidos_callcenter.
-- IDEMPOTENTE: se puede ejecutar varias veces sin duplicar puntos.
--
-- Ejecutar en: Supabase SQL Editor (https://db.everest-central.com)
-- ============================================================

DO $$
DECLARE
  v_insertados integer := 0;
  v_clientes   integer := 0;
  v_desde      date    := current_date - interval '6 months';
BEGIN

  RAISE NOTICE 'Backfill desde: %', v_desde;

  -- ── Paso 1: insertar movimientos para pedidos sin movimiento previo ──
  WITH pedidos AS (
    SELECT
      p.n_pedido::text          AS pedido_id,
      p.total,
      p.sede,
      p.canal,
      right(regexp_replace(p.telefono, '\D', '', 'g'), 10) AS tel_norm
    FROM pedidos_callcenter p
    WHERE p.estado IN ('despachado', 'entregado')
      AND COALESCE(p.tipo, '') NOT IN ('reserva', 'reserva_pizzeritos', 'taller_pizzeritos')
      AND COALESCE(p.total, 0) > 0
      AND p.telefono IS NOT NULL
      AND p.fecha >= v_desde
      -- Solo pedidos sin movimiento de acumulacion ya registrado
      AND NOT EXISTS (
        SELECT 1 FROM fid_movimientos pm
        WHERE pm.pedido_id = p.n_pedido::text
          AND pm.tipo = 'acumulacion'
      )
  ),
  con_cliente AS (
    SELECT
      p.pedido_id,
      p.total,
      p.sede,
      p.canal,
      c.id AS cliente_id,
      pc.pesos_por_punto
    FROM pedidos p
    JOIN clientes c ON c.telefono = p.tel_norm
    JOIN LATERAL (
      SELECT pesos_por_punto FROM fid_config
      WHERE activo = true AND (sede = p.sede OR sede IS NULL)
      ORDER BY sede NULLS LAST
      LIMIT 1
    ) pc ON true
    WHERE floor(p.total::numeric / pc.pesos_por_punto) >= 1
  ),
  insertados AS (
    INSERT INTO fid_movimientos (
      cliente_id, pedido_id, tipo, puntos, descripcion, canal, sede, estado
    )
    SELECT
      cliente_id,
      pedido_id,
      'acumulacion',
      floor(total::numeric / pesos_por_punto)::integer,
      'Pedido #' || pedido_id || ' (backfill)',
      lower(COALESCE(canal, 'web')),
      sede,
      'confirmado'
    FROM con_cliente
    ON CONFLICT (pedido_id, tipo) WHERE pedido_id IS NOT NULL
    DO NOTHING
    RETURNING cliente_id, puntos
  )
  SELECT count(*) INTO v_insertados FROM insertados;

  RAISE NOTICE 'Movimientos insertados: %', v_insertados;

  -- ── Paso 2: recalcular puntos_saldo desde cero para clientes afectados ──
  -- Suma todos los movimientos confirmados (más seguro que sumar incrementalmente)
  UPDATE clientes c
  SET
    puntos_saldo = sub.total_puntos,
    nivel = CASE
      WHEN sub.total_puntos >= 5000 THEN 'platino'
      WHEN sub.total_puntos >= 2000 THEN 'oro'
      WHEN sub.total_puntos >= 500  THEN 'plata'
      ELSE 'bronce'
    END
  FROM (
    SELECT cliente_id, COALESCE(SUM(puntos), 0) AS total_puntos
    FROM fid_movimientos
    WHERE estado = 'confirmado'
    GROUP BY cliente_id
  ) sub
  WHERE c.id = sub.cliente_id;

  GET DIAGNOSTICS v_clientes = ROW_COUNT;

  RAISE NOTICE 'Clientes actualizados: %', v_clientes;
  RAISE NOTICE '-------------------------------';
  RAISE NOTICE 'Backfill completo. % movimientos / % clientes', v_insertados, v_clientes;

END $$;


-- ── Resumen post-backfill ─────────────────────────────────────
-- Top 10 clientes con más puntos acumulados
SELECT
  c.nombre,
  c.telefono,
  c.puntos_saldo,
  c.nivel,
  count(pm.id) AS pedidos_con_puntos
FROM clientes c
JOIN fid_movimientos pm ON pm.cliente_id = c.id AND pm.tipo = 'acumulacion'
GROUP BY c.id, c.nombre, c.telefono, c.puntos_saldo, c.nivel
ORDER BY c.puntos_saldo DESC
LIMIT 10;
