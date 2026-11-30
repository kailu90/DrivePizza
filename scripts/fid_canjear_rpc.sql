-- ============================================================
-- Drive Pizza — Fidelización: RPC de canje de premios
-- Ejecutar en: Supabase SQL Editor (https://db.everest-central.com)
--
-- Todo ocurre en una sola transacción:
--   1. Verifica cliente autenticado
--   2. Verifica premio activo y stock
--   3. Verifica puntos suficientes
--   4. Crea fid_redempciones (código único)
--   5. Crea fid_movimientos (redención negativa)
--   6. Descuenta puntos_saldo y recalcula nivel en clientes
--   7. Reduce stock si aplica
-- ============================================================

CREATE OR REPLACE FUNCTION fid_canjear_premio(p_premio_id integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fid$
DECLARE
  v_cliente_id   uuid;
  v_saldo        integer;
  v_premio       fid_premios%ROWTYPE;
  v_nuevo_saldo  integer;
  v_codigo       text;
BEGIN
  -- ── 1. Cliente autenticado ──────────────────────────────────
  SELECT id, puntos_saldo
    INTO v_cliente_id, v_saldo
    FROM clientes
   WHERE auth_uid = auth.uid()
   LIMIT 1;

  IF v_cliente_id IS NULL THEN
    RAISE EXCEPTION 'No se encontró el cliente autenticado'
      USING ERRCODE = 'P0001';
  END IF;

  -- ── 2. Premio activo ────────────────────────────────────────
  SELECT * INTO v_premio
    FROM fid_premios
   WHERE id = p_premio_id AND activo = true;

  IF v_premio.id IS NULL THEN
    RAISE EXCEPTION 'El premio no existe o no está disponible'
      USING ERRCODE = 'P0002';
  END IF;

  -- ── 3. Stock ────────────────────────────────────────────────
  IF v_premio.stock IS NOT NULL AND v_premio.stock <= 0 THEN
    RAISE EXCEPTION 'El premio ya no tiene stock disponible'
      USING ERRCODE = 'P0003';
  END IF;

  -- ── 4. Puntos suficientes ───────────────────────────────────
  IF v_saldo < v_premio.puntos_requeridos THEN
    RAISE EXCEPTION 'Puntos insuficientes. Tienes % pts y necesitas %',
      v_saldo, v_premio.puntos_requeridos
      USING ERRCODE = 'P0004';
  END IF;

  -- ── 5. Código único ─────────────────────────────────────────
  v_codigo := upper(substring(replace(gen_random_uuid()::text, '-', ''), 1, 8));

  -- ── 6. Crear redención ──────────────────────────────────────
  INSERT INTO fid_redempciones (
    cliente_id, premio_id, puntos_usados, codigo, estado, expira_at
  ) VALUES (
    v_cliente_id,
    p_premio_id,
    v_premio.puntos_requeridos,
    v_codigo,
    'activo',
    now() + interval '90 days'
  );

  -- ── 7. Movimiento de redención (negativo) ───────────────────
  INSERT INTO fid_movimientos (
    cliente_id, tipo, puntos, descripcion, estado
  ) VALUES (
    v_cliente_id,
    'redencion',
    -v_premio.puntos_requeridos,
    'Canje: ' || v_premio.nombre,
    'confirmado'
  );

  -- ── 8. Descontar puntos y recalcular nivel ──────────────────
  v_nuevo_saldo := v_saldo - v_premio.puntos_requeridos;

  UPDATE clientes
     SET puntos_saldo = v_nuevo_saldo,
         nivel = CASE
           WHEN v_nuevo_saldo >= 5000 THEN 'platino'
           WHEN v_nuevo_saldo >= 2000 THEN 'oro'
           WHEN v_nuevo_saldo >= 500  THEN 'plata'
           ELSE 'bronce'
         END
   WHERE id = v_cliente_id;

  -- ── 9. Reducir stock si aplica ──────────────────────────────
  IF v_premio.stock IS NOT NULL THEN
    UPDATE fid_premios SET stock = stock - 1 WHERE id = p_premio_id;
  END IF;

  RETURN jsonb_build_object(
    'codigo',      v_codigo,
    'premio',      v_premio.nombre,
    'puntos_usados', v_premio.puntos_requeridos,
    'nuevo_saldo', v_nuevo_saldo
  );
END;
$fid$;

-- Solo el usuario dueño puede llamar esta función
REVOKE ALL ON FUNCTION fid_canjear_premio(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION fid_canjear_premio(integer) TO authenticated;

-- Verificación
SELECT routine_name, routine_type
FROM information_schema.routines
WHERE routine_schema = 'public'
  AND routine_name = 'fid_canjear_premio';
