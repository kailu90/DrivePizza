-- ============================================================
-- Drive Pizza Platform — Fase 1: Schema de Puntos
-- Ejecutar en: Supabase SQL Editor (https://db.everest-central.com)
-- Fecha: 2026-11-29
-- ============================================================

-- ── 1. Columnas nuevas en clientes ───────────────────────────
ALTER TABLE clientes
  ADD COLUMN IF NOT EXISTS puntos_saldo integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS nivel        text    NOT NULL DEFAULT 'bronce'
    CONSTRAINT clientes_nivel_check CHECK (nivel IN ('bronce','plata','oro','platino'));


-- ── 2. Configuración del programa de puntos ──────────────────
-- sede = NULL → regla global; sede = 'cabecera' → regla específica
CREATE TABLE IF NOT EXISTS fid_config (
  id                  serial      PRIMARY KEY,
  sede                text,
  pesos_por_punto     integer     NOT NULL DEFAULT 1000,  -- cada $1.000 = 1 punto
  puntos_expiran_dias integer     NOT NULL DEFAULT 365,
  activo              boolean     NOT NULL DEFAULT true,
  updated_at          timestamptz NOT NULL DEFAULT now()
);

-- Solo una regla global (NULL) y una por sede
CREATE UNIQUE INDEX IF NOT EXISTS idx_fid_config_global
  ON fid_config ((1)) WHERE sede IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_fid_config_sede
  ON fid_config (sede)  WHERE sede IS NOT NULL;

-- Insertar regla global por defecto (si no existe)
INSERT INTO fid_config (sede, pesos_por_punto, puntos_expiran_dias)
SELECT NULL, 1000, 365
WHERE NOT EXISTS (SELECT 1 FROM fid_config WHERE sede IS NULL);


-- ── 3. Movimientos de puntos por cliente ─────────────────────
CREATE TABLE IF NOT EXISTS fid_movimientos (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id  uuid        NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
  pedido_id   text,                      -- nPedido; NULL para ajustes/bonos/expiración
  tipo        text        NOT NULL
    CHECK (tipo IN ('acumulacion','redencion','expiracion','ajuste','bono')),
  puntos      integer     NOT NULL,      -- positivo = ganados; negativo = usados/expirados
  descripcion text,
  canal       text        CHECK (canal IN ('web','whatsapp','ivr')),
  sede        text,
  estado      text        NOT NULL DEFAULT 'pendiente'
    CHECK (estado IN ('pendiente','confirmado','anulado')),
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Idempotencia: un solo movimiento de acumulación/redencion por pedido
CREATE UNIQUE INDEX IF NOT EXISTS idx_puntos_mov_pedido_tipo
  ON fid_movimientos (pedido_id, tipo)
  WHERE pedido_id IS NOT NULL;

-- Consultas de historial por cliente
CREATE INDEX IF NOT EXISTS idx_puntos_mov_cliente
  ON fid_movimientos (cliente_id, created_at DESC);


-- ── 4. Catálogo de premios canjeables ────────────────────────
CREATE TABLE IF NOT EXISTS fid_premios (
  id                serial      PRIMARY KEY,
  nombre            text        NOT NULL,
  descripcion       text,
  puntos_requeridos integer     NOT NULL,
  tipo              text        NOT NULL
    CHECK (tipo IN ('descuento','producto_gratis','envio_gratis','experiencia')),
  valor_descuento   integer,             -- para tipo='descuento', en pesos COP
  producto_id       text,               -- para tipo='producto_gratis'
  stock             integer,            -- NULL = ilimitado
  activo            boolean     NOT NULL DEFAULT true,
  imagen_url        text,
  created_at        timestamptz NOT NULL DEFAULT now()
);


-- ── 5. Redenciones de premios ────────────────────────────────
CREATE TABLE IF NOT EXISTS fid_redempciones (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id    uuid        NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
  premio_id     integer     NOT NULL REFERENCES fid_premios(id),
  puntos_usados integer     NOT NULL,
  -- Código corto único que el cliente presenta en checkout (ej: "A3F9B2C1")
  codigo        text        NOT NULL UNIQUE
                            DEFAULT upper(substring(replace(gen_random_uuid()::text,'-',''), 1, 8)),
  estado        text        NOT NULL DEFAULT 'activo'
    CHECK (estado IN ('activo','usado','expirado','anulado')),
  pedido_id     text,                   -- pedido donde se canjeó
  expira_at     timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fid_redempciones_cliente
  ON fid_redempciones (cliente_id, estado);

-- Búsqueda rápida de código activo en validación de checkout
CREATE INDEX IF NOT EXISTS idx_fid_redempciones_codigo_activo
  ON fid_redempciones (codigo) WHERE estado = 'activo';


-- ── 6. Cupones de descuento ───────────────────────────────────
CREATE TABLE IF NOT EXISTS fid_cupones (
  id             serial      PRIMARY KEY,
  codigo         text        NOT NULL UNIQUE,
  tipo           text        NOT NULL
    CHECK (tipo IN ('porcentaje','monto_fijo','envio_gratis','producto_gratis')),
  valor          integer,               -- % o pesos según tipo
  min_pedido     integer     NOT NULL DEFAULT 0,
  usos_max       integer,               -- NULL = ilimitado
  usos_actuales  integer     NOT NULL DEFAULT 0,
  cliente_id     uuid        REFERENCES clientes(id),  -- NULL = para todos
  sede           text,                                 -- NULL = todas las sedes
  activo         boolean     NOT NULL DEFAULT true,
  expira_at      timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fid_cupones_codigo_activo
  ON fid_cupones (codigo) WHERE activo = true;


-- ── 7. RLS ───────────────────────────────────────────────────

-- fid_movimientos — solo el cliente dueño puede leer sus movimientos
ALTER TABLE fid_movimientos ENABLE ROW LEVEL SECURITY;
CREATE POLICY "pm_own_select" ON fid_movimientos
  FOR SELECT TO authenticated
  USING (cliente_id = (SELECT id FROM clientes WHERE auth_uid = auth.uid() LIMIT 1));

-- fid_premios — lectura pública de activos (anon y authenticated)
ALTER TABLE fid_premios ENABLE ROW LEVEL SECURITY;
CREATE POLICY "pc_public_select" ON fid_premios
  FOR SELECT TO anon, authenticated
  USING (activo = true);

-- fid_redempciones — solo el cliente dueño puede leer las suyas
ALTER TABLE fid_redempciones ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rd_own_select" ON fid_redempciones
  FOR SELECT TO authenticated
  USING (cliente_id = (SELECT id FROM clientes WHERE auth_uid = auth.uid() LIMIT 1));

-- fid_cupones — lectura pública de activos (validar código en checkout sin login)
ALTER TABLE fid_cupones ENABLE ROW LEVEL SECURITY;
CREATE POLICY "cup_public_select" ON fid_cupones
  FOR SELECT TO anon, authenticated
  USING (activo = true);


-- ── 8. Verificación final ─────────────────────────────────────
SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN (
    'fid_config', 'fid_movimientos',
    'fid_premios', 'fid_redempciones', 'fid_cupones'
  )
ORDER BY table_name;

SELECT column_name, data_type, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'clientes'
  AND column_name IN ('puntos_saldo', 'nivel')
ORDER BY column_name;
