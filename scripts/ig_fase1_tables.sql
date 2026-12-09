-- ================================================================
-- IG FASE 1 — Tablas de mensajería Instagram
-- ig_contacts, ig_conversations, ig_messages, ig_assignments
-- Idempotente: seguro de ejecutar más de una vez.
-- Ejecutar:
--   docker exec -i supabase-db psql -U postgres -d postgres \
--     < /tmp/ig_fase1_tables.sql
-- ================================================================

BEGIN;

-- ----------------------------------------------------------------
-- Función genérica updated_at (reutilizable por todas las tablas IG)
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------
-- 1. ig_contacts — contacto por cuenta IG
--    igsid: Instagram-Scoped User ID (estable dentro de la app)
--    username/nombre: solo display, se actualizan desde webhook
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ig_contacts (
  id          BIGSERIAL    PRIMARY KEY,
  account_id  BIGINT       NOT NULL REFERENCES channel_accounts(id) ON DELETE CASCADE,
  igsid       TEXT         NOT NULL,
  username    TEXT,
  nombre      TEXT,
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
  UNIQUE (account_id, igsid)
);

CREATE INDEX IF NOT EXISTS idx_ig_contacts_account_id ON ig_contacts (account_id);

DROP TRIGGER IF EXISTS trg_ig_contacts_updated_at ON ig_contacts;
CREATE TRIGGER trg_ig_contacts_updated_at
  BEFORE UPDATE ON ig_contacts
  FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

-- ----------------------------------------------------------------
-- 2. ig_conversations — 1 conversación activa por (account_id, ig_contact_id)
--    status: waiting | assigned | resolved
--    ultimo_mensaje / last_message_at: denormalizados para bandeja
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ig_conversations (
  id               BIGSERIAL    PRIMARY KEY,
  account_id       BIGINT       NOT NULL REFERENCES channel_accounts(id) ON DELETE CASCADE,
  ig_contact_id    BIGINT       NOT NULL REFERENCES ig_contacts(id) ON DELETE CASCADE,
  status           TEXT         NOT NULL DEFAULT 'waiting'
                     CHECK (status IN ('waiting','assigned','resolved')),
  assigned_agent   TEXT,
  ultimo_mensaje   TEXT,
  last_message_at  TIMESTAMPTZ,
  created_at       TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ  NOT NULL DEFAULT now(),
  UNIQUE (account_id, ig_contact_id)
);

CREATE INDEX IF NOT EXISTS idx_ig_conversations_account_id ON ig_conversations (account_id);
CREATE INDEX IF NOT EXISTS idx_ig_conversations_status    ON ig_conversations (status);

DROP TRIGGER IF EXISTS trg_ig_conversations_updated_at ON ig_conversations;
CREATE TRIGGER trg_ig_conversations_updated_at
  BEFORE UPDATE ON ig_conversations
  FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

-- ----------------------------------------------------------------
-- 3. ig_messages — mensajes IG
--    ig_message_id: MID de Meta — UNIQUE para deduplicación
--    direction: inbound (del cliente) | outbound (del asesor)
--    timestamp: epoch segundos (Unix)
--    raw_payload: payload original Meta preservado
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ig_messages (
  id                   BIGSERIAL    PRIMARY KEY,
  ig_conversation_id   BIGINT       NOT NULL REFERENCES ig_conversations(id) ON DELETE CASCADE,
  ig_message_id        TEXT         UNIQUE,
  direction            TEXT         NOT NULL CHECK (direction IN ('inbound','outbound')),
  tipo                 TEXT         NOT NULL DEFAULT 'mensaje',
  texto                TEXT,
  timestamp            BIGINT,
  asesor               TEXT,
  raw_payload          JSONB,
  created_at           TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ig_messages_conv_id   ON ig_messages (ig_conversation_id);
CREATE INDEX IF NOT EXISTS idx_ig_messages_timestamp ON ig_messages (ig_conversation_id, timestamp DESC);

-- ----------------------------------------------------------------
-- 4. ig_assignments — asignaciones IG (espejo de asignaciones_wa)
--    Una fila por (account_id, igsid) — upsert en TOMAR
--    estado: asignado | resuelto
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ig_assignments (
  id          BIGSERIAL    PRIMARY KEY,
  account_id  BIGINT       NOT NULL REFERENCES channel_accounts(id) ON DELETE CASCADE,
  igsid       TEXT         NOT NULL,
  asesor      TEXT         NOT NULL,
  estado      TEXT         NOT NULL DEFAULT 'asignado'
                CHECK (estado IN ('asignado','resuelto')),
  nota        TEXT,
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
  UNIQUE (account_id, igsid)
);

CREATE INDEX IF NOT EXISTS idx_ig_assignments_account_id ON ig_assignments (account_id);
CREATE INDEX IF NOT EXISTS idx_ig_assignments_estado     ON ig_assignments (estado);

DROP TRIGGER IF EXISTS trg_ig_assignments_updated_at ON ig_assignments;
CREATE TRIGGER trg_ig_assignments_updated_at
  BEFORE UPDATE ON ig_assignments
  FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

COMMIT;
