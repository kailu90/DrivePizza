-- ============================================================
-- Drive Pizza Platform — Trigger v2
-- Dispara en 'despachado' Y 'entregado' (estado final real de operación)
-- El UNIQUE(pedido_id, tipo) garantiza que un pedido nunca acumule dos veces
-- aunque pase por los dos estados.
-- Ejecutar en: Supabase SQL Editor (https://db.everest-central.com)
-- ============================================================

CREATE OR REPLACE FUNCTION dp_acumular_puntos_pedido()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cliente_id  uuid;
  v_config_rate integer;
  v_puntos      integer;
  v_rows        integer;
BEGIN
  -- Solo cuando el estado cambia A 'despachado' o A 'entregado'
  IF NEW.estado NOT IN ('despachado', 'entregado') THEN
    RETURN NEW;
  END IF;
  IF OLD.estado = NEW.estado THEN
    RETURN NEW;
  END IF;

  -- Ignorar reservas y talleres
  IF COALESCE(NEW.tipo, '') IN ('reserva', 'reserva_pizzeritos', 'taller_pizzeritos') THEN
    RETURN NEW;
  END IF;

  IF NEW.telefono IS NULL OR COALESCE(NEW.total, 0) <= 0 THEN
    RETURN NEW;
  END IF;

  -- Buscar cliente por teléfono
  SELECT id INTO v_cliente_id
  FROM clientes
  WHERE telefono = right(regexp_replace(NEW.telefono, '\D', '', 'g'), 10)
  LIMIT 1;

  IF v_cliente_id IS NULL THEN
    RETURN NEW;
  END IF;

  -- Tasa: sede específica primero, luego global
  SELECT pesos_por_punto INTO v_config_rate
  FROM fid_config
  WHERE activo = true AND (sede = NEW.sede OR sede IS NULL)
  ORDER BY sede NULLS LAST
  LIMIT 1;

  IF v_config_rate IS NULL OR v_config_rate <= 0 THEN
    RETURN NEW;
  END IF;

  v_puntos := floor(NEW.total::numeric / v_config_rate);

  IF v_puntos <= 0 THEN
    RETURN NEW;
  END IF;

  -- Idempotente: si ya existe movimiento de acumulacion para este pedido, no hace nada
  INSERT INTO fid_movimientos (
    cliente_id, pedido_id, tipo, puntos, descripcion, canal, sede, estado
  ) VALUES (
    v_cliente_id,
    NEW.n_pedido::text,
    'acumulacion',
    v_puntos,
    'Pedido #' || NEW.n_pedido,
    lower(COALESCE(NEW.canal, 'web')),
    NEW.sede,
    'confirmado'
  )
  ON CONFLICT (pedido_id, tipo) WHERE pedido_id IS NOT NULL
  DO NOTHING;

  GET DIAGNOSTICS v_rows = ROW_COUNT;

  -- Actualizar saldo y nivel solo si el movimiento fue nuevo
  IF v_rows > 0 THEN
    UPDATE clientes
    SET
      puntos_saldo = puntos_saldo + v_puntos,
      nivel = CASE
        WHEN puntos_saldo + v_puntos >= 5000 THEN 'platino'
        WHEN puntos_saldo + v_puntos >= 2000 THEN 'oro'
        WHEN puntos_saldo + v_puntos >= 500  THEN 'plata'
        ELSE 'bronce'
      END
    WHERE id = v_cliente_id;
  END IF;

  RETURN NEW;
END;
$$;

-- Recrear el trigger apuntando a la función actualizada
DROP TRIGGER IF EXISTS trg_dp_acumular_puntos ON pedidos_callcenter;
CREATE TRIGGER trg_dp_acumular_puntos
  AFTER UPDATE OF estado ON pedidos_callcenter
  FOR EACH ROW
  EXECUTE FUNCTION dp_acumular_puntos_pedido();

-- Verificación
SELECT trigger_name, event_manipulation, action_timing
FROM information_schema.triggers
WHERE event_object_table = 'pedidos_callcenter'
  AND trigger_name = 'trg_dp_acumular_puntos';
