-- ============================================================
--  Drive Pizza — Push Notifications: tabla de suscripciones
--  Ejecutar en Supabase SQL Editor (schema: public)
-- ============================================================

CREATE TABLE IF NOT EXISTS fid_push_subscriptions (
    user_id      uuid         PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    subscription jsonb        NOT NULL,
    created_at   timestamptz  NOT NULL DEFAULT now(),
    updated_at   timestamptz  NOT NULL DEFAULT now()
);

-- RLS desactivado (igual que el resto de tablas fid_*)
ALTER TABLE fid_push_subscriptions DISABLE ROW LEVEL SECURITY;

-- Índice para lookups rápidos (ya es PK pero lo explicitamos)
CREATE INDEX IF NOT EXISTS idx_fid_push_subs_user ON fid_push_subscriptions(user_id);
