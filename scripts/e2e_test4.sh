#!/bin/bash
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/usr/local/nvm/versions/node/$(ls /usr/local/nvm/versions/node/ 2>/dev/null | tail -1)/bin"
# Buscar pm2 y nvm
PM2=$(which pm2 2>/dev/null || ls /usr/local/nvm/versions/node/*/bin/pm2 2>/dev/null | head -1 || ls ~/.nvm/versions/node/*/bin/pm2 2>/dev/null | head -1)
NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
[ -s "$NVM_DIR/nvm.sh" ] && source "$NVM_DIR/nvm.sh"
PM2=$(which pm2 2>/dev/null)

DOCKER=$(which docker 2>/dev/null)
if [ -z "$DOCKER" ]; then
  DOCKER="/usr/bin/docker"
fi

psql_q() {
  $DOCKER exec supabase-db psql -U postgres -d postgres -t -A -c "$1" 2>&1
}

echo "pm2: $PM2 | docker: $DOCKER"

echo '══════════════════════════════════════════════════'
echo ' TEST 4 — Crash recovery'
echo '══════════════════════════════════════════════════'

echo ''
echo '--- Estado actual row 4 ---'
psql_q "SELECT id, outbox_status, pre_send_msg_id, wa_msg_id FROM wa_outbox WHERE id=4;"

PRE_BEFORE=$(psql_q "SELECT pre_send_msg_id FROM wa_outbox WHERE id=4;")
echo "pre_send_msg_id ANTES: $PRE_BEFORE"

echo ''
echo '--- Forzar sending + wa_msg_id=NULL (simular crash mid-drain) ---'
psql_q "UPDATE wa_outbox SET outbox_status='sending', wa_msg_id=NULL WHERE id=4;"
psql_q "SELECT id, outbox_status, pre_send_msg_id, wa_msg_id FROM wa_outbox WHERE id=4;"

echo ''
echo '--- Reiniciar backend ---'
$PM2 restart backend --update-env 2>&1 | tail -5

echo ''
echo '--- Esperando sesiones reconecten + drain (25s) ---'
sleep 25

echo ''
echo '--- Estado post-restart row 4 ---'
psql_q "SELECT id, outbox_status, pre_send_msg_id, wa_msg_id, intentos, delivery_uncertain FROM wa_outbox WHERE id=4;"

PRE_AFTER=$(psql_q "SELECT pre_send_msg_id FROM wa_outbox WHERE id=4;")
POST_STATUS=$(psql_q "SELECT outbox_status FROM wa_outbox WHERE id=4;")
POST_UNCERT=$(psql_q "SELECT delivery_uncertain FROM wa_outbox WHERE id=4;")

echo ""
echo "pre_send_msg_id ANTES:  $PRE_BEFORE"
echo "pre_send_msg_id DESPUES: $PRE_AFTER"
echo "outbox_status:          $POST_STATUS"
echo "delivery_uncertain:     $POST_UNCERT"

if [ "$PRE_BEFORE" = "$PRE_AFTER" ]; then
  echo "OK: mismo pre_send_msg_id reutilizado — no se genero nuevo ID"
else
  echo "FAIL: pre_send_msg_id cambio"
fi

echo ''
echo '--- Logs OUTBOX post-restart ---'
grep -E 'OUTBOX_DRAIN|OUTBOX_SENT|OUTBOX_ERROR|esRecovery' "$HOME/.pm2/logs/backend-out.log" 2>/dev/null | tail -10

echo '══════════════════════════════════════════════════'
echo ' TEST 4 COMPLETADO'
echo '══════════════════════════════════════════════════'
