import {
  makeWASocket,
  Browsers,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  extractMessageContent,
  downloadMediaMessage,
  makeCacheableSignalKeyStore,
  generateMessageIDV2,
} from '@whiskeysockets/baileys'
import QRCode from 'qrcode'
import path from 'path'
import { fileURLToPath } from 'url'
import { mkdirSync, rmSync, writeFileSync, readFileSync, unlinkSync } from 'fs'
import { randomUUID } from 'crypto'
import { spawn } from 'child_process'
import { supabase } from '../../config/supabase.js'
import { redis } from '../../config/redis.js'
import { normalizarTelefono } from './wa-utils.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const SESSIONS_DIR = path.join(__dirname, '../../../../sessions')

mkdirSync(SESSIONS_DIR, { recursive: true })

const logger = {
  level: 'silent',
  trace: () => {}, debug: () => {}, info: () => {},
  warn:  () => {}, error: () => {}, fatal: () => {},
  child: function() { return this },
}

// ── Helpers JID ────────────────────────────────────────────────────────────
function _jidValido(jid) {
  if (!jid) return false
  // Whitelist: solo chats 1:1 (@s.whatsapp.net) y linked-device IDs (@lid)
  const suffix = jid.split('@')[1] || ''
  return suffix === 's.whatsapp.net' || suffix === 'lid'
}

function _phoneDesdeJid(jid) {
  // @s.whatsapp.net → número normal
  // @lid            → nuevo formato WA, el número antes del @ sigue siendo válido
  return jid.replace(/@s\.whatsapp\.net$/, '').replace(/@lid$/, '')
}

// Map: numero → { socket, status, qr, sede, contactos }
const sesiones = new Map()
const _sentMsgIds = new Set()
const _pendingAcks  = new Map() // msgId → timer watchdog
const _pendingLidResolutions = new Map() // lid → [resolveFn, ...]
const _pendingMsgToPhone = new Map() // msgId → teléfono real (para detectar lid en eco)
// RC-1: ACK que llega antes de que exista la fila en DB.
// applyMsgStatus bufferiza aquí; _guardarMensaje lo consume al insertar.
// TTL 30s para limpiar entries huérfanas (mensajes que nunca se guardaron).
const _earlyAcks = new Map() // msgId → { numero, status, sinAck, _ts }
const _cooldowns          = new Map()   // numero → timestamp hasta el que está en cooldown post-401
const _msgQueues          = new Map()   // '{numero}:{phone}' → Promise activa; ausente = sin cola
// Gap mínimo entre mensajes consecutivos al mismo contacto/sesión.
// Aumentar si WA empieza a limitar; reducir para más velocidad.
const _MSG_GAP_MS = parseInt(process.env.WA_MSG_GAP_MS ?? '500', 10)
const _reconnectAttempts  = new Map()   // numero → intentos acumulados (persiste entre reconexiones)
const _badSessionAttempts = new Map()   // numero → intentos consecutivos de badSession (500)
const _zombie503Attempts  = new Map()   // numero → intentos consecutivos de zombie al cierre (503 o 428 con recv=0+sent=0)
const _zombieAliveAttempts = new Map()  // numero → intentos consecutivos de zombie_alive_check — NO resetea en CONN_OPEN, solo cuando recv>0

// ── Session-level degradation tracking ───────────────────────────────────────
// Detecta "zombie sessions": socket OPEN y heartbeats OK pero sin recibir mensajes.
// La evaluación combina: historial de badSessions + msgRecv=0 + decrypt failures.
// NO actúa solo sobre msgRecv=0 — requiere evidencia combinada para evitar falsos positivos.
// HIPÓTESIS de causa (no confirmada, pendiente de observar recurrencia):
//   el evento badSession "Stream Errored (ack)" podría disrumpir buffers Signal en memoria;
//   Baileys reconnecta el WS pero podría no renegociar sesiones Signal → MessageCounterError.
//   Hipótesis alternativas: WA throttling silencioso, prekey exhaustion, estado inconsistente.
const _badSessionHistory  = new Map()  // numero → [{ ts, msgRecv, msgSent }]

// ── Recovery pending tracking ─────────────────────────────────────────────────
// Rastrea recoveries activos (manuales o proactivos) para medir TTF.
// Dos fases conceptuales:
//   socketRecovered  → nuevo OPEN recibido (marcado en connection==='open')
//   trafficConfirmed → primer mensaje entrante posterior (TTF real)
// El entry expira automáticamente a los PROACTIVE_ROTATION_PENDING_TTL_MS.
// Esto evita bloquear rotaciones en períodos sin tráfico (ej. madrugada).
const _recoveryPending              = new Map()  // numero → { startedAt, snapshot, openAt, isProactive, socketRecoveredAt? }
const PROACTIVE_ROTATION_PENDING_TTL_MS = 45 * 60_000  // TTL: 45 min — si no llega tráfico, liberar ciclo
const OUTBOX_MAX_INTENTOS               = 3             // reintentos máximos por item antes de marcar failed
const SESSION_DEGRADED_BAD_MIN   = 2           // mín. badSessions con recv=0 en ventana
const SESSION_DEGRADED_WINDOW_MS = 2 * 60 * 60_000  // ventana de observación: 2h
const SESSION_DEGRADED_CHECK_MS  = 10 * 60_000 // primer check post-OPEN: 10 min
const SESSION_DEGRADED_MIN_UP_MS = 8 * 60_000  // uptime mínimo antes de evaluar

// ── Rotación preventiva de socket — ventanas por sesión ───────────────────────
// badSession natural: ~50min exactos para la mayoría de sesiones.
// Cada sesión tiene ventana propia {min, max} en ms desde OPEN.
// Fallback a 42–46min si un número activo no tiene entrada en el mapa.
// Sesiones comentadas = preparadas pero NO activas hasta validar ciclo de retry.
const PROACTIVE_ROTATION_DEFAULT_MIN_MS = 42 * 60_000   // fallback
const PROACTIVE_ROTATION_DEFAULT_MAX_MS = 46 * 60_000   // fallback
const PROACTIVE_ROTATION_CONFIG = new Map([
  // ── Activas ──────────────────────────────────────────────────────────────────
  ['573023566057', { min: 42 * 60_000, max: 46 * 60_000 }],  // Megamall    — validado 2026-09-30
  ['573208619277', { min: 42 * 60_000, max: 46 * 60_000 }],  // Cabecera    — validado 2026-09-30
  ['573161111803', { min: 40 * 60_000, max: 42 * 60_000 }],  // Acrópolis   — badSession ~50min
  ['573113220209', { min: 41 * 60_000, max: 43 * 60_000 }],  // CC Nuestro  — badSession ~50min
  ['573161111845', { min: 42 * 60_000, max: 44 * 60_000 }],  // Piedecuesta — badSession ~50min
  ['573115941215', { min: 44 * 60_000, max: 46 * 60_000 }],  // Prado       — ciclo variable
  ['573147513040', { min: 46 * 60_000, max: 48 * 60_000 }],  // Único       — badSession ~117min
  ['573213714622', { min: 46 * 60_000, max: 48 * 60_000 }],  // Cañaveral   — badSession ~84min
])
const PROACTIVE_ROTATION_RETRY_MIN_MS = 30_000          // retry si ocupado: mín 30s
const PROACTIVE_ROTATION_RETRY_MAX_MS = 60_000          // retry si ocupado: máx 60s

// ── Signal per-peer health tracking ──────────────────────────────────────────
// Detecta fallos de descifrado por contacto (Bad MAC / MessageCounterError)
// y ejecuta recovery quirúrgico sin tocar auth ni otras sesiones.
//
// Fuente de evidencia:
//   messages.upsert con msg.message === null → fallo de descifrado confirmado por Baileys.
//   Solo se actúa tras SIGNAL_DEGRADE_THRESHOLD fallos en SIGNAL_DEGRADE_WINDOW_MS.
//
// Recovery: keyStore.set({ sessions: { [jid]: null } }) borra solo la sesión Signal
// de ese peer. El siguiente mensaje activa un nuevo PreKeyMessage (renegociación automática).
// Cooldown de 15 min entre intentos para evitar reset loops.
const _signalPeerErrors = new Map()  // numero → Map(jid → estado)

const SIGNAL_DEGRADE_THRESHOLD   = 3            // fallos confirmados en ventana → degraded
const SIGNAL_DEGRADE_WINDOW_MS   = 5 * 60_000   // ventana: 5 min
const SIGNAL_RESET_COOLDOWN_MS   = 15 * 60_000  // cooldown entre resets por peer
const SIGNAL_RESET_CONFIRM_MS    = 3 * 60_000   // tiempo para confirmar RECOVERED

function _signalPeer(numero, jid) {
  if (!_signalPeerErrors.has(numero)) _signalPeerErrors.set(numero, new Map())
  const peers = _signalPeerErrors.get(numero)
  if (!peers.has(jid)) {
    peers.set(jid, { count: 0, firstSeen: 0, lastSeen: 0,
                     state: 'ok', lastReset: 0, _confirmTimer: null })
  }
  return peers.get(jid)
}

// Llamado desde messages.upsert cuando msg.message === null para un mensaje entrante.
// Solo evidencia directa — no atribuir desde stderr sin JID confirmado.
function _onSignalDecryptFail(numero, jid) {
  if (!jid || !numero) return
  const peer = _signalPeer(numero, jid)
  const now  = Date.now()

  // Resetear contador si la ventana expiró
  if (peer.firstSeen && now - peer.firstSeen > SIGNAL_DEGRADE_WINDOW_MS) {
    peer.count = 0; peer.firstSeen = 0
  }
  if (!peer.firstSeen) peer.firstSeen = now
  peer.lastSeen = now
  peer.count++

  _waLog('SIGNAL_DECRYPT_FAIL', { numero, jid, count: peer.count, threshold: SIGNAL_DEGRADE_THRESHOLD })

  if (peer.state === 'ok' && peer.count >= SIGNAL_DEGRADE_THRESHOLD) {
    peer.state = 'degraded'
    _waLog('SIGNAL_DEGRADED', {
      numero, jid,
      count: peer.count,
      windowSec: Math.round((now - peer.firstSeen) / 1000),
    })
    _resetSignalPeer(numero, jid).catch(() => {})
  }
}

async function _resetSignalPeer(numero, jid) {
  const peer = _signalPeer(numero, jid)
  const now  = Date.now()

  // Cooldown: no resetear si hubo uno reciente para este peer
  if (peer.lastReset && now - peer.lastReset < SIGNAL_RESET_COOLDOWN_MS) {
    _waLog('SIGNAL_RESET_PEER', {
      numero, jid, action: 'skipped_cooldown',
      nextInSec: Math.round((SIGNAL_RESET_COOLDOWN_MS - (now - peer.lastReset)) / 1000),
    })
    return
  }

  const entrada = sesiones.get(numero)
  if (!entrada || entrada.status !== 'conectado' || !entrada.keyStore || !entrada.saveCreds) {
    _waLog('SIGNAL_RESET_PEER', { numero, jid, action: 'skipped_session_not_ready' })
    return
  }

  peer.state    = 'recovering'
  peer.lastReset = now

  try {
    // Normalizar JID: quitar device suffix (:N) — sesión Signal se indexa por JID base
    const baseJid = jid.includes(':') ? jid.replace(/:[0-9]+@/, '@') : jid

    // Borrar SOLO la sesión Signal de este peer. No toca creds ni otras sesiones.
    await entrada.keyStore.set({ 'sessions': { [baseJid]: null } })
    await entrada.saveCreds()

    _waLog('SIGNAL_RESET_PEER', { numero, jid: baseJid, action: 'session_cleared', count: peer.count })

    // Esperar confirmación: si en SIGNAL_RESET_CONFIRM_MS no llega un mensaje OK → FAILED
    clearTimeout(peer._confirmTimer)
    peer._confirmTimer = setTimeout(() => {
      if (peer.state === 'recovering') {
        peer.state = 'degraded'
        _waLog('SIGNAL_RESET_FAILED', { numero, jid, reason: 'no_success_message_in_3min' })
      }
    }, SIGNAL_RESET_CONFIRM_MS)

  } catch (e) {
    peer.state = 'degraded'
    _waLog('SIGNAL_RESET_FAILED', { numero, jid, error: e.message })
  }
}

// Llamado cuando llega un mensaje entrante descifrable de un peer en state=recovering
function _onSignalRecovered(numero, jid) {
  if (!jid || !numero) return
  const peer = _signalPeerErrors.get(numero)?.get(jid)
  if (!peer || peer.state !== 'recovering') return
  clearTimeout(peer._confirmTimer)
  peer.state = 'ok'
  peer.count = 0; peer.firstSeen = 0
  _waLog('SIGNAL_RECOVERED', { numero, jid })
}

// ── Caché versión Baileys ────────────────────────────────────────────────────
// fetchLatestBaileysVersion() llama a GitHub en cada reconexión → cachear 24h
let _baileysVersionCache  = null
let _baileysVersionCacheTs = 0
const BAILEYS_VERSION_TTL = 24 * 60 * 60 * 1000 // 24h en ms
async function _getVersion() {
  if (_baileysVersionCache && (Date.now() - _baileysVersionCacheTs) < BAILEYS_VERSION_TTL) {
    return _baileysVersionCache
  }
  const { version } = await fetchLatestBaileysVersion()
  _baileysVersionCache  = version
  _baileysVersionCacheTs = Date.now()
  return version
}

// ── Rate-limit Bad MAC en stderr ─────────────────────────────────────────────
// Baileys emite "Session error: Bad MAC" y "Closing open session in favor of incoming prekey bundle"
// a process.stderr en oleadas de cientos/segundo — llenaba el disco (205MB en una noche).
// Permitimos 1 log cada 60s por tipo para mantener visibilidad sin el ruido.
const _stderrRateLimits = {}
const _origStderrWrite  = process.stderr.write.bind(process.stderr)
process.stderr.write = function(chunk, encoding, callback) {
  const msg = typeof chunk === 'string' ? chunk : chunk.toString('utf8')
  const isBadMac  = msg.includes('Bad MAC')
  const isPrekey  = msg.includes('incoming prekey bundle')
  if (isBadMac || isPrekey) {
    const key = isBadMac ? 'badmac' : 'prekey'
    const now = Date.now()
    if (now - (_stderrRateLimits[key] || 0) < 60_000) {
      if (typeof encoding === 'function') encoding() // encoding puede ser callback
      else if (typeof callback === 'function') callback()
      return true
    }
    _stderrRateLimits[key] = now
    // Loguear 1 línea resumida en lugar del mensaje completo
    return _origStderrWrite(`[WA] ${key === 'badmac' ? 'Bad MAC' : 'Prekey re-negociación'} (rate-limited 1/min — ver logs Baileys)\n`, encoding, callback)
  }
  return _origStderrWrite(chunk, encoding, callback)
}

// Encola un envío por clave '{sessionId}:{destinatario}'.
// - Primer mensaje: sin espera (0 ms de latencia percibida).
// - Mensajes consecutivos al mismo contacto/sesión: espera _MSG_GAP_MS antes de enviar.
// - Se limpia automáticamente del mapa cuando no hay más mensajes en cola.
function _enqueue(key, fn) {
  const prev   = _msgQueues.get(key)
  const next   = prev
    ? prev.then(() => new Promise(r => setTimeout(r, _MSG_GAP_MS))).then(fn)
    : Promise.resolve().then(fn)
  const queued = next.catch(() => {})
  _msgQueues.set(key, queued)
  queued.then(() => {
    if (_msgQueues.get(key) === queued) _msgQueues.delete(key)
  })
  return next
}
// ── Política 401 loggedOut — clasificación por motivo exacto ─────────────────
// Evidencia: wa_connection_events Sep 10-20 + logs PM2 Sep 16-20.
// 0/8 backoffs exitosos tras 401; motivos desconocidos → backoff conservador.
const TERMINALES_401 = new Set([
  'conflict',           // "Stream Errored (conflict)"  — 0/2 backoffs exitosos
  'connection_failure', // "Connection Failure"          — artefacto del conflict backoff
  'intentional_logout', // "Intentional Logout"          — usuario revocó acceso
])

// ── Zombie Detector v2 — umbrales ────────────────────────────────────────────
// Detecta sesiones OPEN con delivery/send degradado sin depender de 500+msgRecv=0.
// Señales scoped por generación de socket (cada connection=open es gen N+1).
// Fase actual: shadow mode — solo log SESSION_ZOMBIE_V2_WOULD_RECOVER, sin acción.
//
// Family A (delivery degradada):
//   delivUnknownCount ≥ ZOMBIE_V2_DU_COUNT_MIN AND oldestDUAge ≥ ZOMBIE_V2_DU_AGE_MIN_SEC
// Family B (transporte/send degradado — al menos una señal):
//   sinAckCount ≥ ZOMBIE_V2_SIN_ACK_MIN  (WA server no ACKó envíos en esta gen)
//   O  ≥1 428 en generación anterior inmediata (socket previo terminó en connClosed)
// Disparo: (Family A) AND (Family B)
const ZOMBIE_V2_DU_COUNT_MIN   = 3           // delivery_unknown mínimos (gen actual)
const ZOMBIE_V2_DU_AGE_MIN_SEC = 20 * 60     // oldest DU ≥ 20 min en gen actual
const ZOMBIE_V2_SIN_ACK_MIN    = 2           // sin_ack sin resolver (gen actual)
const ZOMBIE_V2_COOLDOWN_MS    = 20 * 60_000 // debounce entre evaluaciones
const ZOMBIE_V2_MIN_UPTIME_MS  = 20 * 60_000 // no evaluar socket recién abierto

const _socketGen     = new Map() // numero → { gen: number, openAt: number }
const _428GenHist    = new Map() // numero → [{ts, gen}, ...] — retención 2h
const _zombieSignals = new Map() // numero → { delivUnknownCount, sinAckCount, oldestDUAge, updatedAt }

// ── Circuit breaker ──────────────────────────────────────────────────────────
// Si una sesión se desconecta CB_MAX_DISCONNECTS veces en CB_WINDOW_MS, se pausa CB_PAUSE_MS.
const _recentDisconnects = new Map()   // numero → [timestamp, ...]
const CB_WINDOW_MS       = 10 * 60_000 // ventana: 10 minutos
const CB_MAX_DISCONNECTS = 4           // desconexiones máximas en la ventana
const CB_PAUSE_MS        = 2 * 60_000  // pausa si se activa: 2 minutos

function _circuitBreakerCheck(numero) {
  const now = Date.now()
  const ts  = (_recentDisconnects.get(numero) || []).filter(t => now - t < CB_WINDOW_MS)
  ts.push(now)
  _recentDisconnects.set(numero, ts)
  if (ts.length >= CB_MAX_DISCONNECTS) {
    _recentDisconnects.delete(numero)
    return true // activado
  }
  return false
}

// ── Session zombie check ─────────────────────────────────────────────────────
// Evalúa si una sesión está en estado OPEN pero no recibe mensajes (zombie).
// Se llama 10 min y 30 min después de cada OPEN.
// También se integra en el reconcileInterval para detección continua.
function _checkSessionDegraded(numero, sede) {
  const entrada = sesiones.get(numero)
  if (!entrada || entrada.status !== 'conectado') return

  const now    = Date.now()
  const ctrs   = _msgCounters.get(numero) ?? { sent: 0, recv: 0 }
  const uptime = _connectedAt.has(numero) ? now - _connectedAt.get(numero) : 0

  // No evaluar sesión recién abierta — dar tiempo a que lleguen mensajes pendientes
  if (uptime < SESSION_DEGRADED_MIN_UP_MS) return
  // Si ya recibió mensajes en este ciclo, está saludable
  if (ctrs.recv > 0) return

  // Historial de badSessions recientes (persiste entre OPENs exitosos)
  const hist   = _badSessionHistory.get(numero) ?? []
  const recent = hist.filter(h => now - h.ts < SESSION_DEGRADED_WINDOW_MS)

  // Requiere: ≥N badSessions recientes Y todas con recv=0 (patrón estructural)
  if (recent.length < SESSION_DEGRADED_BAD_MIN) return
  if (!recent.every(h => h.recv === 0)) return

  // Decrypt failures acumulados (evidencia adicional)
  const peers = _signalPeerErrors.get(numero)
  let totalDecryptFails = 0
  if (peers) for (const [, p] of peers) totalDecryptFails += p.count

  // Debounce: no emitir más de una vez por ciclo de 20 min
  if (entrada._degradedEmittedAt && now - entrada._degradedEmittedAt < 20 * 60_000) return
  entrada._degradedEmittedAt = now

  _waLog('SESSION_DEGRADED', {
    numero, sede,
    msgRecv:          ctrs.recv,
    msgSent:          ctrs.sent,
    uptimeMs:         uptime,
    recentBadSessions: recent.length,
    totalDecryptFails,
    badHistory:       recent.map(h => ({ ts: new Date(h.ts).toISOString(), recv: h.recv })),
    // Nota: causalidad exacta es hipótesis — registrar para observar recurrencia.
    action:           'manual_intervention_recommended',
  })
  broadcast({
    tipo:         'wa:session_degraded',
    numero,       sede,
    msgRecv:      ctrs.recv,
    msgSent:      ctrs.sent,
    badSessions:  recent.length,
    decryptFails: totalDecryptFails,
  })
}

// ── Zombie Detector v2 — shadow mode ─────────────────────────────────────────
// Corre al final de cada ciclo de _reconciliarSesion.
// No toca socket ni creds — solo emite SESSION_ZOMBIE_V2_WOULD_RECOVER para
// validar thresholds y falsos positivos en tráfico real antes de activar recovery.
function _checkZombieV2(numero, sede) {
  const entrada = sesiones.get(numero)
  if (!entrada || entrada.status !== 'conectado') return

  const now = Date.now()
  const sig  = _zombieSignals.get(numero)
  if (!sig || now - sig.updatedAt > 5 * 60_000) return  // datos stale o aún no hay

  const uptime = _connectedAt.has(numero) ? now - _connectedAt.get(numero) : 0
  if (uptime < ZOMBIE_V2_MIN_UPTIME_MS) return  // socket muy reciente

  if (entrada._zombieV2EmittedAt && now - entrada._zombieV2EmittedAt < ZOMBIE_V2_COOLDOWN_MS) return

  // ── Family A: delivery degradada ──────────────────────────────────────────
  const familyA = sig.delivUnknownCount >= ZOMBIE_V2_DU_COUNT_MIN
               && sig.oldestDUAge        >= ZOMBIE_V2_DU_AGE_MIN_SEC

  // ── Family B: transporte/send degradado ───────────────────────────────────
  const currentGen = _socketGen.get(numero)?.gen ?? 0
  const prev428s   = (_428GenHist.get(numero) ?? []).filter(e => e.gen === currentGen - 1)
  const hasSinAck  = sig.sinAckCount >= ZOMBIE_V2_SIN_ACK_MIN
  const familyB    = hasSinAck || prev428s.length >= 1

  if (!familyA || !familyB) return  // umbral no alcanzado

  // ── DEGRADED detectado — shadow mode ─────────────────────────────────────
  entrada._zombieV2EmittedAt = now

  const detailA = `delivery_unknown(n=${sig.delivUnknownCount},oldest=${Math.round(sig.oldestDUAge / 60)}min)`
  const detailB = [
    hasSinAck       && `sin_ack(n=${sig.sinAckCount})`,
    prev428s.length && `428_gen_prev(n=${prev428s.length},gen=${currentGen - 1})`,
  ].filter(Boolean).join(',')

  _waLog('SESSION_ZOMBIE_V2_WOULD_RECOVER', {
    numero, sede,
    socketGen:        currentGen,
    uptimeMin:        Math.round(uptime / 60_000),
    familyA:          detailA,
    familyB:          detailB,
    delivUnknown:     sig.delivUnknownCount,
    sinAck:           sig.sinAckCount,
    oldestPendingMin: Math.round(sig.oldestDUAge / 60),
    prev428s:         prev428s.length,
    action:           'shadow_mode_no_action',
  })

  broadcast({
    tipo:       'wa:session_degraded',
    source:     'zombie_v2',
    numero, sede,
    socketGen:  currentGen,
    familyA:    detailA,
    familyB:    detailB,
    shadowMode: true,
  })
}

// ── Zombie alive check ───────────────────────────────────────────────────────
// Detecta zombies mientras están vivos: si a los 20 min de conectado el socket
// no ha recibido NI enviado ningún mensaje, es un slot zombie → forzar rotación.
// Usar recv=0 && sent=0 (si alguien envió algo, el slot sí funciona para salida).
// stale check: si _connectedAt cambió = sesión ya reconectó → no hacer nada.
//
// CRÍTICO: usa _zombieAliveAttempts (contador propio) que NO resetea en CONN_OPEN.
// Solo se resetea cuando la sesión confirma recv>0 (slot realmente sano).
// Esto evita el loop de rotaciones rápidas que envenena la IP ante WA.
//
// Delays escalantes (base): arranca en intento=5 → 10min cap desde la primera detección.
// El OR 4 hace que el primer intento post-restart llegue directo al cap (evita buildup 60s→2min).
const ZOMBIE_ALIVE_CHECK_MS = 45 * 60_000  // 45 min — ciclo lento para no martillar el IP de WA

function _scheduleZombieAliveCheck(numero, sede, openAt) {
  setTimeout(async () => {
    if (_connectedAt.get(numero) !== openAt) return  // sesión reconectó antes → stale
    const entrada = sesiones.get(numero)
    if (!entrada || entrada.status !== 'conectado') return

    const ctrs = _msgCounters.get(numero) ?? { sent: 0, recv: 0 }
    if (ctrs.recv > 0 || ctrs.sent > 0) return  // hubo tráfico → slot sano

    const uptime_min = Math.round((Date.now() - openAt) / 60_000)
    const zombieIntento = (_zombieAliveAttempts.get(numero) || 4) + 1  // arranca en 5 → cap 10min directo
    _zombieAliveAttempts.set(numero, zombieIntento)

    // Delay escalante: 60s → 2min → 5min → 10min cap (más conservador que antes)
    const baseDelay = Math.min(60_000 * Math.pow(2, zombieIntento - 1), 10 * 60_000)
    const delay     = Math.round(baseDelay * (0.8 + Math.random() * 0.4))

    _waLog('ZOMBIE_ALIVE_ROTATE', { numero, sede, uptime_min, recv: ctrs.recv, sent: ctrs.sent,
      intento: zombieIntento, delay_seg: Math.round(delay / 1000) })

    _logConnEvent('WA_CONN_RECONNECTING', {
      numero, sede, statusCode: null, reason: 'zombie_alive_detected',
      retryAttempt: zombieIntento, scheduledDelayMs: delay,
      metadata: { path: 'zombie_alive', uptime_min },
    })

    const { lockOwner } = entrada
    if (entrada.heartbeatInterval) clearInterval(entrada.heartbeatInterval)
    if (entrada.reconcileInterval) clearInterval(entrada.reconcileInterval)
    entrada.status = 'reconectando'
    broadcast({ tipo: 'wa:status', numero, sede, status: 'reconectando', codigo: null })
    await _upsertSesion(numero, sede, 'reconectando')
    try { entrada.socket?.end() } catch {}
    sesiones.delete(numero)
    await _releaseLock(numero, lockOwner)
    setTimeout(() => iniciarSesion(numero, sede), delay)
  }, ZOMBIE_ALIVE_CHECK_MS)
}

// ── Rotación preventiva de socket ────────────────────────────────────────────
function _scheduleProactiveRotation(numero, sede, openAt) {
  const cfg   = PROACTIVE_ROTATION_CONFIG.get(numero)
  if (!cfg) return
  const minMs  = cfg.min ?? PROACTIVE_ROTATION_DEFAULT_MIN_MS
  const maxMs  = cfg.max ?? PROACTIVE_ROTATION_DEFAULT_MAX_MS
  const jitter = Math.floor(Math.random() * (maxMs - minMs))
  const delay  = minMs + jitter
  _waLog('PROACTIVE_ROTATION_SCHEDULED', {
    numero, sede,
    min_delay_ms:    minMs,
    max_delay_ms:    maxMs,
    chosen_delay_ms: delay,
    fires_at:        new Date(Date.now() + delay).toISOString(),
  })
  setTimeout(() => _attemptProactiveRotation(numero, sede, openAt), delay)
}

async function _attemptProactiveRotation(numero, sede, openAt) {
  const entrada = sesiones.get(numero)

  if (_connectedAt.get(numero) !== openAt) {
    _waLog('PROACTIVE_ROTATION_SKIPPED', { numero, sede, reason: 'stale_timer' })
    return
  }
  if (!entrada || entrada.status !== 'conectado') {
    _waLog('PROACTIVE_ROTATION_SKIPPED', { numero, sede,
      reason: 'not_connected', status: entrada?.status ?? 'no_session' })
    return
  }
  if (_recoveryPending.has(numero)) {
    const rec   = _recoveryPending.get(numero)
    const ageMs = Date.now() - rec.startedAt
    if (ageMs < PROACTIVE_ROTATION_PENDING_TTL_MS) {
      // Programar retry para cuando el TTL expire + 30s de buffer.
      // Se mantiene el mismo openAt → stale_timer invalida el retry si hubo nueva conexión.
      const retryMs = (PROACTIVE_ROTATION_PENDING_TTL_MS - ageMs) + 30_000
      _waLog('PROACTIVE_ROTATION_POSTPONED', { numero, sede,
        reason: 'recovery_pending', age_ms: ageMs, retry_ms: retryMs })
      setTimeout(() => _attemptProactiveRotation(numero, sede, openAt), retryMs)
      return
    }
    // TTL expirado — tráfico no llegó en ventana (ej. madrugada), liberar ciclo
    _waLog('WA_RECOVERY_PENDING_EXPIRED', { numero, sede,
      age_ms:              ageMs,
      ttl_ms:              PROACTIVE_ROTATION_PENDING_TTL_MS,
      is_proactive:        !!rec.isProactive,
      socket_recovered_at: rec.socketRecoveredAt ? new Date(rec.socketRecoveredAt).toISOString() : null,
      open_at:             rec.openAt ? new Date(rec.openAt).toISOString() : null,
    })
    _recoveryPending.delete(numero)
  }
  if (entrada._proactiveRotationPending) {
    _waLog('PROACTIVE_ROTATION_SKIPPED', { numero, sede, reason: 'rotation_already_in_progress' })
    return
  }
  const hasBusy = [..._msgQueues.keys()].some(k => k.startsWith(numero + ':'))
  if (hasBusy) {
    const retryMs = PROACTIVE_ROTATION_RETRY_MIN_MS +
      Math.floor(Math.random() * (PROACTIVE_ROTATION_RETRY_MAX_MS - PROACTIVE_ROTATION_RETRY_MIN_MS))
    _waLog('PROACTIVE_ROTATION_POSTPONED', { numero, sede, reason: 'busy_queues', retry_ms: retryMs })
    setTimeout(() => _attemptProactiveRotation(numero, sede, openAt), retryMs)
    return
  }

  const ctrs     = _msgCounters.get(numero) ?? { sent: 0, recv: 0 }
  const uptimeMs = _connectedAt.has(numero) ? Date.now() - _connectedAt.get(numero) : null
  const snapshot = {
    status:     entrada.status,
    msgSent:    ctrs.sent,
    msgRecv:    ctrs.recv,
    uptimeMs,
    badHistory: (_badSessionHistory.get(numero) ?? []).map(
                  h => ({ ts: new Date(h.ts).toISOString(), recv: h.recv })
                ),
  }
  const _rotCfg = PROACTIVE_ROTATION_CONFIG.get(numero) ??
    { min: PROACTIVE_ROTATION_DEFAULT_MIN_MS, max: PROACTIVE_ROTATION_DEFAULT_MAX_MS }
  const _wMin   = _rotCfg.min / 60_000
  const _wMax   = _rotCfg.max / 60_000
  const startedAt = Date.now()
  entrada._proactiveRotationPending = true

  _waLog('PROACTIVE_ROTATION', {
    numero, sede,
    trigger:     'preventive_bad_session_500',
    started_at:  new Date(startedAt).toISOString(),
    open_at:     new Date(openAt).toISOString(),
    uptime_ms:   uptimeMs,
    msgs_sent:   ctrs.sent,
    msgs_recv:   ctrs.recv,
    bad_history: snapshot.badHistory,
    window:      `${_wMin}–${_wMax}min`,
  })
  _logConnEvent('WA_PROACTIVE_ROTATION', {
    numero, sede,
    msgSent: ctrs.sent,
    msgRecv: ctrs.recv,
    metadata: {
      trigger:    'preventive_bad_session_500',
      started_at: new Date(startedAt).toISOString(),
      open_at:    new Date(openAt).toISOString(),
      uptime_ms:  uptimeMs,
      window_min: `${_wMin}–${_wMax}`,
      bad_history: snapshot.badHistory,
    },
  })
  _recoveryPending.set(numero, { startedAt, snapshot, openAt, isProactive: true })

  const { lockOwner } = entrada
  if (entrada.heartbeatInterval) clearInterval(entrada.heartbeatInterval)
  if (entrada.reconcileInterval) clearInterval(entrada.reconcileInterval)
  try { entrada.socket?.end() } catch {}
  sesiones.delete(numero)
  await _releaseLock(numero, lockOwner)
  setTimeout(() => iniciarSesion(numero, sede), 500)
}

// ── Session lock (Redis) ─────────────────────────────────────────────────────
// Garantiza un único socket activo por número incluso con pm2 reload o reinicios.
const LOCK_TTL_SEC = 30
const LOCK_HB_MS   = 10_000

async function _acquireLock(numero) {
  try {
    const key   = `wa_session_lock:${numero}`
    const owner = `${process.pid}:${Date.now()}`
    const ok    = await redis.set(key, owner, 'EX', LOCK_TTL_SEC, 'NX')
    if (ok !== 'OK') {
      const current = await redis.get(key)
      _waLog('LOCK', { numero, evento: 'ocupado', owner_actual: current })
      return null
    }
    _waLog('LOCK', { numero, evento: 'adquirido', owner })
    return owner
  } catch (e) {
    _waLog('LOCK', { numero, evento: 'redis_no_disponible', error: e.message })
    return 'no-redis'
  }
}

function _startHeartbeat(numero, owner) {
  if (owner === 'no-redis') return null
  const key = `wa_session_lock:${numero}`
  let renewals = 0
  return setInterval(async () => {
    try {
      const current = await redis.get(key)
      if (current === owner) {
        // Caso normal: renovar TTL
        await redis.expire(key, LOCK_TTL_SEC)
      } else if (current === null) {
        // Key expirada — re-adquirir sin tocar el socket
        await redis.set(key, owner, 'EX', LOCK_TTL_SEC, 'NX')
        _waLog('LOCK', { numero, evento: 'lock_reacquired', owner })
      }
      // Si otro proceso tiene el lock: solo logueamos, NO matamos el socket.
      // El SIGTERM handler garantiza que el proceso viejo libera locks antes de morir.
      else {
        _waLog('LOCK', { numero, evento: 'lock_otro_proceso', owner_actual: current })
      }
      renewals++
      if (renewals % 6 === 0) _waLog('LOCK', { numero, evento: 'heartbeat_ok', renovaciones: renewals })
    } catch {}
  }, LOCK_HB_MS)
}

async function _releaseLock(numero, owner) {
  if (!owner || owner === 'no-redis') return
  try {
    const key     = `wa_session_lock:${numero}`
    const current = await redis.get(key)
    if (current === owner) await redis.del(key)
  } catch {}
}

// ── Logging estructurado ─────────────────────────────────────────────────────
const DR_NAMES = {
  401: 'loggedOut',
  403: 'forbidden',
  408: 'connectionLost',
  411: 'multideviceMismatch',
  428: 'connectionClosed',
  440: 'connectionReplaced',
  500: 'badSession',
  503: 'unavailableService',
  515: 'restartRequired',
}

function _waLog(tag, datos = {}) {
  const ts  = new Date().toISOString()
  const out = typeof datos === 'string' ? { msg: datos } : datos
  console.log(`[WA:${tag}] ${ts}`, JSON.stringify(out))
}

// ── Identity collision guard ──────────────────────────────────────────────────
// Verifica si realPhone ya tiene mensajes propios antes de migrar un LID.
// Retorna true si hay colisión (abortar migración), false si es seguro proceder.
// En colisión: loguea IDENTITY_CONFLICT y emite wa:identity_conflict al frontend.
// En éxito:    loguea IDENTITY_LINKED.
async function _checkIdentityConflict(numero, sede, lidPhone, realPhone) {
  if (!supabase) return false
  try {
    // ── Nivel A: mismo contact_id en wa_contact_jids ─────────────────────────
    // Si ambos JIDs ya comparten contact_id, son el mismo cliente — no es conflicto
    const [{ data: rowLid }, { data: rowPhone }] = await Promise.all([
      supabase.from('wa_contact_jids').select('contact_id').eq('numero_sesion', numero).eq('jid', lidPhone).maybeSingle(),
      supabase.from('wa_contact_jids').select('contact_id').eq('numero_sesion', numero).eq('jid', realPhone).maybeSingle(),
    ])
    if (rowLid?.contact_id && rowPhone?.contact_id && rowLid.contact_id === rowPhone.contact_id) {
      _waLog('IDENTITY_ALREADY_UNIFIED', { numero, lidPhone, realPhone, contact_id: rowLid.contact_id })
      return false
    }

    // ── Nivel B: par lid↔phone registrado en wa_identidades ──────────────────
    // Si el LID ya tiene una entrada explícita apuntando a este mismo phone,
    // el par es conocido y verificado — no es conflicto aunque el phone tenga mensajes
    const { data: ident } = await supabase.from('wa_identidades')
      .select('telefono').eq('lid', lidPhone).maybeSingle()
    if (ident?.telefono) {
      const storedPhone = ident.telefono.length === 10 ? '57' + ident.telefono : ident.telefono
      if (storedPhone === realPhone) {
        _waLog('IDENTITY_KNOWN', { numero, lidPhone, realPhone })
        return false // par explícitamente registrado — no es conflicto
      }
    }

    // ── Nivel C: verificación de conflicto real ───────────────────────────────
    const { count } = await supabase.from('mensajes_wa')
      .select('id', { count: 'exact', head: true })
      .eq('numero', numero).eq('contacto', realPhone)
    if (count > 0) {
      _waLog('IDENTITY_CONFLICT', { numero, lidPhone, realPhone, existing: count })
      broadcast({ tipo: 'wa:identity_conflict', numero, sede, lidPhone, realPhone, existing: count })
      return true
    }
    _waLog('IDENTITY_LINKED', { numero, lidPhone, realPhone })
    return false
  } catch (e) {
    _waLog('IDENTITY_CONFLICT_ERR', { numero, lidPhone, realPhone, error: e.message })
    return false // si falla la verificación, permitir migración (comportamiento previo)
  }
}

// ── Tracking de eventos de conexión por sesión ────────────────────────────────
// _connectedAt : numero → timestamp (ms) de la última conexión exitosa
// _incidents   : numero → { incidentId, closedAt } — vigente mientras offline
// _msgCounters : numero → { sent, recv } — contadores desde el último OPEN
const _connectedAt = new Map()
const _incidents   = new Map()
const _msgCounters = new Map()

// Persiste un evento WA_CONN_* en Supabase (fire-and-forget) y emite _waLog.
// No bloquea el flujo de reconexión. Fallos de inserción solo loguean a stderr.
function _logConnEvent(eventType, data) {
  _waLog(eventType, data)
  if (!supabase) return
  const inc = _incidents.get(data.numero)
  supabase.from('wa_connection_events').insert({
    event_type:    eventType,
    incident_id:   data.incidentId ?? inc?.incidentId ?? null,
    session_id:    data.numero,
    numero:        data.numero,
    sede:          data.sede ?? null,
    status_code:   data.statusCode ?? null,
    reason:        data.reason ?? null,
    error_message: data.errorMessage ?? null,
    retry_attempt: data.retryAttempt ?? null,
    scheduled_delay_ms:              data.scheduledDelayMs ?? null,
    downtime_ms:                     data.downtimeMs ?? null,
    connected_duration_ms:           data.connectedDurationMs ?? null,
    process_pid:                     process.pid,
    process_uptime_seconds:          Math.round(process.uptime()),
    messages_sent_since_connect:     data.msgSent ?? 0,
    messages_received_since_connect: data.msgRecv ?? 0,
    metadata: data.metadata ?? {},
  })
  .then(({ error }) => { if (error) console.error('[WA] CONN_EVENT_ERR:', error.message) })
  .catch(e => console.error('[WA] CONN_EVENT_ERR:', e.message))
}

let _wsClients = null

// ── Identidad comercial ──────────────────────────────────────────────────────

// Caché en memoria: contact_id → identidad resuelta. TTL 5 min.
// Se invalida inmediatamente cuando _lazyLinkCustomer enlaza un customer_id nuevo.
const _identityCache    = new Map()
const IDENTITY_CACHE_TTL = 5 * 60 * 1000

// Resuelve identidad comercial para un mensaje entrante:
//   - Si wa_contacts.customer_id existe → clientes.nombre / clientes.telefono (fast path)
//   - Si no → JOIN por teléfono normalizado (discovery, evita salto pushName→nombre en 1er mensaje)
//   - Siempre: push_name como fallback de display_name
// Resultado cacheado por contact_id. Fire-and-forget-safe: errores devuelven fallback.
async function _resolveIdentidad(contactId, normalizedPhone, pushName) {
  if (!supabase || !contactId) {
    return { display_name: pushName || null, display_phone: normalizedPhone, customer_id: null, push_name: pushName || null }
  }

  const cached = _identityCache.get(contactId)
  if (cached && Date.now() - cached.ts < IDENTITY_CACHE_TTL) return cached.data

  try {
    const { data: wc } = await supabase.from('wa_contacts')
      .select('customer_id, push_name').eq('id', contactId).maybeSingle()

    const storedPushName = wc?.push_name || pushName || null
    const customer_id    = wc?.customer_id || null

    let cliente = null
    if (customer_id) {
      // Fast path: vínculo oficial ya establecido
      const { data } = await supabase.from('clientes')
        .select('nombre, telefono').eq('id', customer_id).maybeSingle()
      cliente = data
    } else if (normalizedPhone) {
      // Discovery: misma lógica que _enriquecerConversaciones — evita el salto en primer mensaje
      const { data } = await supabase.from('clientes')
        .select('nombre, telefono').eq('telefono', normalizedPhone).maybeSingle()
      cliente = data
    }

    const display_name  = cliente?.nombre  || storedPushName || null
    const display_phone = cliente?.telefono || normalizedPhone

    const result = { display_name, display_phone, customer_id, push_name: storedPushName }
    _identityCache.set(contactId, { data: result, ts: Date.now() })
    return result
  } catch (e) {
    console.error('[WA] _resolveIdentidad error:', e.message)
    return { display_name: pushName || null, display_phone: normalizedPhone, customer_id: null, push_name: pushName || null }
  }
}

// Vincula wa_contacts.customer_id al cliente de BD cuando hay coincidencia única.
// Reglas:
//   0 coincidencias → dejar customer_id = NULL
//   1 coincidencia  → enlazar
//  >1 coincidencias → no enlazar, registrar CUSTOMER_LINK_AMBIGUOUS
// Solo se llama con phone JID confirmado (no LID). Fire-and-forget.
async function _lazyLinkCustomer(contactId, normalizedPhone) {
  if (!supabase || !contactId || !normalizedPhone) return
  try {
    const { data: wc } = await supabase.from('wa_contacts')
      .select('customer_id').eq('id', contactId).maybeSingle()
    if (wc?.customer_id) return // ya enlazado — no tocar

    const { data: matches } = await supabase.from('clientes')
      .select('id').eq('telefono', normalizedPhone)
    const count = matches?.length ?? 0

    if (count === 0) return // sin cliente — dejar NULL
    if (count > 1) {
      _waLog('CUSTOMER_LINK_AMBIGUOUS', { contact_id: contactId, telefono: normalizedPhone, cantidad: count })
      return // ambiguo — no elegir arbitrariamente
    }
    await supabase.from('wa_contacts')
      .update({ customer_id: matches[0].id, updated_at: new Date().toISOString() })
      .eq('id', contactId)
    _identityCache.delete(contactId) // invalidar para que próximo mensaje use customer_id enlazado
    _waLog('CUSTOMER_LINKED', { contact_id: contactId, customer_id: matches[0].id, telefono: normalizedPhone })
  } catch (e) {
    console.error('[WA] _lazyLinkCustomer error:', e.message)
  }
}

// Persiste push_name en wa_contacts. Nunca toca clientes.nombre.
// Fire-and-forget — no bloquea el flujo de mensajes.
async function _syncPushName(contactId, pushName) {
  if (!supabase || !contactId || !pushName) return
  supabase.from('wa_contacts')
    .update({ push_name: pushName, updated_at: new Date().toISOString() })
    .eq('id', contactId)
    .then(() => {
      // Actualizar push_name en caché si la entrada existe (sin resetear el ts)
      const cached = _identityCache.get(contactId)
      if (cached) cached.data.push_name = pushName
    }, e => console.error('[WA] _syncPushName error:', e.message))
}

// ────────────────────────────────────────────────────────────────────────────

// Resuelve un @lid a número real con 3 niveles (fuente de verdad: wa_identidades).
// 1. lidToPhone en memoria  — caché instantáneo por sesión
// 2. wa_identidades          — fuente de verdad lid↔teléfono, persiste entre reinicios
// 3. contacts.upsert         — fetchStatus dispara contacts.upsert, espera hasta timeoutMs
// Retorna número real (57XXXXXXXXXX) o el lid original como fallback.
async function _resolverLid(entrada, lid, timeoutMs = 1500) {
  // 1. Memoria
  const cached = entrada?.lidToPhone?.get(lid)
  if (cached) return cached

  // 2. wa_identidades — fuente de verdad principal para mapeo lid↔teléfono
  if (supabase) {
    try {
      const { data: ident } = await supabase.from('wa_identidades')
        .select('telefono').eq('lid', lid).maybeSingle()
      if (ident?.telefono) {
        const phone = ident.telefono.length === 10 ? '57' + ident.telefono : ident.telefono
        entrada?.lidToPhone?.set(lid, phone)
        if (entrada?.phoneToLid) entrada.phoneToLid.set(phone, lid)
        console.log('[WA] @lid resuelto desde wa_identidades:', lid, '→', phone)
        return phone
      }
    } catch(e) {
      console.error('[WA] Error buscando lid en wa_identidades:', e.message)
    }
  }

  // 2.5. wa_contact_jids — resultado de unificaciones manuales (phone/LID mismo contact_id)
  const _numSesion = entrada?.numero_sesion
  if (supabase && _numSesion) {
    try {
      const { data: jidRow } = await supabase.from('wa_contact_jids')
        .select('contact_id').eq('numero_sesion', _numSesion).eq('jid', lid).maybeSingle()
      if (jidRow?.contact_id) {
        const { data: phoneRow } = await supabase.from('wa_contact_jids')
          .select('jid').eq('numero_sesion', _numSesion)
          .eq('contact_id', jidRow.contact_id).eq('jid_type', 'phone').maybeSingle()
        if (phoneRow?.jid) {
          const phone = phoneRow.jid
          entrada.lidToPhone.set(lid, phone)
          if (entrada.phoneToLid) entrada.phoneToLid.set(phone, lid)
          // Sincronizar wa_identidades para que la próxima vez sea nivel 2
          supabase.from('wa_identidades')
            .upsert({ lid, telefono: phone, numero_sesion: _numSesion }, { onConflict: 'lid' })
            .catch(() => {})
          console.log('[WA] @lid resuelto desde wa_contact_jids:', lid, '→', phone)
          return phone
        }
      }
    } catch(e) {
      console.error('[WA] Error buscando lid en wa_contact_jids:', e.message)
    }
  }

  // 3. Esperar contacts.upsert via fetchStatus
  return new Promise(resolve => {
    const timer = setTimeout(() => {
      const arr = _pendingLidResolutions.get(lid)
      if (arr) {
        const idx = arr.indexOf(resolver)
        if (idx >= 0) arr.splice(idx, 1)
        if (!arr.length) _pendingLidResolutions.delete(lid)
      }
      resolve(lid) // timeout — usar lid como fallback
    }, timeoutMs)
    const resolver = (phone) => { clearTimeout(timer); resolve(phone) }
    if (!_pendingLidResolutions.has(lid)) _pendingLidResolutions.set(lid, [])
    _pendingLidResolutions.get(lid).push(resolver)
    entrada?.socket?.fetchStatus(lid + '@lid').catch(() => {})
  })
}

// ── contact_id live resolution ────────────────────────────────────────────────
// Busca el contact_id para un JID (phone o lid) en una sesión.
// Para LIDs no encontrados: busca en wa_identidades → phone → wa_contact_jids.
// Dual-write: si el LID tiene contact_id vía phone, crea la entrada lid en wa_contact_jids.
// Retorna contact_id (bigint) o null si no es posible resolver.
// Fire-and-forget: los errores se loguean pero no bloquean el flujo.
async function _liveResolveContactId(numero, jid) {
  if (!supabase) return null
  try {
    // 1. Lookup directo: ya existe entrada en wa_contact_jids para este JID
    const { data: jidRow } = await supabase
      .from('wa_contact_jids')
      .select('contact_id')
      .eq('numero_sesion', numero)
      .eq('jid', jid)
      .maybeSingle()
    if (jidRow) return jidRow.contact_id

    // 2. Para LIDs: buscar vía wa_identidades → phone → wa_contact_jids
    //    Un JID es LID si tiene más de 12 dígitos (teléfonos CO son 12: 57+10)
    const isLid = /^\d{13,}$/.test(jid)
    if (!isLid) return null

    const { data: ident } = await supabase
      .from('wa_identidades')
      .select('telefono')
      .eq('lid', jid)
      .maybeSingle()
    if (!ident?.telefono) return null

    const phone = ident.telefono.length === 10 ? '57' + ident.telefono : ident.telefono
    const { data: phoneRow } = await supabase
      .from('wa_contact_jids')
      .select('id, contact_id')
      .eq('numero_sesion', numero)
      .eq('jid', phone)
      .maybeSingle()
    if (!phoneRow) return null

    // Dual-write: crear entrada para el LID en wa_contact_jids vinculada al mismo contact_id
    const { error: dwErr } = await supabase.from('wa_contact_jids').upsert(
      { contact_id: phoneRow.contact_id, numero_sesion: numero, jid,
        jid_type: 'lid', trust_level: 'inferred', source: 'messages_upsert' },
      { onConflict: 'numero_sesion,jid', ignoreDuplicates: true }
    )
    if (!dwErr) {
      _waLog('CONTACT_ID_LINKED', { numero, lid: jid, phone, contact_id: phoneRow.contact_id })
    }
    return phoneRow.contact_id
  } catch (e) {
    console.error('[WA] _liveResolveContactId error:', e.message)
    return null
  }
}

// Invalida la entrada de caché de identidad para un contact_id específico.
// Llamar desde routes cuando el agente edita nombre/cliente desde el panel.
export function invalidateIdentityCache(contactId) {
  if (contactId) _identityCache.delete(contactId)
}

export function initWsClients(wsClients) {
  _wsClients = wsClients
}

export function broadcast(data) {
  if (!_wsClients) return
  const msg = JSON.stringify(data)
  _wsClients.forEach(client => {
    if (client.readyState === 1) client.send(msg)
  })
}

// ── Media helpers ──────────────────────────────────────────────────────────
function _extFromMime(mime, tipo) {
  const base = (mime || '').split(';')[0].trim()
  const map = {
    'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif',
    'video/mp4': 'mp4', 'video/3gpp': '3gp', 'video/quicktime': 'mov',
    'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/aac': 'aac',
    'application/pdf': 'pdf',
  }
  return map[base] || (tipo === 'sticker' ? 'webp' : 'bin')
}

async function _subirMedia(socket, msg, tipo, msgId, numero) {
  try {
    const m = extractMessageContent(msg.message) || msg.message || {}
    const mediaMsg = m.imageMessage || m.videoMessage || m.audioMessage || m.documentMessage || m.stickerMessage
    if (!mediaMsg) return null
    const buffer = await downloadMediaMessage(
      msg, 'buffer', {},
      { logger, reuploadRequest: socket?.updateMediaMessage }
    )
    if (!buffer || !buffer.length) return null
    const mimeType = mediaMsg.mimetype || 'application/octet-stream'
    const ext  = _extFromMime(mimeType, tipo)
    const folder = tipo === 'video' ? 'videos' : tipo === 'audio' || tipo === 'voz' ? 'audios'
                 : tipo === 'imagen' ? 'imagenes' : tipo === 'sticker' ? 'stickers' : 'documentos'
    const storagePath = `${folder}/${numero}/${msgId}.${ext}`
    const { error } = await supabase.storage.from('wa-media').upload(storagePath, buffer, { contentType: mimeType, upsert: true })
    if (error) { console.error('[WA] Error upload media:', error.message); return null }
    const { data: urlData } = supabase.storage.from('wa-media').getPublicUrl(storagePath)
    const rawUrl = urlData?.publicUrl || null
    return rawUrl ? rawUrl.replace('http://localhost:8000', 'https://supabase.everest-central.com') : null
  } catch (e) {
    console.error('[WA] Error descargando/subiendo media:', e.message)
    return null
  }
}

async function _limpiarVideosViejos() {
  if (!supabase) return
  const hace30dias = Math.floor(Date.now() / 1000) - (30 * 24 * 60 * 60)
  try {
    const { data: videos } = await supabase
      .from('mensajes_wa').select('msg_id, media_url')
      .eq('tipo', 'video').lt('timestamp', hace30dias).not('media_url', 'is', null)
    if (!videos?.length) { console.log('[WA] Limpieza videos: ninguno por eliminar'); return }
    const paths = videos.map(v => { const m = v.media_url.match(/wa-media\/(.+)$/); return m ? m[1] : null }).filter(Boolean)
    if (paths.length) await supabase.storage.from('wa-media').remove(paths)
    await supabase.from('mensajes_wa').update({ media_url: null })
      .eq('tipo', 'video').lt('timestamp', hace30dias).not('media_url', 'is', null)
    console.log(`[WA] Limpieza videos: ${videos.length} archivos eliminados de Storage`)
  } catch (e) {
    console.error('[WA] Error limpieza videos:', e.message)
  }
}
// Limpiar videos viejos al arrancar (tras 1 min) y luego cada 24h
setTimeout(_limpiarVideosViejos, 60 * 1000)
setInterval(_limpiarVideosViejos, 24 * 60 * 60 * 1000)

// ── Supabase helpers ────────────────────────────────────────────────────────
async function _guardarMensaje({ numero, contacto, nombre, texto, timestamp, saliente, msgId, desdeTelefono, tipo, mediaUrl, quotedMsgId, quotedTexto, quotedFromMe, status, asesor, contact_id }) {
  if (!supabase) return true
  try {
    const _row = { numero, contacto, nombre: nombre || null, texto, timestamp, saliente, desde_telefono: desdeTelefono || false, tipo: tipo || 'mensaje' }
    if (msgId) _row.msg_id = msgId
    if (status !== undefined) _row.status = status
    if (asesor) _row.asesor = asesor
    if (mediaUrl) _row.media_url = mediaUrl
    if (contact_id != null) _row.contact_id = contact_id
    if (quotedMsgId) { _row.quoted_msg_id = quotedMsgId; _row.quoted_texto = quotedTexto || null; _row.quoted_from_me = quotedFromMe ?? null }
    const { data } = await supabase.from('mensajes_wa').upsert(
      _row,
      { onConflict: 'msg_id', ignoreDuplicates: true }
    ).select('id')
    // Si no hay data es porque msg_id ya existía (ignoreDuplicates lo descartó) → duplicado
    const inserted = !msgId || (Array.isArray(data) && data.length > 0)

    if (inserted) {
      _waLog('INBOUND_DB_INSERT_OK', { msgId, sessionId: numero, contacto, saliente })
    } else {
      _waLog('DUPLICATE_MESSAGE', { msgId, sessionId: numero, contacto })
    }

    // RC-1: consumir early ack si existe, tanto si se insertó como si ya existía.
    // Caso "ya existía" (inserted=false): el row viene de una sesión anterior con status=1.
    // El early ack lleva el status=2+ real que llegó tras el reinicio → aplicar igualmente.
    if (msgId) {
      const early = _earlyAcks.get(msgId)
      if (early) {
        _earlyAcks.delete(msgId)
        _waLog('RC1_APPLIED', { msgId, numero: early.numero, status: early.status, inserted })
        applyMsgStatus(msgId, early.numero, early.status, { sinAck: early.sinAck, source: 'rc1_recovery' })
      }
    }

    return inserted
  } catch (e) {
    console.error('[WA] Error guardando mensaje en Supabase:', e.message)
    _waLog('INBOUND_DB_INSERT_FAIL', { msgId, sessionId: numero, error: e.message })
    return true
  }
}

// ── Limpieza de _earlyAcks huérfanos (TTL 30s) ───────────────────────────────
function _cleanEarlyAcks() {
  if (_earlyAcks.size === 0) return
  const cutoff = Date.now() - 30_000
  for (const [k, v] of _earlyAcks) {
    if (v._ts < cutoff) {
      _earlyAcks.delete(k)
      _waLog('RC1_EXPIRED', { msgId: k, numero: v.numero, status: v.status })
    }
  }
}

// ── Transición de estado central ─────────────────────────────────────────────
// Única función que persiste y emite cambios de estado de mensajes salientes.
// Garantías:
//   - Nunca degrada status real: el UPDATE solo ejecuta si el nuevo status supera al actual en DB.
//   - sinAck es ortogonal al status (delivery_unknown no pisa un accepted/delivered/read).
//   - Cancela el watchdog si llega ACK real (status ≥ 2).
//   - Emite WS siempre que se llame (el frontend tiene su propio guard de no-degradación).
//   - RC-1: si el UPDATE toca 0 filas (fila no existe aún), bufferiza en _earlyAcks.
//     _guardarMensaje lo consumirá al insertar la fila.
async function applyMsgStatus(msgId, numero, status, {
  sinAck = false, source = 'unknown',
  receiptType = null, receiptAt = null,
  deliveryUnknown = false
} = {}) {
  if (!msgId || !numero) return

  // Cancelar watchdog si llega confirmación real de WA servers
  if (!sinAck && status >= 2 && _pendingAcks.has(msgId)) {
    clearTimeout(_pendingAcks.get(msgId))
    _pendingAcks.delete(msgId)
  }

  if (supabase) {
    const now       = new Date().toISOString()
    const dbUpdate  = sinAck      ? { sin_ack: true }
                    : deliveryUnknown ? { delivery_unknown: true }
                    : { status, sin_ack: false, delivery_unknown: false }
    if (!sinAck && !deliveryUnknown && status === 3) dbUpdate.delivered_at = now
    if (!sinAck && !deliveryUnknown && status >= 4)  dbUpdate.read_at      = now
    // Persistir campos de receipt si vienen informados
    if (receiptType && !sinAck && !deliveryUnknown) {
      dbUpdate.last_receipt_type = receiptType
      dbUpdate.last_receipt_at   = receiptAt || now
      dbUpdate.receipt_source    = source
    }

    // Telemetría de latencia ACK/entrega — fire-and-forget, no bloquea ni retrasa este flujo.
    // record_msg_latency calcula (now_ms - timestamp*1000) en DB y solo escribe si la métrica está NULL.
    if (!sinAck && !deliveryUnknown && (status === 2 || status === 3)) {
      supabase.rpc('record_msg_latency', {
        p_msg_id: msgId, p_numero: numero,
        p_status: status, p_now_ms: Date.now()
      }).then(() => {}, () => {})
    }

    let q = supabase.from('mensajes_wa').update(dbUpdate)
      .eq('msg_id', msgId)
      .eq('numero', numero)
    // Prevenir degradación en DB: ejecutar solo si el nuevo status supera al actual.
    // No aplicar a deliveryUnknown: dbUpdate solo contiene { delivery_unknown: true },
    // no cambia status → el guard bloquearía la columna incorrectamente.
    if (!sinAck && !deliveryUnknown && status >= 2) q = q.lt('status', status)

    // RC-1 guard: detectar si el UPDATE tocó alguna fila.
    // Solo aplica cuando se cambia el status real (no para sinAck ni deliveryUnknown).
    if (!sinAck && !deliveryUnknown && status >= 2) {
      q = q.select('id')
      q.then(({ data, error }) => {
        if (error) { _waLog('STATUS_ERR', { msgId, status, source, error: error.message }); return }
        if (data && data.length > 0) return // UPDATE exitoso — nada más que hacer
        // 0 filas: verificar si la fila existe con status mayor (no-downgrade) o no existe (RC-1)
        supabase.from('mensajes_wa')
          .select('status')
          .eq('msg_id', msgId)
          .eq('numero', numero)
          .maybeSingle()
          .then(({ data: row }) => {
            if (row) {
              // Fila existe con status >= nuevo → no-downgrade legítimo, no es RC-1
              _waLog('STATUS_SKIPPED_NODEGR', { msgId, numero, newStatus: status, currentStatus: row.status, source })
            } else {
              // Fila genuinamente no existe → RC-1: bufferizar ACK
              _cleanEarlyAcks()
              const prev = _earlyAcks.get(msgId)
              if (!prev || status > prev.status) {
                _earlyAcks.set(msgId, { numero, status, sinAck, _ts: Date.now() })
                _waLog('RC1_BUFFERED', { msgId, numero, status, source })
              }
            }
          }, e => _waLog('STATUS_ERR', { msgId, status, source, error: e?.message }))
      }, e => _waLog('STATUS_ERR', { msgId, status, source, error: e?.message }))
    } else {
      q.then(() => {}, e => _waLog('STATUS_ERR', { msgId, status, sinAck, source, error: e?.message }))
    }
  }

  _waLog('STATUS', { msgId, status, sinAck, deliveryUnknown, source })
  broadcast({
    tipo: 'wa:msg_status', numero, msgId, status,
    ...(sinAck         && { sinAck: true }),
    ...(deliveryUnknown && { deliveryUnknown: true }),
  })
}

// ── Fase 4: Reconciliación de mensajes stale ─────────────────────────────────
// Consulta mensajes salientes recientes con status=1 o sin_ack=true y los corrige.
// Casos que detecta:
//   A) sin_ack=true + status>=2  → inconsistencia DB: limpiar sin_ack, broadcast RECONCILE_FIXED
//   B) status=1 + sin_ack=false + age>120s → watchdog perdido en restart: marcar sin_ack, broadcast RECONCILE_FIXED
//   C) sin_ack=true + status=1   → ya marcado correctamente, RECONCILE_SKIPPED
// Reglas:
//   - Nunca degrada status
//   - Emite WS solo si hubo cambio
//   - No reenvía mensajes
const RECONCILE_WINDOW_SEC       = 30 * 60  // últimos 30 minutos
const RECONCILE_INTERVAL_MS      = 90_000   // cada 90 segundos por sesión
const RECONCILE_WATCHDOG_AGE     = 120      // segundos antes de considerar watchdog perdido
const DELIVERY_UNKNOWN_AGE_SEC   = 15 * 60  // 15 min sin receipt de dispositivo → delivery_unknown

async function _reconciliarSesion(numero, { source = 'periodic' } = {}) {
  if (!supabase) return
  const entrada = sesiones.get(numero)
  if (!entrada || entrada.status !== 'conectado') return

  const desde = Math.floor(Date.now() / 1000) - RECONCILE_WINDOW_SEC
  const { data: stale, error } = await supabase.from('mensajes_wa')
    .select('msg_id, contacto, status, sin_ack, delivery_unknown, last_receipt_at, timestamp')
    .eq('numero', numero)
    .eq('saliente', true)
    .or('sin_ack.eq.true,status.lte.2,delivery_unknown.eq.true')
    .gte('timestamp', desde)

  if (error) { _waLog('RECONCILE_ERR', { numero, source, error: error.message }); return }
  if (!stale?.length) {
    // Sin mensajes stale → limpiar señales zombie (ningún stall activo en esta gen)
    _zombieSignals.set(numero, { delivUnknownCount: 0, sinAckCount: 0, oldestDUAge: 0, updatedAt: Date.now() })
    return
  }

  _waLog('RECONCILE_SCAN', { numero, count: stale.length, source })

  for (const msg of stale) {
    const currentStatus     = msg.status || 0
    const hasSinAck         = !!msg.sin_ack
    const hasDelivUnknown   = !!msg.delivery_unknown
    const hasReceipt        = !!msg.last_receipt_at
    const ageSeconds        = Math.floor(Date.now() / 1000) - (msg.timestamp || 0)

    // Caso A: sin_ack=true pero WA ya confirmó (status>=2) → inconsistencia, limpiar sin_ack
    if (hasSinAck && currentStatus >= 2) {
      supabase.from('mensajes_wa')
        .update({ sin_ack: false })
        .eq('msg_id', msg.msg_id)
        .eq('numero', numero)
        .then(() => {
          broadcast({ tipo: 'wa:msg_status', numero, msgId: msg.msg_id, status: currentStatus })
          _waLog('RECONCILE_FIXED', { numero, msgId: msg.msg_id, reason: 'sin_ack_inconsistency', status: currentStatus, source })
        }, e => _waLog('RECONCILE_ERR', { numero, msgId: msg.msg_id, error: e?.message }))
      continue
    }

    // Caso B: status<=1, sin_ack=false, age>120s → watchdog perdido en restart
    if (currentStatus <= 1 && !hasSinAck && ageSeconds > RECONCILE_WATCHDOG_AGE) {
      applyMsgStatus(msg.msg_id, numero, 1, { sinAck: true, source: 'reconcile_stale' })
      _waLog('RECONCILE_FIXED', { numero, msgId: msg.msg_id, reason: 'watchdog_lost', ageSeconds, source })
      continue
    }

    // Caso C: delivery_unknown=true pero ya llegó receipt real (status>=3) → limpiar
    if (hasDelivUnknown && currentStatus >= 3) {
      supabase.from('mensajes_wa')
        .update({ delivery_unknown: false })
        .eq('msg_id', msg.msg_id)
        .eq('numero', numero)
        .then(() => {
          broadcast({ tipo: 'wa:msg_status', numero, msgId: msg.msg_id, status: currentStatus })
          _waLog('RECONCILE_FIXED', { numero, msgId: msg.msg_id, reason: 'delivery_unknown_cleared', status: currentStatus, source })
        }, e => _waLog('RECONCILE_ERR', { numero, msgId: msg.msg_id, error: e?.message }))
      continue
    }

    // Caso D: status<=2, sin receipt de dispositivo tras 15 min → delivery_unknown
    // No aplica si ya tiene sin_ack (es una condición diferente) ni si ya está marcado
    if (!hasSinAck && !hasDelivUnknown && !hasReceipt
        && currentStatus <= 2 && ageSeconds > DELIVERY_UNKNOWN_AGE_SEC) {
      applyMsgStatus(msg.msg_id, numero, currentStatus, {
        deliveryUnknown: true, source: 'reconcile_stale'
      })
      _waLog('RECONCILE_FIXED', { numero, msgId: msg.msg_id, reason: 'delivery_unknown_timeout', ageSeconds, source })
      continue
    }

    // Caso E: ya está correctamente marcado
    _waLog('RECONCILE_SKIPPED', { numero, msgId: msg.msg_id, status: currentStatus, sin_ack: hasSinAck, delivery_unknown: hasDelivUnknown, ageSeconds, source })
  }

  // ── Zombie v2: actualizar señales scoped a generación actual ──────────────
  // Filtra por timestamp >= openAt del socket actual para no mezclar con gen anterior.
  const _z2OpenSec  = Math.floor((_connectedAt.get(numero) ?? 0) / 1000)
  const _z2DuMsgs   = stale.filter(m => m.delivery_unknown && (m.timestamp || 0) >= _z2OpenSec)
  const _z2SaMsgs   = stale.filter(m => m.sin_ack && (m.status || 0) === 1 && (m.timestamp || 0) >= _z2OpenSec)
  const _z2OldestDU = _z2DuMsgs.length
    ? Math.max(..._z2DuMsgs.map(m => Math.floor(Date.now() / 1000) - (m.timestamp || 0)))
    : 0
  _zombieSignals.set(numero, {
    delivUnknownCount: _z2DuMsgs.length,
    sinAckCount:       _z2SaMsgs.length,
    oldestDUAge:       _z2OldestDU,
    updatedAt:         Date.now(),
  })
  _checkZombieV2(numero, entrada.sede)
}

// Exportada para llamar desde index.js al conectar un WS client
export async function reconciliarTodasSesiones({ source = 'ws_connect' } = {}) {
  for (const [numero, entrada] of sesiones) {
    if (entrada.status === 'conectado') {
      _reconciliarSesion(numero, { source }).catch(() => {})
    }
  }
}

async function _upsertSesion(numero, sede, status) {
  if (!supabase) return
  try {
    await supabase.from('sesiones_wa').upsert(
      { numero, sede, status, ultima_conexion: new Date().toISOString() },
      { onConflict: 'numero' }
    )
  } catch (e) {
    console.error('[WA] Error actualizando sesion_wa:', e.message)
  }
}

// ── Iniciar sesión ──────────────────────────────────────────────────────────
export async function iniciarSesion(numero, sede) {
  if (sesiones.has(numero)) {
    console.log(`[WA] Sesión ${numero} ya activa`)
    return
  }

  // Cooldown post-401: evitar spam de reconexiones con sesión inválida
  const _cooldownUntil = _cooldowns.get(numero)
  if (_cooldownUntil && Date.now() < _cooldownUntil) {
    const secsLeft = Math.ceil((_cooldownUntil - Date.now()) / 1000)
    console.log(`[WA] ⏳ Cooldown activo para ${numero} — ${secsLeft}s restantes`)
    throw new Error(`Espera ${secsLeft}s antes de reconectar ${numero}`)
  }
  _cooldowns.delete(numero)

  // Adquirir lock Redis — garantiza un solo socket activo por número entre procesos.
  // Si el lock está ocupado (pm2 reload: proceso viejo aún vivo), programa un reintento
  // para cuando el lock expire y el proceso viejo haya muerto.
  const lockOwner = await _acquireLock(numero)
  if (lockOwner === null) {
    const retryMs = (LOCK_TTL_SEC + 5) * 1000
    _waLog('LOCK', { numero, evento: 'reintento_programado', en_seg: LOCK_TTL_SEC + 5 })
    setTimeout(() => iniciarSesion(numero, sede), retryMs)
    return
  }

  const sessionPath = path.join(SESSIONS_DIR, numero)
  mkdirSync(sessionPath, { recursive: true })

  // Verificar integridad de archivos de sesión antes de usarlos
  try {
    const { readdirSync, statSync } = await import('fs')
    const sessionFiles = readdirSync(sessionPath).filter(f => f.endsWith('.json'))
    for (const file of sessionFiles) {
      const fp = path.join(sessionPath, file)
      if (statSync(fp).size === 0) throw new Error(`archivo vacío: ${file}`)
      try { JSON.parse(readFileSync(fp, 'utf8')) } catch { throw new Error(`JSON inválido: ${file}`) }
    }
  } catch (integrityErr) {
    console.log(`[WA] ⚠️  Archivos de sesión corruptos para ${numero} — limpiando: ${integrityErr.message}`)
    try { rmSync(sessionPath, { recursive: true, force: true }) } catch {}
    mkdirSync(sessionPath, { recursive: true })
  }

  const { state, saveCreds } = await useMultiFileAuthState(sessionPath)
  const version = await _getVersion() // cacheada 24h — evita llamada a GitHub en cada reconexión

  _waLog('INIT', { numero, sede, baileys: version.join('.'), pid: process.pid })
  // Limpiar colas atascadas de sesión anterior (claves con prefijo 'numero:')
  for (const k of _msgQueues.keys()) {
    if (k.startsWith(numero + ':')) _msgQueues.delete(k)
  }

  // ── Instrumentación Signal: detectar creación/reemplazo de sesiones por peer ──
  // Baileys llama a keys.set({ sessions: { [jid]: <data> } }) cuando:
  //   - SIGNAL_SESSION_CREATED: primer PreKeyMessage de un peer nuevo
  //   - SIGNAL_SESSION_REPLACED: "Closing open session in favor of incoming prekey bundle"
  // La distinción se hace leyendo la sesión existente ANTES de escribir.
  // SIGNAL_RESET_PEER (null) ya tiene su propio log — aquí se omite.
  const _rawKeys = state.keys
  const _instrumentedKeys = {
    get: (...args) => _rawKeys.get(...args),
    set: async (data) => {
      if (data.sessions) {
        for (const [jid, session] of Object.entries(data.sessions)) {
          if (session === null) { _rawKeys.set(data); continue }
          try {
            const prev = await _rawKeys.get('sessions', [jid])
            const existed = prev?.[jid] != null
            _waLog(existed ? 'SIGNAL_SESSION_REPLACED' : 'SIGNAL_SESSION_CREATED', { numero, jid })
          } catch {}
        }
      }
      return _rawKeys.set(data)
    },
  }
  if (_rawKeys.clear) _instrumentedKeys.clear = (...args) => _rawKeys.clear(...args)

  sesiones.set(numero, { numero_sesion: numero, socket: null, status: 'conectando', qr: null, sede, contactos: new Map(), lidToPhone: new Map(), phoneToLid: new Map(), reconnectAttempts: 0, lockOwner, heartbeatInterval: null, reconcileInterval: null, keyStore: _instrumentedKeys, saveCreds })

  const sock = makeWASocket({
    version,
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(_instrumentedKeys, logger),
    },
    logger,
    printQRInTerminal: false,
    qrTimeout: 180_000,
    browser: Browsers.ubuntu('Chrome'),
    keepAliveIntervalMs: 20_000,
    connectTimeoutMs: 60_000,
    defaultQueryTimeoutMs: undefined,
    retryRequestDelayMs: 250,
    maxMsgRetryCount: 5,
    syncFullHistory: false,
    markOnlineOnConnect: false,
    // Necesario para que Baileys pueda descifrar ediciones y retransmisiones.
    // Sin esto, los mensajes editados de contactos @lid llegan como conversación nueva.
    getMessage: async (key) => {
      // Primero buscar en el store en memoria (síncrono-compatible, más rápido)
      const storeMsg = store?.getMessageFromStore ? store.getMessageFromStore(key.remoteJid, key.id) : null
      if (storeMsg?.message) return storeMsg.message
      // Fallback: buscar en Supabase
      if (!supabase) return undefined
      try {
        const { data } = await supabase
          .from('mensajes_wa')
          .select('texto')
          .eq('msg_id', key.id)
          .eq('numero', numero)
          .maybeSingle()
        if (data?.texto) return { conversation: data.texto }
      } catch {}
      return undefined
    },
  })

  // Cache mínima en Map (makeInMemoryStore eliminado en Baileys 6.7.x)
  const store = null

  sesiones.get(numero).socket = sock

  sock.ev.on('creds.update', saveCreds)

  sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
    const entrada = sesiones.get(numero)
    if (!entrada) return

    if (qr) {
      entrada.qr     = qr
      entrada.status = 'esperando_qr'
      try {
        const qrPng = await QRCode.toDataURL(qr)
        broadcast({ tipo: 'wa:qr', numero, sede, qr: qrPng })
      } catch {
        broadcast({ tipo: 'wa:qr', numero, sede, qr })
      }
      console.log(`[WA] QR generado para ${numero} (${sede})`)
    }

    if (connection === 'connecting') {
      broadcast({ tipo: 'wa:status', numero, sede, status: 'conectando' })
      console.log('[WA] QR escaneado, conectando: ' + numero)
    }

    if (connection === 'open') {
      entrada.status = 'conectado'
      entrada.qr     = null
      _reconnectAttempts.delete(numero)
      _badSessionAttempts.delete(numero)
      _zombie503Attempts.delete(numero)
      broadcast({ tipo: 'wa:status', numero, sede, status: 'conectado' })
      // ── WA_CONN_OPEN ──────────────────────────────────────────────────────
      const _inc      = _incidents.get(numero)
      const _downtime = _inc ? Date.now() - _inc.closedAt : null
      _logConnEvent('WA_CONN_OPEN', {
        numero, sede,
        incidentId: _inc?.incidentId ?? null,
        downtimeMs: _downtime,
        metadata: { source: _inc ? 'reconnect' : 'initial' },
      })
      _incidents.delete(numero)
      _connectedAt.set(numero, Date.now())
      _msgCounters.set(numero, { sent: 0, recv: 0 })
      // Limpiar flag de degraded previo — nueva conexión, evaluación fresca
      if (entrada._degradedEmittedAt) delete entrada._degradedEmittedAt
      // Zombie v2: nueva generación de socket — señales operativas en blanco
      const _prevGen = _socketGen.get(numero)?.gen ?? 0
      _socketGen.set(numero, { gen: _prevGen + 1, openAt: Date.now() })
      _zombieSignals.delete(numero)
      if (entrada._zombieV2EmittedAt) delete entrada._zombieV2EmittedAt
      // Verificación diferida de zombie: 10 min y 30 min post-OPEN
      // (el patrón observado: badSession cada ~50 min → detectar en el siguiente ciclo)
      setTimeout(() => _checkSessionDegraded(numero, sede), SESSION_DEGRADED_CHECK_MS)
      setTimeout(() => _checkSessionDegraded(numero, sede), SESSION_DEGRADED_CHECK_MS * 3)
      // Rotación preventiva (piloto Megamall): ventana 42-46 min + jitter
      _scheduleProactiveRotation(numero, sede, _connectedAt.get(numero))
      // Zombie alive: si a los 45 min no llegó nada → slot zombie → rotar
      _scheduleZombieAliveCheck(numero, sede, _connectedAt.get(numero))
      // socketRecovered: marcar fase 1 del recovery si hay pendiente
      if (_recoveryPending.has(numero)) {
        const _rp = _recoveryPending.get(numero)
        _rp.socketRecoveredAt = Date.now()
        _waLog('WA_RECOVERY_SOCKET_OPEN', { numero, sede,
          is_proactive: !!_rp.isProactive,
          downtime_ms:  _downtime,
        })
        broadcast({ tipo: 'wa:recovery_socket_open', numero, sede,
          is_proactive: !!_rp.isProactive, downtime_ms: _downtime })
      }
      // ─────────────────────────────────────────────────────────────────────
      _waLog('CONN', { numero, sede, evento: 'conectado' })
      await _upsertSesion(numero, sede, 'conectado')
      // Arrancar heartbeat del lock Redis
      if (entrada.lockOwner && !entrada.heartbeatInterval) {
        entrada.heartbeatInterval = _startHeartbeat(numero, entrada.lockOwner)
      }
      // Precargar mapeo lid→phone desde wa_identidades + wa_contact_jids (persiste entre reinicios)
      if (supabase) {
        try {
          const { data: rows } = await supabase
            .from('wa_identidades').select('lid, telefono')
          for (const r of rows || []) {
            const ph = r.telefono.length === 10 ? '57' + r.telefono : r.telefono
            entrada.lidToPhone.set(r.lid, ph)
            entrada.phoneToLid.set(ph, r.lid)
          }
          if (rows?.length) console.log(`[WA] ${rows.length} identidad(es) lid↔phone precargadas desde wa_identidades para ${numero}`)
        } catch(e) {
          console.error('[WA] Error precargando wa_identidades:', e.message)
        }
        // También cargar desde wa_contact_jids (unificaciones manuales que no están en wa_identidades)
        try {
          const { data: jidRows } = await supabase.from('wa_contact_jids')
            .select('jid, jid_type, contact_id').eq('numero_sesion', numero)
          if (jidRows?.length) {
            const byContact = new Map()
            for (const r of jidRows) {
              if (!byContact.has(r.contact_id)) byContact.set(r.contact_id, {})
              if (r.jid_type === 'phone') byContact.get(r.contact_id).phone = r.jid
              else if (r.jid_type === 'lid') byContact.get(r.contact_id).lid = r.jid
            }
            let added = 0
            for (const [, pair] of byContact) {
              if (pair.phone && pair.lid && !entrada.lidToPhone.has(pair.lid)) {
                entrada.lidToPhone.set(pair.lid, pair.phone)
                entrada.phoneToLid.set(pair.phone, pair.lid)
                added++
              }
            }
            if (added) console.log(`[WA] ${added} mapeo(s) lid↔phone adicionales precargados desde wa_contact_jids para ${numero}`)
          }
        } catch(e) {
          console.error('[WA] Error precargando wa_contact_jids:', e.message)
        }
      }
      // Reconciliación al reconectar: espera 10s para que Baileys entregue
      // primero los messages.update pendientes de la reconexión.
      setTimeout(() => _reconciliarSesion(numero, { source: 'reconnect' }).catch(() => {}), 10_000)
      // Drenar outbox: mensajes que se encolaron mientras la sesión estaba caída.
      // 5s de espera para que el socket esté estable antes del primer sendMessage.
      setTimeout(() => _drainOutbox(numero, sede).catch(() => {}), 5_000)
      // Intervalo periódico por sesión — se cancela al desconectar
      if (entrada.reconcileInterval) clearInterval(entrada.reconcileInterval)
      entrada.reconcileInterval = setInterval(() => {
        _reconciliarSesion(numero, { source: 'periodic' }).catch(() => {})
        // Chequeo de zombie integrado: evalúa degradación en cada ciclo de reconciliación
        _checkSessionDegraded(numero, sede)
      }, RECONCILE_INTERVAL_MS)
    }

    if (connection === 'close') {
      const codigo    = lastDisconnect?.error?.output?.statusCode
      const motivo    = lastDisconnect?.error?.message || 'sin detalle'
      const razon     = DR_NAMES[codigo] || `desconocido_${codigo}`
      const lockOwner = entrada.lockOwner

      // Detener heartbeat y reconciliación
      if (entrada.heartbeatInterval) {
        clearInterval(entrada.heartbeatInterval)
        entrada.heartbeatInterval = null
      }
      if (entrada.reconcileInterval) {
        clearInterval(entrada.reconcileInterval)
        entrada.reconcileInterval = null
      }

      // ── WA_CONN_CLOSED ────────────────────────────────────────────────────
      const _incId     = randomUUID()
      const _closedAt  = Date.now()
      const _prevConn  = _connectedAt.get(numero)
      const _connDurMs = _prevConn ? _closedAt - _prevConn : null
      const _ctrs      = _msgCounters.get(numero) ?? { sent: 0, recv: 0 }
      _incidents.set(numero, { incidentId: _incId, closedAt: _closedAt })
      // Zombie v2: registrar 428 con nº de generación para Family B del check posterior
      if (codigo === DisconnectReason.connectionClosed) {
        const _z2Gen  = _socketGen.get(numero)?.gen ?? 0
        const _z2h428 = _428GenHist.get(numero) ?? []
        _z2h428.push({ ts: _closedAt, gen: _z2Gen })
        _428GenHist.set(numero, _z2h428.filter(e => _closedAt - e.ts < 2 * 60 * 60_000))
      }
      _logConnEvent('WA_CONN_CLOSED', {
        numero, sede,
        incidentId: _incId,
        statusCode: codigo,
        reason: razon,
        errorMessage: motivo,
        connectedDurationMs: _connDurMs,
        msgSent: _ctrs.sent,
        msgRecv: _ctrs.recv,
        metadata: { motivo },
      })
      // ─────────────────────────────────────────────────────────────────────
      _waLog('CONN', { numero, sede, evento: 'cerrado', codigo, razon, motivo })

      // ── 1a. badSession (500): reintentar hasta 2 veces antes de exigir QR ──
      if (codigo === 500) {
        // Registrar en historial de degradación (persiste entre OPENs exitosos)
        // para que _checkSessionDegraded pueda detectar el patrón zombie estructural.
        const _bsHist = _badSessionHistory.get(numero) ?? []
        _bsHist.push({ ts: Date.now(), msgRecv: _ctrs.recv, msgSent: _ctrs.sent })
        // Retener solo lo que cabe en la ventana extendida (2× para diagnóstico histórico)
        _badSessionHistory.set(numero, _bsHist.filter(h => Date.now() - h.ts < SESSION_DEGRADED_WINDOW_MS * 2))

        const intentosBad = (_badSessionAttempts.get(numero) || 0) + 1
        _badSessionAttempts.set(numero, intentosBad)
        const MAX_BAD_SESSION = 2
        if (intentosBad <= MAX_BAD_SESSION) {
          // Delay 10s base + jitter 0-5s por sesión — reduce downtime (antes 30s fijo)
          // y desincroniza oleadas cuando múltiples sesiones caen simultáneamente
          const delay = 10_000 + Math.floor(Math.random() * 5_000)
          _waLog('CONN', { numero, evento: 'bad_session_reintento', intento: intentosBad, max: MAX_BAD_SESSION, accion: `reconectar_${Math.round(delay/1000)}s` })
          _logConnEvent('WA_CONN_RECONNECTING', {
            numero, sede,
            statusCode: codigo, reason: razon,
            retryAttempt: intentosBad, scheduledDelayMs: delay,
            metadata: { path: 'bad_session' },
          })
          _cooldowns.set(numero, Date.now() + delay)
          entrada.status = 'reconectando'
          broadcast({ tipo: 'wa:status', numero, sede, status: 'reconectando' })
          sesiones.delete(numero)
          await _releaseLock(numero, lockOwner)
          setTimeout(() => iniciarSesion(numero, sede), delay)
          return
        }
        // Superó los reintentos → archivos genuinamente corruptos, pedir QR
        _badSessionAttempts.delete(numero)
        const sessionPath = path.join(SESSIONS_DIR, numero)
        try { rmSync(sessionPath, { recursive: true, force: true }) } catch {}
        _waLog('CONN', { numero, evento: 'sesion_invalidada', codigo, razon, accion: 'escanear_qr_nuevo' })
        _cooldowns.set(numero, Date.now() + 60_000)
        _reconnectAttempts.delete(numero)
        entrada.status = 'desconectado'
        broadcast({ tipo: 'wa:status', numero, sede, status: 'desconectado', codigo })
        await _upsertSesion(numero, sede, 'desconectado')
        sesiones.delete(numero)
        await _releaseLock(numero, lockOwner)
        return
      }

      // ── 1b. Clasificación granular 401 / 403 ─────────────────────────────────
      // Política basada en evidencia Sep 10-20 (ver constante TERMINALES_401):
      //   401 "conflict"           → terminal: 0/2 backoffs exitosos en producción
      //   401 "Connection Failure" → terminal: solo aparece como artefacto del conflict backoff
      //   401 "Intentional Logout" → terminal: usuario revocó acceso intencionalmente
      //   403 forbidden            → terminal: cuenta bloqueada (sin cambio respecto a antes)
      //   401 otro motivo          → backoff conservador hasta tener evidencia suficiente
      // 440 (connectionReplaced) no entra aquí — cae al backoff por diseño

      let _401clasificacion = null
      if (codigo === DisconnectReason.loggedOut) {
        const _ml = motivo.toLowerCase()
        if      (_ml.includes('conflict'))           _401clasificacion = 'conflict'
        else if (_ml.includes('connection failure')) _401clasificacion = 'connection_failure'
        else if (_ml.includes('intentional logout')) _401clasificacion = 'intentional_logout'
        else                                         _401clasificacion = 'unknown'
      }

      const requiereQR = (
           codigo === DisconnectReason.forbidden
        || (codigo === DisconnectReason.loggedOut && TERMINALES_401.has(_401clasificacion))
      )

      if (requiereQR) {
        const sessionPath = path.join(SESSIONS_DIR, numero)
        try { rmSync(sessionPath, { recursive: true, force: true }) } catch {}
        _waLog('CONN', {
          numero, evento: 'sesion_invalidada',
          codigo, razon,
          motivo_exacto:  motivo,
          clasificacion:  _401clasificacion ?? 'forbidden_403',
          accion:         'escanear_qr_nuevo',
        })
        _cooldowns.set(numero, Date.now() + 60_000)
        _reconnectAttempts.delete(numero)
        entrada.status = 'desconectado'
        broadcast({ tipo: 'wa:status', numero, sede, status: 'desconectado', codigo })
        await _upsertSesion(numero, sede, 'desconectado')
        sesiones.delete(numero)
        await _releaseLock(numero, lockOwner)
        return
      }

      // 401 con motivo desconocido: log explícito antes de caer al backoff
      if (codigo === DisconnectReason.loggedOut && _401clasificacion === 'unknown') {
        _waLog('CONN', {
          numero, evento: '401_desconocido_backoff',
          motivo_exacto:  motivo,
          clasificacion:  'unknown',
          accion:         'backoff_conservador',
          nota:           'motivo no clasificado — backoff activo hasta tener evidencia',
        })
      }

      // ── 2. restartRequired (515): recrear socket inmediatamente, creds intactas ──
      if (codigo === DisconnectReason.restartRequired) {
        _waLog('CONN', { numero, evento: 'restart_required', accion: 'recrear_socket_500ms' })
        _logConnEvent('WA_CONN_RECONNECTING', {
          numero, sede,
          statusCode: codigo, reason: razon,
          retryAttempt: 1, scheduledDelayMs: 500,
          metadata: { path: 'restart_required' },
        })
        sesiones.delete(numero)
        await _releaseLock(numero, lockOwner)
        setTimeout(() => iniciarSesion(numero, sede), 500)
        return
      }

      // ── 2.5. Zombie: dar tiempo a WA para limpiar el slot ───────────────────
      // recv=0+sent=0 al cierre = sesión que nunca enrutó mensajes (slot zombie).
      // Reconectar en 3s reasigna el mismo slot sin que WA lo haya limpiado.
      // Aplica a: 503 "Stream Errored", 428 "Connection Terminated", 515 "restart required" sin tráfico.
      // (428 con recv>0 = proactive rotation sana → queda excluida por la condición)
      // Delay escalante: 30–45s → 60–90s → 2–3min → 5min (cap).
      if ((codigo === 503 || codigo === 428 || codigo === 515) && _ctrs.recv === 0 && _ctrs.sent === 0) {
        const zombieIntento = (_zombie503Attempts.get(numero) || 0) + 1
        _zombie503Attempts.set(numero, zombieIntento)
        const baseDelay = Math.min(30_000 * Math.pow(2, zombieIntento - 1), 5 * 60_000)
        const delay = Math.round(baseDelay * (0.8 + Math.random() * 0.4))
        _waLog('CONN', { numero, sede, evento: 'zombie_slow_retry',
          codigo, intento: zombieIntento, delay_seg: Math.round(delay / 1000) })
        _logConnEvent('WA_CONN_RECONNECTING', {
          numero, sede, statusCode: codigo, reason: razon,
          retryAttempt: zombieIntento, scheduledDelayMs: delay,
          metadata: { path: 'zombie' },
        })
        entrada.status = 'reconectando'
        broadcast({ tipo: 'wa:status', numero, sede, status: 'reconectando', codigo })
        await _upsertSesion(numero, sede, 'reconectando')
        sesiones.delete(numero)
        await _releaseLock(numero, lockOwner)
        setTimeout(() => iniciarSesion(numero, sede), delay)
        return
      }

      // ── 3. Contador de intentos persistente entre reconexiones ──
      const MAX_RECONEXIONES = 5
      const intentos = (_reconnectAttempts.get(numero) || 0) + 1
      _reconnectAttempts.set(numero, intentos)

      // ── 4. Circuit breaker — demasiadas desconexiones en ventana de tiempo ──
      const cbActivado = _circuitBreakerCheck(numero)
      if (cbActivado) {
        _waLog('CB', { numero, evento: 'activado', desconexiones: CB_MAX_DISCONNECTS, ventana_min: CB_WINDOW_MS / 60000, pausa_min: CB_PAUSE_MS / 60000 })
        _cooldowns.set(numero, Date.now() + CB_PAUSE_MS)
        _reconnectAttempts.delete(numero)
        entrada.status = 'desconectado'
        broadcast({ tipo: 'wa:status', numero, sede, status: 'desconectado', codigo })
        await _upsertSesion(numero, sede, 'desconectado')
        sesiones.delete(numero)
        await _releaseLock(numero, lockOwner)
        return
      }

      // ── 5. Máximo de intentos: pausar sin borrar archivos ──
      const agotar = intentos > MAX_RECONEXIONES
      if (agotar) {
        _waLog('CONN', { numero, evento: 'max_reconexiones', intentos, max: MAX_RECONEXIONES, accion: 'pausado_reconectar_desde_panel' })
        _cooldowns.set(numero, Date.now() + 120_000)
        _reconnectAttempts.delete(numero)
        entrada.status = 'desconectado'
        broadcast({ tipo: 'wa:status', numero, sede, status: 'desconectado', codigo })
        await _upsertSesion(numero, sede, 'desconectado')
        sesiones.delete(numero)
        await _releaseLock(numero, lockOwner)
        return
      }

      // ── 6. Reconexión con backoff exponencial + jitter ±20% ──
      const jitter = 0.8 + Math.random() * 0.4
      const delay  = Math.round(Math.min(3000 * Math.pow(2, intentos - 1), 60_000) * jitter)
      _waLog('RECONN', { numero, sede, codigo, razon, intento: intentos, max: MAX_RECONEXIONES, delay_seg: (delay / 1000).toFixed(1) })
      _logConnEvent('WA_CONN_RECONNECTING', {
        numero, sede,
        statusCode: codigo, reason: razon,
        retryAttempt: intentos, scheduledDelayMs: delay,
        metadata: { path: 'backoff' },
      })

      entrada.status = 'reconectando'
      broadcast({ tipo: 'wa:status', numero, sede, status: 'reconectando', codigo })
      await _upsertSesion(numero, sede, 'reconectando')
      sesiones.delete(numero)
      await _releaseLock(numero, lockOwner)
      setTimeout(() => iniciarSesion(numero, sede), delay)
    }
  })

  async function _registrarLidMapping(entrada, c) {
    if (!c.id || !c.id.endsWith('@s.whatsapp.net') || !c.lid) return
    const phone = _phoneDesdeJid(c.id)
    const lid   = _phoneDesdeJid(c.lid)
    if (!phone || !lid) return
    entrada.lidToPhone.set(lid, phone)
    if (entrada.phoneToLid) entrada.phoneToLid.set(phone, lid)
    // Notificar a mensajes que estaban esperando resolución de este lid
    if (_pendingLidResolutions.has(lid)) {
      for (const resolve of _pendingLidResolutions.get(lid)) resolve(phone)
      _pendingLidResolutions.delete(lid)
    }
    if (supabase) {
      try {
        // Persistir en wa_identidades — fuente de verdad lid↔teléfono, sin depender del esquema de clientes
        await supabase.from('wa_identidades')
          .upsert({ lid, telefono: phone, numero_sesion: numero }, { onConflict: 'lid' })

        // Migrar mensajes y asignaciones que llegaron bajo el lid antes de resolverlo
        const { count } = await supabase.from('mensajes_wa')
          .select('id', { count: 'exact', head: true })
          .eq('numero', numero).eq('contacto', lid)
        if (count) {
          // Guard: si phone ya tiene mensajes de otro contacto, no fusionar automáticamente
          if (await _checkIdentityConflict(numero, sede, lid, phone)) return
          // Rescatar asignación activa del lid ANTES de desactivarla para transferirla al número real
          const { data: asigLid } = await supabase.from('asignaciones_wa')
            .select('asesor, estado')
            .eq('numero', numero).eq('contacto', lid).eq('activo', true)
            .maybeSingle()
          await supabase.from('mensajes_wa').update({ contacto: phone }).eq('numero', numero).eq('contacto', lid)
          await supabase.from('asignaciones_wa').update({ activo: false }).eq('numero', numero).eq('contacto', lid)
          if (asigLid?.asesor) {
            await supabase.from('asignaciones_wa').upsert(
              { numero, contacto: phone, asesor: asigLid.asesor, estado: asigLid.estado || 'asignado', activo: true },
              { onConflict: 'numero,contacto' }
            )
          }
          broadcast({ tipo: 'wa:merge', numero, sede, lidPhone: lid, realPhone: phone })
          console.log('[WA] IDENTITY_LINKED ' + count + ' mensajes de ' + lid + ' → ' + phone)
        }
      } catch(e) {
        console.error('[WA] Error procesando lid:', e.message)
      }
    }
  }

  sock.ev.on('contacts.upsert', async (contacts) => {
    const entrada = sesiones.get(numero)
    if (!entrada) return
    for (const c of contacts) {
      await _registrarLidMapping(entrada, c)
      if (!_jidValido(c.id)) continue
      const phone = _phoneDesdeJid(c.id)
      const name  = c.name || c.notify || null
      if (!name) continue
      entrada.contactos.set(phone, name)
      broadcast({ tipo: 'wa:contacto', numero, sede, phone, name })
    }
  })

  sock.ev.on('contacts.update', async (updates) => {
    const entrada = sesiones.get(numero)
    if (!entrada) return
    for (const c of updates) {
      await _registrarLidMapping(entrada, c)
      if (!_jidValido(c.id)) continue
      const phone = _phoneDesdeJid(c.id)
      const name  = c.name || c.notify || null
      if (!name) continue
      entrada.contactos.set(phone, name)
      broadcast({ tipo: 'wa:contacto', numero, sede, phone, name })
    }
  })

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') {
      _waLog('INBOUND_BATCH_SKIPPED', { sessionId: numero, type, count: messages?.length })
      return
    }
    for (const msg of messages) {
      try {
      const remitente = msg.key.remoteJid
      const _msgKeys  = msg.message ? Object.keys(msg.message) : []
      _waLog('INBOUND_MSG', {
        sessionId:      numero,
        msgId:          msg.key.id,
        remoteJid:      remitente,
        fromMe:         !!msg.key.fromMe,
        isLid:          !!remitente?.endsWith('@lid'),
        messageKeys:    _msgKeys,
        timestamp:      msg.messageTimestamp,
        hasText:        !!( msg.message?.conversation || msg.message?.extendedTextMessage?.text ),
        hasEditedMsg:   !!msg.message?.editedMessage,
        protocolMsgType: msg.message?.protocolMessage?.type ?? null,
      })
      if (!_jidValido(remitente)) {
        _waLog('INBOUND_SKIPPED', { sessionId: numero, msgId: msg.key.id, remoteJid: remitente, reason: 'invalid_jid' })
        continue
      }

      const fromMe  = !!msg.key.fromMe

      // ── Detección de fallo de descifrado Signal (per-peer) ─────────────
      // msg.message === null indica que Baileys no pudo descifrar el mensaje.
      // Solo evidencia directa — sin atribución heurística desde stderr.
      if (!fromMe) {
        if (msg.message == null) {
          _waLog('INBOUND_SKIPPED', { sessionId: numero, msgId: msg.key.id, remoteJid: remitente, reason: 'decrypt_fail' })
          _onSignalDecryptFail(numero, remitente)
          continue
        }
        // Mensaje descifrado correctamente → confirmar recovery si aplica
        _onSignalRecovered(numero, remitente)
        // Contabilizar mensajes entrantes para estadísticas de conexión
        const _mcr = _msgCounters.get(numero); if (_mcr) _mcr.recv++
        // Slot confirmado sano → resetear contador zombie_alive (evita delay escalado innecesario)
        if (_zombieAliveAttempts.has(numero)) _zombieAliveAttempts.delete(numero)

        // trafficConfirmed: primer entrante tras recovery (fase 2 — TTF real)
        if (_recoveryPending.has(numero)) {
          const rec   = _recoveryPending.get(numero)
          _recoveryPending.delete(numero)
          const ttfMs = Date.now() - rec.startedAt
          _logConnEvent('WA_RECOVERY_TRAFFIC_CONFIRMED', {
            numero, sede,
            msgSent: _msgCounters.get(numero)?.sent ?? 0,
            msgRecv: _msgCounters.get(numero)?.recv ?? 0,
            metadata: {
              time_to_first_incoming_ms: ttfMs,
              is_proactive:              !!rec.isProactive,
              socket_recovered_at:       rec.socketRecoveredAt ? new Date(rec.socketRecoveredAt).toISOString() : null,
              open_at:                   rec.openAt ? new Date(rec.openAt).toISOString() : null,
              snapshot_at_recovery:      rec.snapshot,
              first_msg_jid:             remitente,
            },
          })
          broadcast({ tipo: 'wa:recovery_complete', numero, sede,
            ttf_ms: ttfMs, is_proactive: !!rec.isProactive })
        }
      }

      // ── Reacciones ─────────────────────────────────────────────────────
      const reaccion = msg.message?.reactionMessage
      if (reaccion) {
        const targetMsgId = reaccion.key?.id
        const emoji       = reaccion.text || ''  // '' = quitar reacción
        const reactor     = fromMe ? 'asesor' : 'cliente'
        const phone       = _phoneDesdeJid(remitente)
        _waLog('INBOUND_REACTION', { sessionId: numero, msgId: msg.key.id, remoteJid: remitente, fromMe, targetMsgId, hasEmoji: !!emoji })
        if (targetMsgId && supabase) {
          try {
            const { data: row } = await supabase.from('mensajes_wa')
              .select('id, reactions').eq('msg_id', targetMsgId).single()
            if (row) {
              const newReactions = { ...(row.reactions || {}) }
              if (emoji) newReactions[reactor] = emoji
              else delete newReactions[reactor]
              await supabase.from('mensajes_wa').update({ reactions: newReactions }).eq('id', row.id)
              broadcast({ tipo: 'wa:reaccion', numero, contacto: phone, targetMsgId, reactor, emoji })
            }
          } catch (e) {
            console.error('[WA] Error guardando reacción:', e.message)
          }
        }
        _waLog('INBOUND_SKIPPED', { sessionId: numero, msgId: msg.key.id, remoteJid: remitente, reason: 'reaction' })
        continue  // no procesar como mensaje normal
      }
      // ── Mensajes editados ─────────────────────────────────────────────
      // Formato 1: editedMessage wrapper (cliente edita desde app WA)
      // msg.message = { editedMessage: { message: { protocolMessage: { type:14, key:{id}, editedMessage:{conversation} } } } }
      if (msg.message?.editedMessage) {
        const ew = msg.message.editedMessage
        const innerProto = ew.message?.protocolMessage
        const originalMsgId = innerProto?.key?.id || null
        const innerM = extractMessageContent(innerProto?.editedMessage) || innerProto?.editedMessage || ew.message || {}
        const textoEditado = innerM.conversation || innerM.extendedTextMessage?.text || null
        const _peRaw = _phoneDesdeJid(remitente)
        const _peEntrada = sesiones.get(numero)
        const phoneEdit = (remitente.endsWith('@lid') && _peEntrada?.lidToPhone?.get(_peRaw)) || _peRaw
        _waLog('EDIT_RECEIVED', { sessionId: numero, format: 'wrapper', msgId: msg.key.id, remoteJid: remitente, fromMe, originalMsgId })
        if (originalMsgId && textoEditado) {
          _waLog('EDIT_PARSE_OK', { sessionId: numero, format: 'wrapper', originalMsgId, extractedTextLength: textoEditado.length })
        } else {
          _waLog('EDIT_PARSE_FAILED', { sessionId: numero, format: 'wrapper', msgId: msg.key.id, originalMsgId, hasText: !!textoEditado })
        }
        if (originalMsgId && textoEditado && supabase) {
          try {
            const { data: _ued } = await supabase.from('mensajes_wa').update({ texto: textoEditado, editado: true }).eq('msg_id', originalMsgId).select('id')
            if (_ued?.length > 0) {
              _waLog('EDIT_DB_UPDATED', { sessionId: numero, format: 'wrapper', originalMsgId })
            } else {
              _waLog('EDIT_TARGET_NOT_FOUND', { sessionId: numero, format: 'wrapper', originalMsgId })
            }
            broadcast({ tipo: 'wa:msg_edit', numero, contacto: phoneEdit, msgId: originalMsgId, textoNuevo: textoEditado })
          } catch (e) { console.error('[WA] Error guardando edicion wrapper:', e.message) }
        }
        continue
      }

      // Formato 2: protocolMessage.type === 14 directo en upsert (asesor edita desde celular, fromMe:true)
      const protoMsg = msg.message?.protocolMessage
      // Saltar protocolMessages que no son ediciones (type 17 sync, etc.)
      if (protoMsg && !(protoMsg.type === 14 && protoMsg.editedMessage)) {
        _waLog('INBOUND_SKIPPED', { sessionId: numero, msgId: msg.key.id, remoteJid: remitente, reason: 'protocol_message', protocolType: protoMsg.type })
        continue
      }
      if (protoMsg?.type === 14 && protoMsg?.editedMessage) {
        const originalMsgId = protoMsg.key?.id
        const editM = extractMessageContent(protoMsg.editedMessage) || protoMsg.editedMessage || {}
        const textoEditado = editM.conversation || editM.extendedTextMessage?.text || null
        const _pe2Raw = _phoneDesdeJid(remitente)
        const _pe2Entrada = sesiones.get(numero)
        const phoneEdit = (remitente.endsWith('@lid') && _pe2Entrada?.lidToPhone?.get(_pe2Raw)) || _pe2Raw
        _waLog('EDIT_RECEIVED', { sessionId: numero, format: 'proto14_upsert', msgId: msg.key.id, remoteJid: remitente, fromMe, originalMsgId })
        if (originalMsgId && textoEditado) {
          _waLog('EDIT_PARSE_OK', { sessionId: numero, format: 'proto14_upsert', originalMsgId, extractedTextLength: textoEditado.length })
        } else {
          _waLog('EDIT_PARSE_FAILED', { sessionId: numero, format: 'proto14_upsert', msgId: msg.key.id, originalMsgId, hasText: !!textoEditado })
        }
        if (originalMsgId && textoEditado && supabase) {
          try {
            const { data: _ued2 } = await supabase.from('mensajes_wa').update({ texto: textoEditado, editado: true }).eq('msg_id', originalMsgId).select('id')
            if (_ued2?.length > 0) {
              _waLog('EDIT_DB_UPDATED', { sessionId: numero, format: 'proto14_upsert', originalMsgId })
            } else {
              _waLog('EDIT_TARGET_NOT_FOUND', { sessionId: numero, format: 'proto14_upsert', originalMsgId })
            }
            broadcast({ tipo: 'wa:msg_edit', numero, contacto: phoneEdit, msgId: originalMsgId, textoNuevo: textoEditado })
          } catch (e) { console.error('[WA] Error guardando edicion:', e.message) }
        }
        continue  // no procesar como mensaje normal
      }
      // ───────────────────────────────────────────────────────────────────

      // Saltar mensajes internos de WA que acompañan ediciones del cliente
      if (msg.message?.secretEncryptedMessage) {
        _waLog('INBOUND_SKIPPED', { sessionId: numero, msgId: msg.key.id, remoteJid: remitente, reason: 'secret_encrypted' })
        continue
      }

      // extractMessageContent desenvuelve wrappers de Baileys (viewOnce, ephemeral, edited, etc.)
      // evitando que mensajes de texto lleguen como '[multimedia]' por estar anidados
      const m = extractMessageContent(msg.message) || msg.message || {}
      // Si el mensaje no tiene contenido real (solo messageContextInfo/secretEncryptedMessage), saltar.
      // - messageContextInfo: metadata interna de WA
      // - secretEncryptedMessage: mensaje cifrado que WA envía junto a ediciones del cliente
      const _SKIP_KEYS = new Set(['messageContextInfo', 'secretEncryptedMessage'])
      if (!Object.keys(m).some(k => !_SKIP_KEYS.has(k))) {
        _waLog('INBOUND_SKIPPED', { sessionId: numero, msgId: msg.key.id, remoteJid: remitente, reason: 'empty_message', messageKeys: Object.keys(m) })
        continue
      }
      // Catch-all: si extractMessageContent devolvio un protocolMessage type 14, es una edicion
      // (puede ocurrir si el edit llego envuelto en viewOnce u otro wrapper no anticipado)
      if (m.protocolMessage?.type === 14 && m.protocolMessage?.editedMessage) {
        const innerProto = m.protocolMessage
        const originalMsgId = innerProto.key?.id || null
        const innerM = extractMessageContent(innerProto.editedMessage) || innerProto.editedMessage || {}
        const textoEditado = innerM.conversation || innerM.extendedTextMessage?.text || null
        const _pe3Raw = _phoneDesdeJid(remitente)
        const _pe3Entrada = sesiones.get(numero)
        const phoneEdit = (remitente.endsWith('@lid') && _pe3Entrada?.lidToPhone?.get(_pe3Raw)) || _pe3Raw
        _waLog('EDIT_RECEIVED', { sessionId: numero, format: 'proto14_catchall', msgId: msg.key.id, remoteJid: remitente, fromMe, originalMsgId })
        if (originalMsgId && textoEditado) {
          _waLog('EDIT_PARSE_OK', { sessionId: numero, format: 'proto14_catchall', originalMsgId, extractedTextLength: textoEditado.length })
        } else {
          _waLog('EDIT_PARSE_FAILED', { sessionId: numero, format: 'proto14_catchall', msgId: msg.key.id, originalMsgId, hasText: !!textoEditado })
        }
        if (originalMsgId && textoEditado && supabase) {
          try {
            const { data: _ued3 } = await supabase.from('mensajes_wa').update({ texto: textoEditado, editado: true }).eq('msg_id', originalMsgId).select('id')
            if (_ued3?.length > 0) {
              _waLog('EDIT_DB_UPDATED', { sessionId: numero, format: 'proto14_catchall', originalMsgId })
            } else {
              _waLog('EDIT_TARGET_NOT_FOUND', { sessionId: numero, format: 'proto14_catchall', originalMsgId })
            }
            broadcast({ tipo: 'wa:msg_edit', numero, contacto: phoneEdit, msgId: originalMsgId, textoNuevo: textoEditado })
          } catch (e) { console.error('[WA] Error guardando edicion catch-all:', e.message) }
        }
        continue
      }
      const tipoMsg = m.imageMessage    ? 'imagen'
                  : m.videoMessage    ? 'video'
                  : m.audioMessage    ? (m.audioMessage.ptt ? 'voz' : 'audio')
                  : m.documentMessage ? 'documento'
                  : m.stickerMessage  ? 'sticker'
                  : 'mensaje'
      const texto = m.conversation
        || m.extendedTextMessage?.text
        || (m.imageMessage      ? '📷 Imagen'    + (m.imageMessage.caption      ? ': ' + m.imageMessage.caption      : '') : null)
        || (m.videoMessage      ? '🎥 Video'     + (m.videoMessage.caption      ? ': ' + m.videoMessage.caption      : '') : null)
        || (m.audioMessage      ? (m.audioMessage.ptt ? '🎤 Nota de voz' : '🎵 Audio') : null)
        || (m.documentMessage   ? '📄 ' + (m.documentMessage.fileName || 'Documento') : null)
        || (m.stickerMessage    ? '🎭 Sticker'   : null)
        || (m.locationMessage   ? '📍 Ubicacion' : null)
        || (m.contactMessage    ? '👤 Contacto'  : null)
        || '[multimedia]'
      // Extraer mensaje citado (reply)
      const _ctx = m.extendedTextMessage?.contextInfo
      const quotedMsgId  = _ctx?.stanzaId || null
      const quotedTexto  = quotedMsgId ? (_ctx.quotedMessage?.conversation || _ctx.quotedMessage?.extendedTextMessage?.text || '[Multimedia]') : null
      const quotedFromMe = quotedMsgId ? _sentMsgIds.has(quotedMsgId) : null

      const entrada2  = sesiones.get(numero)
      const lidPhone  = remitente.endsWith('@lid') ? _phoneDesdeJid(remitente) : null
      let phone
      if (lidPhone) {
        // Caso especial: eco de mensaje enviado desde Everest que regresó como @lid
        // → WA normalizó al JID de privacidad del contacto; usamos el mapeo msgId→phone
        // guardado en _pendingMsgToPhone para establecer lid→realPhone sin contacts.upsert
        const msgIdEco = msg.key.id
        if (fromMe && _pendingMsgToPhone.has(msgIdEco)) {
          const realPhone = _pendingMsgToPhone.get(msgIdEco)
          _pendingMsgToPhone.delete(msgIdEco)
          if (realPhone && realPhone !== lidPhone) {
            console.log('[WA] lid detectado por eco propio:', lidPhone, '→', realPhone)
            await _registrarLidMapping(entrada2, {
              id:  realPhone + '@s.whatsapp.net',
              lid: lidPhone  + '@lid',
            })
          }
          phone = realPhone || lidPhone
        } else {
          phone = await _resolverLid(entrada2, lidPhone, 1500)
          if (phone !== lidPhone) {
            _waLog('IDENTITY_RESOLVED', { sessionId: numero, msgId: msg.key.id, lidPhone, realPhone: phone, source: 'resolver_lid' })
            console.log('[WA] @lid resuelto: ' + lidPhone + ' → ' + phone)
            // Migrar mensajes y asignación activa de lid → número real en Supabase.
            // Esto garantiza que _loadAsignaciones() cargue el contacto correcto (número real)
            // y no sobreescriba la transferencia local que hace _onMerge en el frontend.
            // Guard: si phone ya tiene mensajes de otro contacto, mantener el mensaje bajo el lid
            if (await _checkIdentityConflict(numero, sede, lidPhone, phone)) {
              phone = lidPhone
            } else if (supabase) {
              try {
                const { data: asigLid } = await supabase.from('asignaciones_wa')
                  .select('asesor, estado')
                  .eq('numero', numero).eq('contacto', lidPhone).eq('activo', true)
                  .maybeSingle()
                // Migrar mensajes previos almacenados bajo el lid
                await supabase.from('mensajes_wa')
                  .update({ contacto: phone })
                  .eq('numero', numero).eq('contacto', lidPhone)
                if (asigLid) {
                  // Migrar asignación activa del lid al número real
                  await supabase.from('asignaciones_wa')
                    .update({ activo: false })
                    .eq('numero', numero).eq('contacto', lidPhone)
                  await supabase.from('asignaciones_wa').upsert(
                    { numero, contacto: phone, asesor: asigLid.asesor, estado: asigLid.estado || 'asignado', activo: true },
                    { onConflict: 'numero,contacto' }
                  )
                  console.log('[WA] Asignacion migrada lid→real: ' + lidPhone + ' → ' + phone + ' (asesor: ' + asigLid.asesor + ')')
                }
              } catch(e) {
                console.error('[WA] Error migrando lid→real en incoming:', e.message)
              }
              // Emitir wa:merge para limpiar conversación @lid residual en el frontend.
              // _onMerge en el frontend es idempotente: si la conv lid ya fue fusionada, no hace nada.
              broadcast({ tipo: 'wa:merge', numero, sede, lidPhone, realPhone: phone })
            }
          } else {
            _waLog('IDENTITY_RESOLVE_FAILED', { sessionId: numero, msgId: msg.key.id, lidPhone, source: 'resolver_lid' })
            console.log('[WA] @lid sin resolver: ' + lidPhone + ' — usando lid como contacto')
          }
        }
      } else {
        phone = _phoneDesdeJid(remitente)
      }
      const pushName = msg.pushName || entrada2?.contactos?.get(phone) || null
      const ts       = typeof msg.messageTimestamp === 'number'
        ? msg.messageTimestamp
        : Number(msg.messageTimestamp)

      const enviadoDesdeEverest = fromMe && msg.key.id && _sentMsgIds.has(msg.key.id)
      const desdeTelefono = fromMe && !enviadoDesdeEverest

      console.log(`[WA] ${fromMe ? `${numero} →` : `${remitente} →`} ${fromMe ? remitente : numero} (${sede})${desdeTelefono ? ' [celular]' : ''}: ${texto}`)

      if (enviadoDesdeEverest) {
        _sentMsgIds.delete(msg.key.id)
        // NO cancelar watchdog aquí — messages.upsert es el eco LOCAL de Baileys,
        // se dispara aunque la red esté caída y el mensaje nunca llegue a WA servers.
        // El watchdog se cancela en messages.update cuando WA servers confirman (status≥2).
      }

      // Descargar y subir media si aplica
      let mediaUrl = null
      const esMedia = tipoMsg !== 'mensaje'
      if (esMedia && supabase) {
        mediaUrl = await _subirMedia(entrada2.socket, msg, tipoMsg, msg.key.id, numero)
      }

      // contact_id live resolution — vincula mensajes a wa_contacts (dual-write LID si aplica)
      const _incomingContactId = await _liveResolveContactId(numero, phone).catch(() => null)

      // Identidad comercial — fire-and-forget, solo mensajes entrantes con JID resuelto
      if (_incomingContactId && !fromMe) {
        _lazyLinkCustomer(_incomingContactId, normalizarTelefono(phone))
        if (pushName) _syncPushName(_incomingContactId, pushName)
      }

      const esNuevo = await _guardarMensaje({
        numero,
        contacto:    phone,
        nombre:      fromMe ? null : pushName,
        texto,
        timestamp:   ts,
        saliente:    fromMe,
        msgId:       msg.key.id,
        desdeTelefono: desdeTelefono,
        tipo:        tipoMsg,
        mediaUrl,
        quotedMsgId,
        quotedTexto,
        quotedFromMe,
        contact_id:  _incomingContactId,
      })

      // Duplicado (replay de Baileys al reconectar) — no hacer broadcast ni efectos secundarios
      if (!esNuevo) {
        _waLog('INBOUND_SKIPPED', { sessionId: numero, msgId: msg.key.id, remoteJid: remitente, reason: 'duplicate', fromMe })
        continue
      }

      if (!enviadoDesdeEverest) {
        // Si era @lid: usar número real (@s.whatsapp.net) si se resolvió, o @lid si no
        const remitenteResuelto = lidPhone
          ? phone + (phone === lidPhone ? '@lid' : '@s.whatsapp.net')
          : remitente
        broadcast({ tipo: 'wa:mensaje', numero, sede, remitente: remitenteResuelto, fromMe, pushName, texto, timestamp: ts, msgId: msg.key.id, desdeTelefono: desdeTelefono || false, tipoMensaje: tipoMsg, mediaUrl, quotedMsgId, quotedTexto, quotedFromMe })

        // Identidad comercial en background — no bloquea el broadcast.
        // Resuelve clientes.nombre y emite wa:contacto solo si difiere del pushName.
        // Para contactos cacheados (ya vistos): resolución instantánea.
        // Para contactos nuevos: llega ~100-300ms después del mensaje, sin retrasar la entrega.
        if (!fromMe) {
          const _bPhone = phone, _bNum = numero, _bContactId = _incomingContactId
          ;(async () => {
            try {
              const id = await _resolveIdentidad(_bContactId, normalizarTelefono(_bPhone), pushName)
              if (id.display_name && id.display_name !== pushName) {
                broadcast({
                  tipo: 'wa:contacto', numero: _bNum,
                  phone: _bPhone,               // sin @, igual que la clave en _state.conv
                  name: id.display_name,
                  display_name:  id.display_name,
                  display_phone: id.display_phone,
                  customer_id:   id.customer_id,
                  fuente: 'identidad',
                })
              }
            } catch {}
          })()
        }
      }

      // Mensajes entrantes Y mensajes desde celular reactivan asignacion resuelta
      // Auto-respuesta: solo cuando el chat venía de 'resuelto' y es mensaje entrante puro
      if ((!fromMe || desdeTelefono) && supabase) {
        try {
          // Buscar por JID exacto primero; si no, buscar por contact_id (cubre LID↔phone mismo cliente)
          let asig = null
          const { data: asigDirect } = await supabase
            .from('asignaciones_wa')
            .select('id, estado')
            .eq('numero', numero)
            .eq('contacto', phone)
            .eq('activo', true)
            .eq('estado', 'resuelto')
            .maybeSingle()
          asig = asigDirect
          if (!asig && _incomingContactId) {
            const { data: asigByContact } = await supabase
              .from('asignaciones_wa')
              .select('id, estado, contacto')
              .eq('numero', numero)
              .eq('contact_id', _incomingContactId)
              .eq('activo', true)
              .eq('estado', 'resuelto')
              .maybeSingle()
            asig = asigByContact
          }
          if (asig) {
            await supabase.from('asignaciones_wa').update({ activo: false }).eq('id', asig.id)
            broadcast({ tipo: 'wa:liberacion', numero, contacto: phone })
            console.log('[WA] Chat ' + phone + ' reactivado como en_espera (era resuelto, asig.contacto=' + (asig.contacto ?? phone) + ')')
            if (!fromMe && !desdeTelefono) {
              // Pasar si era un @lid sin resolver al momento del mensaje
              const esLidSinResolver = !!lidPhone && !entrada2?.lidToPhone?.get(lidPhone)
              _enviarRespuestaInicial(numero, phone, sede, esLidSinResolver).catch(() => {})
            }
          }
        } catch(e) {
          console.error('[WA] Error reactivando asignacion:', e.message)
        }
      }
      } catch (err) {
        console.error('[WA] Error procesando mensaje:', err.message, msg?.key?.id)
      }
    }
  })

  // messages.update — ticks de estado (enviado, entregado, leído) y ediciones entrantes
  sock.ev.on('messages.update', async updates => {
    for (const { key, update } of updates) {
      _waLog('INBOUND_UPDATE', {
        sessionId: numero, msgId: key.id, remoteJid: key.remoteJid, fromMe: !!key.fromMe,
        hasEditedWrapper: !!update.message?.editedMessage,
        hasProtoEdit: !!(update.message?.protocolMessage?.type === 14),
        hasStatus: update.status != null,
      })
      // ── Mensajes editados (fromMe: false = cliente, fromMe: true = asesor desde celular) ──
      if (!key.fromMe || update.message?.editedMessage || update.message?.protocolMessage?.type === 14) {
        if (!_jidValido(key.remoteJid)) continue  // ignorar status@broadcast y broadcasts
        const editedWrapper = update.message?.editedMessage
        const protoEdit = update.message?.protocolMessage
        let originalMsgId = null
        let textoEditado = null
        let editFormat = null
        if (editedWrapper) {
          // Navegar igual que messages.upsert formato 1:
          // editedWrapper.message.protocolMessage.key.id = ID original
          // editedWrapper.message.protocolMessage.editedMessage = contenido nuevo
          editFormat = 'editedWrapper'
          const innerProto = editedWrapper.message?.protocolMessage
          originalMsgId = innerProto?.key?.id || key.id
          const innerM = extractMessageContent(innerProto?.editedMessage) || innerProto?.editedMessage || {}
          textoEditado = innerM.conversation || innerM.extendedTextMessage?.text || null
          // Fallback: el mensaje puede venir plano en editedWrapper.message
          if (!textoEditado) {
            const fb = extractMessageContent(editedWrapper.message) || editedWrapper.message || {}
            textoEditado = fb.conversation || fb.extendedTextMessage?.text || null
          }
        } else if (protoEdit?.type === 14 && protoEdit?.editedMessage) {
          editFormat = 'proto14_update'
          originalMsgId = protoEdit.key?.id
          const inner = extractMessageContent(protoEdit.editedMessage) || protoEdit.editedMessage || {}
          textoEditado = inner.conversation || inner.extendedTextMessage?.text || null
        }
        if (editFormat) {
          _waLog('EDIT_RECEIVED', { sessionId: numero, format: editFormat, msgId: key.id, remoteJid: key.remoteJid, fromMe: !!key.fromMe, originalMsgId })
          if (originalMsgId && textoEditado) {
            _waLog('EDIT_PARSE_OK', { sessionId: numero, format: editFormat, originalMsgId, extractedTextLength: textoEditado.length })
          } else {
            _waLog('EDIT_PARSE_FAILED', { sessionId: numero, format: editFormat, msgId: key.id, originalMsgId, hasText: !!textoEditado })
          }
        }
        if (originalMsgId && textoEditado && supabase) {
          const _updRaw = _phoneDesdeJid(key.remoteJid)
          const _updEntrada = sesiones.get(numero)
          const phoneEdit = (key.remoteJid.endsWith('@lid') && _updEntrada?.lidToPhone?.get(_updRaw)) || _updRaw
          try {
            const { data: _updRes } = await supabase.from('mensajes_wa').update({ texto: textoEditado, editado: true }).eq('msg_id', originalMsgId).select('id')
            if (_updRes?.length > 0) {
              _waLog('EDIT_DB_UPDATED', { sessionId: numero, format: editFormat, originalMsgId })
            } else {
              _waLog('EDIT_TARGET_NOT_FOUND', { sessionId: numero, format: editFormat, originalMsgId })
            }
            broadcast({ tipo: 'wa:msg_edit', numero, contacto: phoneEdit, msgId: originalMsgId, textoNuevo: textoEditado })
          } catch (e) { console.error('[WA] Error guardando edicion cliente:', e.message) }
        }
        continue
      }
      // solo ACKs de nuestros mensajes salientes
      if (!update.status || update.status < 2) continue
      const msgId  = key.id
      if (!msgId) continue
      const status = update.status // 2=sent 3=delivered 4=read 5=played
      applyMsgStatus(msgId, numero, status, { source: 'messages_update' })
    }
  })

  // message-receipt.update — receipts de entrega/lectura individuales.
  // Complementa messages.update: llega por la vía de receipt protocol (Signal) y es más
  // fiable para confirmar entrega al dispositivo (status=3) y lectura (status=4/5).
  sock.ev.on('message-receipt.update', updates => {
    for (const { key, receipt } of updates) {
      if (!key.fromMe || !key.id) continue
      const msgId = key.id

      // Determinar status y tipo de receipt
      let status      = 3
      let receiptType = 'delivered'
      let receiptAt   = null

      if (receipt.readTimestamp || receipt.type === 'read') {
        status      = 4
        receiptType = 'read'
        receiptAt   = receipt.readTimestamp
          ? new Date(receipt.readTimestamp * 1000).toISOString() : null
      } else if (receipt.type === 'played') {
        status      = 5
        receiptType = 'played'
        receiptAt   = receipt.receiptTimestamp
          ? new Date(receipt.receiptTimestamp * 1000).toISOString() : null
      } else {
        // delivered (default) — deliveredTimestamp o sin type específico
        receiptAt = receipt.deliveredTimestamp
          ? new Date(receipt.deliveredTimestamp * 1000).toISOString() : null
      }

      receiptAt = receiptAt || new Date().toISOString()
      _waLog('RECEIPT', { msgId, numero, receiptType, status, userJid: receipt.userJid })
      applyMsgStatus(msgId, numero, status, {
        source: 'message_receipt_update',
        receiptType,
        receiptAt,
      })
    }
  })

  // messages.reaction — reacciones entrantes y salientes (Baileys 6.x las extrae del upsert)
  sock.ev.on('messages.reaction', async (reactions) => {
    for (const { reaction, key: originalKey } of reactions) {
      try {
        const targetMsgId = originalKey?.id
        if (!targetMsgId) continue
        const emoji    = reaction.text || ''  // '' = quitar reacción
        const remJid   = reaction.key?.remoteJid || originalKey?.remoteJid
        if (!remJid || !_jidValido(remJid)) continue
        const fromMe   = !!reaction.key?.fromMe
        const reactor  = fromMe ? 'asesor' : 'cliente'
        const _rRaw    = _phoneDesdeJid(remJid)
        const _rEntrada = sesiones.get(numero)
        const phone    = (remJid.endsWith('@lid') && _rEntrada?.lidToPhone?.get(_rRaw)) || _rRaw
        if (supabase) {
          const { data: row } = await supabase.from('mensajes_wa')
            .select('id, reactions').eq('msg_id', targetMsgId).single()
          if (row) {
            const newReactions = { ...(row.reactions || {}) }
            if (emoji) newReactions[reactor] = emoji
            else delete newReactions[reactor]
            await supabase.from('mensajes_wa').update({ reactions: newReactions }).eq('id', row.id)
            broadcast({ tipo: 'wa:reaccion', numero, contacto: phone, targetMsgId, reactor, emoji })
          }
        }
      } catch (e) {
        console.error('[WA] Error guardando reaccion:', e.message)
      }
    }
  })

  // messages.delete — eliminaciones de mensajes (logging only)
  sock.ev.on('messages.delete', (items) => {
    try {
      const keys = Array.isArray(items)
        ? items.map(k => ({ msgId: k.id, remoteJid: k.remoteJid, fromMe: k.fromMe }))
        : (items?.keys ?? []).map(k => ({ msgId: k.id, remoteJid: k.remoteJid, fromMe: k.fromMe }))
      _waLog('INBOUND_DELETE', { sessionId: numero, count: keys.length, keys })
    } catch (e) {
      console.error('[WA] Error logging messages.delete:', e.message)
    }
  })
}

async function _enviarRespuestaInicial(numero, contacto, sede, esLidSinResolver = false) {
  if (!supabase) return
  try {
    // Buscar respuesta configurada para esta conexión
    const { data: cfg } = await supabase
      .from('config_conexiones_wa')
      .select('respuesta_inicial, activo')
      .eq('numero', numero)
      .maybeSingle()
    if (!cfg?.activo || !cfg?.respuesta_inicial?.trim()) {
      console.log(`[WA] Auto-respuesta omitida: config inactiva o sin texto (activo=${cfg?.activo})`)
      return
    }

    // Esperar 1.5s para que parezca natural
    await new Promise(r => setTimeout(r, 1500))

    const entrada = sesiones.get(numero)
    if (!entrada || entrada.status !== 'conectado') return

    // Resolver lid → teléfono real si aplica (el mapeo suele completarse durante el delay de 1.5s)
    const resolvedPhone = entrada.lidToPhone?.get(contacto) ?? contacto
    // Si era un @lid sin resolver y sigue sin resolver tras el delay, no enviar (JID inválido)
    if (esLidSinResolver && resolvedPhone === contacto) {
      console.log('[WA] Auto-respuesta omitida: @lid sin resolver tras delay:', contacto)
      return
    }
    // Usar LID si phoneToLid lo tiene — mismo comportamiento que sendMensaje.
    // Evita "Esperando mensaje" cuando el dispositivo opera con LID pero se envía a @s.whatsapp.net.
    const knownLid = entrada.phoneToLid?.get(resolvedPhone)
    const jid      = knownLid ? (knownLid + '@lid') : (resolvedPhone + '@s.whatsapp.net')
    const texto = cfg.respuesta_inicial.trim()
    const sent  = await entrada.socket.sendMessage(jid, { text: texto })
    const ts    = Math.floor(Date.now() / 1000)
    const msgId = sent?.key?.id || null
    if (msgId) _sentMsgIds.add(msgId)

    // Broadcast usa siempre el número canónico (@s.whatsapp.net), no el LID de envío.
    // Si se usara jid (@lid), el panel crearía un chat duplicado bajo el LID.
    broadcast({ tipo: 'wa:mensaje', numero, sede, remitente: resolvedPhone + '@s.whatsapp.net', fromMe: true,
                pushName: null, texto, timestamp: ts, msgId, asesor: null })
    await supabase.from('mensajes_wa').insert({
      numero, contacto, nombre: null, texto, timestamp: ts,
      saliente: true, desde_telefono: false, tipo: 'mensaje',
      ...(msgId ? { msg_id: msgId } : {}),
    })
    console.log('[WA] Respuesta inicial enviada a', resolvedPhone, '(contacto:', contacto, ') en sesion', numero)
  } catch(e) {
    console.error('[WA] Error enviando respuesta inicial:', e.message)
  }
}

export async function cerrarSesion(numero) {
  const sessionPath = path.join(SESSIONS_DIR, numero)
  try { rmSync(sessionPath, { recursive: true, force: true }) } catch {}
  console.log("[WA] Archivos de sesion eliminados:", sessionPath)
  const entrada = sesiones.get(numero)
  if (!entrada) {
    broadcast({ tipo: "wa:status", numero, status: "desconectado" })
    return
  }
  if (entrada.heartbeatInterval) {
    clearInterval(entrada.heartbeatInterval)
    entrada.heartbeatInterval = null
  }
  if (entrada.reconcileInterval) {
    clearInterval(entrada.reconcileInterval)
    entrada.reconcileInterval = null
  }
  try { await entrada.socket?.logout() } catch {}
  await _upsertSesion(numero, entrada.sede, "desconectado")
  sesiones.delete(numero)
  await _releaseLock(numero, entrada.lockOwner)
  broadcast({ tipo: "wa:status", numero, status: "desconectado" })
  console.log("[WA] Sesion ", numero, "cerrada manualmente")
}

// ── recrearSocket ──────────────────────────────────────────────────────────────
// Fuerza recreación del socket SIN borrar archivos de auth — equivalente al
// path restartRequired (515) pero disparado desde admin.
// Usar como Paso 1 de recovery de zombie: si el socket estaba vivo pero sordo,
// este reset limpia buffers Baileys y re-negocia sesión WA desde creds existentes.
// Registra snapshot antes de actuar para trazabilidad del diagnóstico.
export async function recrearSocket(numero) {
  const entrada = sesiones.get(numero)
  if (!entrada) throw new Error(`Sesión ${numero} no encontrada o no activa`)
  const { sede, lockOwner } = entrada

  const snapshot = {
    status:      entrada.status,
    msgSent:     _msgCounters.get(numero)?.sent ?? 0,
    msgRecv:     _msgCounters.get(numero)?.recv ?? 0,
    uptimeMs:    _connectedAt.has(numero) ? Date.now() - _connectedAt.get(numero) : null,
    badHistory:  (_badSessionHistory.get(numero) ?? []).map(
                   h => ({ ts: new Date(h.ts).toISOString(), recv: h.recv })
                 ),
  }

  _waLog('SOCKET_RECREATE', { numero, sede, trigger: 'manual_admin', snapshot })

  _recoveryPending.set(numero, {
    startedAt:   Date.now(),
    snapshot,
    openAt:      _connectedAt.get(numero) ?? null,
    isProactive: false,
  })
  _logConnEvent('WA_RECOVERY_INITIATED', {
    numero, sede,
    metadata: {
      trigger:    'manual_admin',
      snapshot,
      hypothesis: 'zombie_session_possible_signal_disruption_unconfirmed',
    },
  })

  if (entrada.heartbeatInterval) clearInterval(entrada.heartbeatInterval)
  if (entrada.reconcileInterval) clearInterval(entrada.reconcileInterval)
  try { entrada.socket?.end() } catch {}

  sesiones.delete(numero)
  await _releaseLock(numero, lockOwner)
  setTimeout(() => iniciarSesion(numero, sede), 500)

  return snapshot
}

// ── getSessionDiagnostico ──────────────────────────────────────────────────────
// Retorna estado de salud completo de una sesión: contadores, historial badSession,
// decrypt failures, y evaluación isDegraded para uso desde el panel de admin.
export function getSessionDiagnostico(numero) {
  const entrada = sesiones.get(numero)
  const ctrs    = _msgCounters.get(numero) ?? { sent: 0, recv: 0 }
  const hist    = _badSessionHistory.get(numero) ?? []
  const peers   = _signalPeerErrors.get(numero)
  let totalDecryptFails = 0
  if (peers) for (const [, p] of peers) totalDecryptFails += p.count
  const now    = Date.now()
  const recent = hist.filter(h => now - h.ts < SESSION_DEGRADED_WINDOW_MS)
  return {
    numero,
    status:             entrada?.status ?? 'no_encontrada',
    sede:               entrada?.sede ?? null,
    msgSent:            ctrs.sent,
    msgRecv:            ctrs.recv,
    uptimeMs:           _connectedAt.has(numero) ? now - _connectedAt.get(numero) : null,
    badSessionHistory:  hist.map(h => ({ ts: new Date(h.ts).toISOString(), recv: h.recv, sent: h.msgSent })),
    badSessionsInWindow: recent.length,
    totalDecryptFails,
    isDegraded:         entrada?.status === 'conectado' && ctrs.recv === 0 &&
                        recent.length >= SESSION_DEGRADED_BAD_MIN &&
                        recent.every(h => h.recv === 0),
    degradedEmittedAt:  entrada?._degradedEmittedAt
                          ? new Date(entrada._degradedEmittedAt).toISOString() : null,
  }
}

// Migra mensajes/asignaciones de un @lid al número real en Supabase.
// Fire-and-forget: no bloquea el envío si falla.
function _migrarLid(numero, entrada, lidPhone, realPhone) {
  if (!supabase) return
  ;(async () => {
    try {
      const { count } = await supabase.from('mensajes_wa')
        .select('id', { count: 'exact', head: true })
        .eq('numero', numero).eq('contacto', lidPhone)
      if (!count) return
      // Guard: si realPhone ya tiene mensajes de otro contacto, no fusionar automáticamente
      if (await _checkIdentityConflict(numero, entrada.sede, lidPhone, realPhone)) return
      const { data: asigLid } = await supabase.from('asignaciones_wa')
        .select('asesor, estado')
        .eq('numero', numero).eq('contacto', lidPhone).eq('activo', true)
        .maybeSingle()
      await supabase.from('mensajes_wa').update({ contacto: realPhone }).eq('numero', numero).eq('contacto', lidPhone)
      await supabase.from('asignaciones_wa').update({ activo: false }).eq('numero', numero).eq('contacto', lidPhone)
      if (asigLid?.asesor) {
        await supabase.from('asignaciones_wa').upsert(
          { numero, contacto: realPhone, asesor: asigLid.asesor, estado: asigLid.estado || 'asignado', activo: true },
          { onConflict: 'numero,contacto' }
        )
      }
      _waLog('LID_MIGRATE', { numero, lidPhone, realPhone, count })
      broadcast({ tipo: 'wa:merge', numero, sede: entrada.sede, lidPhone, realPhone })
    } catch (e) {
      _waLog('LID_MIGRATE_ERR', { numero, lidPhone, realPhone, error: e.message })
    }
  })()
}

export async function enviarMensaje(numero, destinatario, texto, asesor, quotedData, idempotencyKey) {
  const entrada = sesiones.get(numero)
  // !entrada = sesión eliminada del Map durante reconexión → tratar igual que no disponible
  if (!entrada || entrada.status !== 'conectado') {
    if (!supabase) throw new Error(`Sesión ${numero} no disponible`)
    const destRaw = destinatario.replace(/@s\.whatsapp\.net$/, '').replace(/@lid$/, '')
    const { outboxId, mensajeId } = await _outboxEnqueue({
      numero, contacto: destRaw, tipo: 'texto', texto, asesor,
      quotedMsgId: quotedData?.msgId || null, quotedTexto: quotedData?.texto || null, quotedFromMe: quotedData?.fromMe ?? null,
      idempotencyKey: idempotencyKey || null,
    })
    return { queued: true, outboxId, mensajeId }
  }

  // Normalizar: quitar sufijo @... si viene con él
  const destRaw = destinatario.replace(/@s\.whatsapp\.net$/, '').replace(/@lid$/, '')

  // Detectar si es un @lid: está en el mapa de lids o tiene más de 12 dígitos
  // (teléfonos colombianos son siempre 12 dígitos: 57 + 10)
  const esLid = entrada.lidToPhone?.has(destRaw) || destRaw.length > 12

  const tFnStart = Date.now()
  let destFinal = destRaw

  if (esLid) {
    const tLidStart = Date.now()
    destFinal = await _resolverLid(entrada, destRaw, 3000)
    const resolverLidMs = Date.now() - tLidStart
    // Si el lid se resolvió al número real → migrar conversación en Supabase (fire-and-forget)
    if (destFinal !== destRaw) {
      _migrarLid(numero, entrada, destRaw, destFinal)
    }
    _waLog('SEND_LID', { numero, destRaw, destFinal, resolverLidMs })
  }

  // JID final: número real → @s.whatsapp.net / lid sin resolver → @lid
  const jid = esLid && destFinal === destRaw
    ? destRaw + '@lid'
    : destFinal + '@s.whatsapp.net'
  // sendJid: si el telefono tiene un @lid conocido, WA requiere ese JID para entregar el mensaje
  const _knownLid = !esLid && entrada.phoneToLid?.get(destRaw)
  const sendJid = _knownLid ? (_knownLid + '@lid') : jid

  // ── Sondeo de sesión Signal previa al envío ─────────────────────────────────
  // Determina si Baileys tiene una sesión Signal activa para sendJid.
  // Si _sessionPreSend=false → Baileys hará un PreKey fetch y creará sesión nueva.
  //   → esto se verá como SIGNAL_SESSION_CREATED en los logs.
  //   → el cliente recibirá un PreKeyMessage; si hay race con sesión vieja → "Esperando mensaje"
  // Si _sessionPreSend=true  → ratchet existente, no hay re-key.
  let _sessionPreSend = null
  try {
    const _ss = await entrada.keyStore.get('sessions', [sendJid])
    _sessionPreSend = _ss?.[sendJid] != null
  } catch {}

  const phone = destFinal !== destRaw ? destFinal : destRaw
  const textoWA = asesor ? `*${asesor}:*\n${texto}` : texto
  const quotedObj = quotedData?.msgId ? { key: { remoteJid: sendJid, id: quotedData.msgId, fromMe: !!quotedData.fromMe }, message: { conversation: quotedData.texto || '' } } : undefined

  const queueKey    = `${numero}:${phone}`
  const tBeforeQueue = Date.now()
  const tQueueStart  = _msgQueues.has(queueKey) ? tBeforeQueue : null  // null = sin espera
  const tSendStart   = { value: 0 }
  const sent = await _enqueue(queueKey, () => {
    tSendStart.value = Date.now()
    return entrada.socket.sendMessage(sendJid, { text: textoWA }, quotedObj ? { quoted: quotedObj } : {})
  })
  const msgId = sent?.key?.id || null
  const ts    = Math.floor(Date.now() / 1000)
  if (msgId) _sentMsgIds.add(msgId)
  // Si enviamos a número real, guardar msgId→phone para detectar si el eco regresa como @lid
  // (WA puede normalizar al JID de privacidad del contacto en el eco)
  if (msgId && !esLid) _pendingMsgToPhone.set(msgId, phone)
  // Watchdog: si WA servers no confirman en 90s, solo loguea — NO reinicia el socket.
  // Reiniciar el socket causaba cascadas de reconexiones en hora pico: múltiples timers
  // maduran simultáneamente, cada uno mata el socket recién reconectado, activando el
  // circuit breaker y dejando la sesión offline con QR requerido.
  // El usuario ve la burbuja roja con botón "Reintentar" si el mensaje no llegó.
  // Se cancela en messages.update (status≥2 = confirmación real del servidor WA).
  if (msgId) {
    const _watchdogTimer = setTimeout(() => {
      if (!_pendingAcks.has(msgId)) return
      _pendingAcks.delete(msgId)
      applyMsgStatus(msgId, numero, 1, { sinAck: true, source: 'watchdog' })
    }, 90000)
    _pendingAcks.set(msgId, _watchdogTimer)
  }
  // Pre-poblar mapping lid→phone: al enviar a número real, WA responde con info del contacto
  // incluyendo su lid → contacts.upsert dispara → lidToPhone se llena antes de que el contacto responda
  if (!esLid) entrada.socket.fetchStatus(sendJid).catch(() => {})
  // Guardar en Supabase ANTES de broadcast para evitar race condition:
  // el ACK status=2 de WA llega en ms y hace UPDATE WHERE msg_id=X — si aún no existe la fila, el status se pierde
  const tPersistStart = Date.now()
  await _guardarMensaje({
    numero,
    contacto:  phone,
    nombre:    null,
    texto,
    timestamp: ts,
    saliente:  true,
    msgId,
    status:    1, // status=1 hasta que WA servers confirmen con ACK real (messages.update status≥2)
    asesor:    asesor || null,
    quotedMsgId: quotedData?.msgId || null,
    quotedTexto: quotedData?.texto || null,
    quotedFromMe: quotedData?.fromMe ?? null,
  })
  const tEnd = Date.now()
  _waLog('SEND_TIMING', {
    numero,
    phone,
    msgId,
    sendJid,
    knownLid:      _knownLid || null,
    sessionPreSend: _sessionPreSend,
    queueWaitMs:   tQueueStart !== null ? (tSendStart.value - tQueueStart) : 0,
    sendMessageMs: tSendStart.value ? (tPersistStart - tSendStart.value) : null,
    persistMs:     tEnd - tPersistStart,
    totalMs:       tEnd - tFnStart,
  })
  broadcast({ tipo: 'wa:mensaje', numero, sede: entrada.sede, remitente: jid, fromMe: true, pushName: null, texto, timestamp: ts, msgId, asesor: asesor || null, quotedMsgId: quotedData?.msgId || null, quotedTexto: quotedData?.texto || null, quotedFromMe: quotedData?.fromMe ?? null })
  const _mcs = _msgCounters.get(numero); if (_mcs) _mcs.sent++
  return { msgId }
}

export function getSesiones() {
  return [...sesiones.entries()].map(([numero, { status, qr, sede }]) => ({
    numero,
    sede,
    status,
    tieneQr: !!qr,
  }))
}

export function getContactos() {
  const result = {}
  for (const [numero, { contactos }] of sesiones.entries()) {
    result[numero] = Object.fromEntries(contactos)
  }
  return result
}

// Vincula manualmente un @lid a un número real en la sesión en memoria.
// Llamado desde el endpoint vincular para que futuros mensajes del lid
// se enruten correctamente sin esperar contacts.upsert.
export function registrarLidManual(numero, lid, realPhone) {
  const entrada = sesiones.get(numero)
  if (!entrada) return
  entrada.lidToPhone.set(lid, realPhone)
  if (!entrada.phoneToLid) entrada.phoneToLid = new Map()
  entrada.phoneToLid.set(realPhone, lid)
  if (_pendingLidResolutions.has(lid)) {
    for (const resolve of _pendingLidResolutions.get(lid)) resolve(realPhone)
    _pendingLidResolutions.delete(lid)
  }
  console.log('[WA] Lid vinculado manualmente:', lid, '→', realPhone)
}

// ── Enviar media (imagen, audio, video, documento) ─────────────────────────
// Convierte cualquier audio a OGG/Opus mono 48kHz — único formato que WA acepta como nota de voz.
// inputExt: extensión del archivo de entrada (webm, ogg, mp3, m4a, aac…)
async function _convertToOgg(buffer, inputExt = 'webm') {
  const uid    = Date.now() + '_' + Math.random().toString(36).slice(2, 8)
  const tmpIn  = '/tmp/wa_audio_in_'  + uid + '.' + inputExt
  const tmpOut = '/tmp/wa_audio_out_' + uid + '.ogg'
  writeFileSync(tmpIn, buffer)

  await new Promise((resolve, reject) => {
    const ff = spawn('/usr/bin/ffmpeg', [
      '-y', '-i', tmpIn,
      '-vn',                               // sin video
      '-c:a', 'libopus',                  // codec Opus
      '-ac', '1',                         // mono — WA voice notes siempre mono; estéreo puede causar "audio no disponible"
      '-ar', '48000',                     // 48 kHz — tasa nativa de Opus
      '-b:a', '64k',                      // bitrate adecuado para voz
      '-avoid_negative_ts', 'make_zero',  // iOS WA rechaza OGG con start_pts negativo (libopus encoder delay)
      tmpOut,
    ])
    ff.stderr.on('data', () => {})
    ff.on('error', reject)
    ff.on('close', code => code === 0 ? resolve() : reject(new Error('ffmpeg exit ' + code)))
  })
  const result = readFileSync(tmpOut)

  try { unlinkSync(tmpIn) } catch {}
  try { unlinkSync(tmpOut) } catch {}
  _waLog('AUDIO_CONV', { inputExt, inputBytes: buffer.length, outputBytes: result.length })
  return result
}

export async function enviarMedia(numero, destinatario, buffer, mimetype, fileName, caption, asesor, idempotencyKey) {
  const entrada = sesiones.get(numero)
  // !entrada = sesión eliminada del Map durante reconexión → tratar igual que no disponible

  const destRaw = destinatario.replace(/@s\.whatsapp\.net$/, '').replace(/@lid$/, '')
  const base    = mimetype.split(';')[0].trim()

  // ── Preparar buffer/mime final (conversión de audio antes del branch de sesión) ──
  // uploadBuffer/uploadMime: lo que se guarda en Storage (puede diferir del input si se convierte)
  let uploadBuffer = buffer
  let uploadMime   = mimetype
  let content
  if (base.startsWith('image/')) {
    content = { image: buffer, mimetype: base, caption: caption || undefined }
  } else if (base.startsWith('video/')) {
    content = { video: buffer, mimetype: base, caption: caption || undefined }
  } else if (base.startsWith('audio/')) {
    // Siempre convertir a OGG/Opus mono — normalización garantizada independiente del formato de origen.
    // Esto cubre: audio/webm (Chrome), audio/ogg (Firefox), audio/mp4, audio/mpeg, audio/aac, etc.
    // Sin try/catch: si ffmpeg falla → 503 al frontend → muestra ✗ (preferible a silencio + "audio no disponible")
    const inputExt = base === 'audio/webm' ? 'webm'
                   : base === 'audio/ogg'  ? 'ogg'
                   : base === 'audio/mp4'  ? 'm4a'
                   : base === 'audio/mpeg' ? 'mp3'
                   : base === 'audio/aac'  ? 'aac'
                   : 'bin'
    const audioBuffer = await _convertToOgg(buffer, inputExt)
    const audioMime   = 'audio/ogg; codecs=opus'
    content      = { audio: audioBuffer, mimetype: audioMime, ptt: true }
    uploadBuffer = audioBuffer  // guardar el ogg convertido, no el original
    uploadMime   = audioMime
  } else {
    content = { document: buffer, mimetype: base, fileName: fileName || 'archivo' }
  }

  const textoDesc = base.startsWith('image/') ? ('Imagen' + (caption ? ': ' + caption : ''))
                  : base.startsWith('video/') ? ('Video' + (caption ? ': ' + caption : ''))
                  : base.startsWith('audio/') ? 'Nota de voz'
                  : fileName || 'Archivo'

  const tipoDesc = base.startsWith('image/') ? 'imagen'
                 : base.startsWith('video/') ? 'video'
                 : base.startsWith('audio/') ? 'voz'
                 : 'documento'

  // ── Outbox: sesión no disponible o eliminada del Map (reconexión) — subir a Storage y encolar ──
  if (!entrada || entrada.status !== 'conectado') {
    if (!supabase) throw new Error('Sesion ' + numero + ' no disponible')
    const fileId = `ob_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
    const { storagePath, storageUrl } = await _subirMediaForOutbox(uploadBuffer, uploadMime, tipoDesc, numero, fileId)
    const { outboxId, mensajeId } = await _outboxEnqueue({
      numero, contacto: destRaw, tipo: tipoDesc, texto: textoDesc, asesor,
      storagePath, storageUrl, mime: uploadMime, filename: fileName || null, filesize: uploadBuffer.length,
      idempotencyKey: idempotencyKey || null,
    })
    return { queued: true, outboxId, mensajeId }
  }

  // ── Envío inmediato ───────────────────────────────────────────────────────
  const esLid    = entrada.lidToPhone?.has(destRaw) || destRaw.length > 12
  let destFinal  = destRaw
  if (esLid) destFinal = await _resolverLid(entrada, destRaw, 3000)
  const jid      = (esLid && destFinal === destRaw) ? destRaw + '@lid' : destFinal + '@s.whatsapp.net'
  const _knownLidM = !esLid && entrada.phoneToLid?.get(destRaw)
  const sendJid  = _knownLidM ? (_knownLidM + '@lid') : jid
  const phone    = destFinal !== destRaw ? destFinal : destRaw

  const ts   = Math.floor(Date.now() / 1000)
  const sent = await _enqueue(`${numero}:${phone}`, () => entrada.socket.sendMessage(sendJid, content))
  const msgId = sent?.key?.id || null
  if (msgId) _sentMsgIds.add(msgId)
  // Igual que en enviarMensaje: guardar msgId→phone por si el eco regresa como @lid
  if (msgId && !esLid) _pendingMsgToPhone.set(msgId, phone)
  // Pre-poblar mapping lid→phone (mismo principio que en enviarMensaje)
  if (!esLid) entrada.socket.fetchStatus(sendJid).catch(() => {})

  // Log auditoría de media — permite verificar que WA aceptó el upload (directPath ≠ null)
  // sinDirectPath:true → WA no procesó el archivo → cliente verá "audio no disponible"
  if (tipoDesc === 'voz') {
    const am = sent?.message?.audioMessage
    _waLog('AUDIO_SENT', {
      numero, phone, msgId,
      mimeOrigen: mimetype,
      mimeFinal:  'audio/ogg; codecs=opus',
      ptt:        am?.ptt          ?? null,
      mimetype:   am?.mimetype     ?? null,
      seconds:    am?.seconds      ?? null,
      fileLength: am?.fileLength   ?? null,
      directPath: am?.directPath ? am.directPath.slice(0, 80) : null,
      sinDirectPath: !am?.directPath,
      waveform:   am?.waveform     ? true : false,
    })
  }

  // Subir a Storage (uploadBuffer/uploadMime: buffer final enviado a WA, ej. ogg convertido)
  let mediaUrl = null
  if (supabase && msgId) mediaUrl = await _subirMediaBuffer(uploadBuffer, uploadMime, tipoDesc, msgId, numero)

  await _guardarMensaje({ numero, contacto: phone, nombre: null, texto: textoDesc, timestamp: ts,
    saliente: true, msgId, desdeTelefono: false, tipo: tipoDesc, mediaUrl, asesor: asesor || null })

  broadcast({ tipo: 'wa:mensaje', numero, sede: entrada.sede, remitente: phone + '@s.whatsapp.net',
    fromMe: true, pushName: null, texto: textoDesc, timestamp: ts, msgId, desdeTelefono: false,
    tipoMensaje: tipoDesc, mediaUrl, asesor: asesor || null })
  const _mcm = _msgCounters.get(numero); if (_mcm) _mcm.sent++
  return { ok: true, msgId }
}

async function _subirMediaBuffer(buffer, mimetype, tipo, msgId, numero) {
  try {
    const base = mimetype.split(';')[0].trim()
    const ext  = _extFromMime(mimetype, tipo)
    const folder = tipo === 'video' ? 'videos' : tipo === 'voz' || tipo === 'audio' ? 'audios'
                 : tipo === 'imagen' ? 'imagenes' : 'documentos'
    const storagePath = folder + '/' + numero + '/' + msgId + '.' + ext
    const { error } = await supabase.storage.from('wa-media').upload(storagePath, buffer, { contentType: base, upsert: true })
    if (error) { console.error('[WA] Error upload outgoing media:', error.message); return null }
    const { data: urlData } = supabase.storage.from('wa-media').getPublicUrl(storagePath)
    const raw = urlData?.publicUrl || null
    return raw ? raw.replace('http://localhost:8000', 'https://supabase.everest-central.com') : null
  } catch(e) { console.error('[WA] Error subiendo media saliente:', e.message); return null }
}

// ── wa_outbox — cola persistente de mensajes salientes ──────────────────────
// Sube media a Storage con un ID temporal (sin msgId aún).
async function _subirMediaForOutbox(buffer, mimetype, tipo, numero, fileId) {
  try {
    const base = mimetype.split(';')[0].trim()
    const ext  = _extFromMime(mimetype, tipo)
    const folder = tipo === 'video' ? 'videos' : (tipo === 'voz' || tipo === 'audio') ? 'audios'
                 : tipo === 'imagen' ? 'imagenes' : 'documentos'
    const storagePath = folder + '/' + numero + '/' + fileId + '.' + ext
    const { error } = await supabase.storage.from('wa-media').upload(storagePath, buffer, { contentType: base, upsert: true })
    if (error) { console.error('[WA] outbox media upload error:', error.message); return { storagePath: null, storageUrl: null } }
    const { data: urlData } = supabase.storage.from('wa-media').getPublicUrl(storagePath)
    const raw = urlData?.publicUrl || null
    const url = raw ? raw.replace('http://localhost:8000', 'https://supabase.everest-central.com') : null
    return { storagePath, storageUrl: url }
  } catch (e) { console.error('[WA] outbox media upload exception:', e.message); return { storagePath: null, storageUrl: null } }
}

// Inserta un item en wa_outbox + su fila en mensajes_wa (status=NULL, msg_id=NULL).
// Retorna { outboxId, mensajeId, ts }.
// Si idempotencyKey ya existe en DB (petición duplicada tras timeout HTTP), retorna la fila existente.
async function _outboxEnqueue({ numero, contacto, tipo, texto, asesor,
  quotedMsgId, quotedTexto, quotedFromMe, storagePath, storageUrl, mime, filename, filesize, idempotencyKey }) {
  const ts = Math.floor(Date.now() / 1000)

  const payload = {
    numero, contacto, tipo, texto, asesor,
    quoted_msg_id:    quotedMsgId    || null,
    quoted_texto:     quotedTexto    || null,
    quoted_from_me:   quotedFromMe   ?? null,
    storage_path:     storagePath    || null,
    storage_url:      storageUrl     || null,
    mime:             mime           || null,
    filename:         filename       || null,
    filesize:         filesize       || null,
    idempotency_key:  idempotencyKey || null,
  }

  const { data: ob, error: obErr } = await supabase.from('wa_outbox')
    .insert(payload)
    .select('id, mensaje_id')
    .single()

  if (obErr) {
    // 23505 = unique_violation en idempotency_key → petición duplicada
    if (obErr.code === '23505' && idempotencyKey) {
      const { data: existing, error: selErr } = await supabase.from('wa_outbox')
        .select('id, mensaje_id')
        .eq('idempotency_key', idempotencyKey)
        .single()
      if (selErr) throw selErr
      // Si ya tiene mensaje_id vinculado, la primera request se completó — devolver tal cual
      if (existing.mensaje_id) return { outboxId: existing.id, mensajeId: existing.mensaje_id, ts }
      // Rara carrera: outbox creado pero mensajes_wa no aún → continuar con existing.id
      const outboxId = existing.id
      const { data: msg2, error: msgErr2 } = await supabase.from('mensajes_wa')
        .insert({ numero, contacto, texto, timestamp: ts, saliente: true,
          tipo: tipo === 'texto' ? 'mensaje' : tipo,
          media_url: storageUrl || null, asesor: asesor || null,
          quoted_msg_id: quotedMsgId || null, quoted_texto: quotedTexto || null, quoted_from_me: quotedFromMe ?? null,
          outbox_id: outboxId,
        }).select('id').single()
      if (msgErr2) throw msgErr2
      await supabase.from('wa_outbox').update({ mensaje_id: msg2.id }).eq('id', outboxId)
      return { outboxId, mensajeId: msg2.id, ts }
    }
    throw obErr
  }

  const outboxId = ob.id

  const tipoMsg = tipo === 'texto' ? 'mensaje' : tipo
  const { data: msg, error: msgErr } = await supabase.from('mensajes_wa')
    .insert({ numero, contacto, texto, timestamp: ts, saliente: true,
      tipo:           tipoMsg,
      media_url:      storageUrl  || null,
      asesor:         asesor      || null,
      quoted_msg_id:  quotedMsgId || null,
      quoted_texto:   quotedTexto || null,
      quoted_from_me: quotedFromMe ?? null,
      outbox_id:      outboxId,
      // msg_id omitido → NULL   |   status omitido → NULL (outbox pending)
    })
    .select('id').single()
  if (msgErr) throw msgErr
  const mensajeId = msg.id

  await supabase.from('wa_outbox').update({ mensaje_id: mensajeId }).eq('id', outboxId)
  return { outboxId, mensajeId, ts }
}

// Drena la outbox de una sesión al conectarse. Agrupa por contacto (FIFO por contacto,
// paralelismo entre contactos) usando el mismo _enqueue que los envíos normales.
async function _drainOutbox(numero, sede) {
  if (!supabase) return
  // Restablecer filas 'sending' huérfanas: el backend se reinició en medio de un envío anterior.
  // Umbral 2 min: suficiente para envíos lentos, garantiza que no queden bloqueadas indefinidamente.
  const staleTs = new Date(Date.now() - 2 * 60_000).toISOString()
  await supabase.from('wa_outbox')
    .update({ outbox_status: 'pending' })
    .eq('numero', numero)
    .eq('outbox_status', 'sending')
    .eq('delivery_uncertain', false)   // no resetear items ya marcados como inciertos
    .or(`ultimo_intento.is.null,ultimo_intento.lt.${staleTs}`)
  const { data: rows, error } = await supabase.from('wa_outbox')
    .select('*')
    .eq('numero', numero)
    .in('outbox_status', ['pending', 'sending'])
    .order('created_at', { ascending: true })
  if (error || !rows?.length) return
  _waLog('OUTBOX_DRAIN', { numero, sede, count: rows.length })
  const byContacto = new Map()
  for (const row of rows) {
    if (!byContacto.has(row.contacto)) byContacto.set(row.contacto, [])
    byContacto.get(row.contacto).push(row)
  }
  for (const [contacto, items] of byContacto) {
    for (const item of items) {
      _enqueue(`${numero}:${contacto}`, () => _sendOutboxItem(numero, sede, item))
    }
  }
}

// Procesa un item de la outbox: resuelve JID, llama sendMessage, actualiza estado y notifica al frontend.
//
// Hybrid A+B crash-idempotency:
//   - pre_send_msg_id se genera y persiste ANTES de llamar sendMessage().
//   - Si el backend crashea después de persistir pero antes de que sendMessage retorne,
//     el item queda en 'sending' con pre_send_msg_id ya definido.
//   - En el próximo drain ese item se resetea a 'pending' (por _drainOutbox).
//   - _sendOutboxItem detecta pre_send_msg_id existente → modo recovery:
//       · Reutiliza el mismo messageId (WA deduplica si llegó dos veces).
//       · Cualquier error en este intento de recovery → delivery_uncertain=true.
//       · Con delivery_uncertain=true los reintentos automáticos se detienen.
//   - El contador OUTBOX_MAX_INTENTOS aplica SOLO a errores ocurridos antes
//     de que sendMessage fuera potencialmente llamado (pre_send_msg_id no set).
async function _sendOutboxItem(numero, sede, item) {
  const entrada = sesiones.get(numero)
  if (!entrada || entrada.status !== 'conectado') return

  // Guard: ya tiene msgId → jamás reenviar
  if (item.wa_msg_id) return

  // Guard: delivery_uncertain → detener reintentos automáticos
  if (item.delivery_uncertain) return

  // Determinar si es recovery: pre_send_msg_id ya existe → sendMessage pudo haberse llamado antes
  const esRecovery = !!item.pre_send_msg_id

  // Guard de intentos: SOLO aplica cuando no es recovery (errores pre-sendMessage seguros de reintentar)
  const intentos = (item.intentos || 0) + 1
  if (!esRecovery && intentos > OUTBOX_MAX_INTENTOS) {
    await supabase.from('wa_outbox').update({ outbox_status: 'failed', error: 'max_intentos' }).eq('id', item.id)
    broadcast({ tipo: 'wa:msg_failed', numero, sede, outboxId: item.id, mensajeId: item.mensaje_id })
    return
  }

  // Generar o reutilizar pre_send_msg_id
  let preSendMsgId = item.pre_send_msg_id
  if (!preSendMsgId) {
    // Primera vez: generar y persistir pre_send_msg_id ANTES de llamar sendMessage
    preSendMsgId = generateMessageIDV2(entrada.socket?.user?.id)
    await supabase.from('wa_outbox')
      .update({ outbox_status: 'sending', intentos, ultimo_intento: new Date().toISOString(), pre_send_msg_id: preSendMsgId })
      .eq('id', item.id)
  } else {
    // Recovery: reutilizar mismo ID, solo actualizar contadores
    await supabase.from('wa_outbox')
      .update({ outbox_status: 'sending', intentos, ultimo_intento: new Date().toISOString() })
      .eq('id', item.id)
  }

  try {
    const destRaw   = item.contacto
    const esLid     = entrada.lidToPhone?.has(destRaw) || destRaw.length > 12
    let destFinal   = destRaw
    if (esLid) {
      destFinal = await _resolverLid(entrada, destRaw, 3000)
      if (destFinal !== destRaw) _migrarLid(numero, entrada, destRaw, destFinal)
    }
    const phone    = destFinal !== destRaw ? destFinal : destRaw
    const jid      = esLid && destFinal === destRaw ? destRaw + '@lid' : destFinal + '@s.whatsapp.net'
    const _knownLid = !esLid && entrada.phoneToLid?.get(destRaw)
    const sendJid  = _knownLid ? (_knownLid + '@lid') : jid

    let sent
    if (item.tipo === 'texto') {
      const textoWA   = item.asesor ? `*${item.asesor}:*\n${item.texto}` : item.texto
      const quotedObj = item.quoted_msg_id
        ? { key: { remoteJid: sendJid, id: item.quoted_msg_id, fromMe: !!item.quoted_from_me },
            message: { conversation: item.quoted_texto || '' } }
        : undefined
      sent = await entrada.socket.sendMessage(
        sendJid,
        { text: textoWA },
        { messageId: preSendMsgId, ...(quotedObj ? { quoted: quotedObj } : {}) }
      )
    } else {
      // Sin referencia de Storage → media perdida antes de encolarse: fail inmediato, no reintentar
      if (!item.storage_url) {
        await supabase.from('wa_outbox').update({ outbox_status: 'failed', error: 'sin_storage_url' }).eq('id', item.id)
        broadcast({ tipo: 'wa:msg_failed', numero, sede, outboxId: item.id, mensajeId: item.mensaje_id })
        return
      }
      // Intentar descargar la media de Storage
      let resp
      try { resp = await fetch(item.storage_url) }
      catch (fetchErr) {
        // Error de red al contactar Storage — no cuenta como intento; reintentar en el próximo drain
        await supabase.from('wa_outbox')
          .update({ outbox_status: 'pending', intentos: item.intentos || 0, error: 'storage_net: ' + fetchErr.message })
          .eq('id', item.id)
        return
      }
      if (!resp.ok) {
        // Error HTTP de Storage (503, 404 transitorio, etc.) — no cuenta como intento
        await supabase.from('wa_outbox')
          .update({ outbox_status: 'pending', intentos: item.intentos || 0, error: 'storage_http_' + resp.status })
          .eq('id', item.id)
        return
      }
      const buf  = Buffer.from(await resp.arrayBuffer())
      const base = (item.mime || '').split(';')[0].trim()
      let content
      if (base.startsWith('image/'))      content = { image:    buf, mimetype: base, caption: item.texto?.startsWith('Imagen: ') ? item.texto.slice(8) : undefined }
      else if (base.startsWith('video/')) content = { video:    buf, mimetype: base, caption: item.texto?.startsWith('Video: ')  ? item.texto.slice(7) : undefined }
      else if (base.startsWith('audio/')) content = { audio:    buf, mimetype: item.mime || base, ptt: true }
      else                                content = { document: buf, mimetype: base, fileName: item.filename || 'archivo' }
      sent = await entrada.socket.sendMessage(sendJid, content, { messageId: preSendMsgId })
    }

    const msgId = sent?.key?.id || null
    if (!msgId) throw new Error('sendMessage no retornó msgId')

    _sentMsgIds.add(msgId)
    if (!esLid) _pendingMsgToPhone.set(msgId, phone)
    // Watchdog 90s (igual que en enviarMensaje)
    const wdTimer = setTimeout(() => {
      if (!_pendingAcks.has(msgId)) return
      _pendingAcks.delete(msgId)
      applyMsgStatus(msgId, numero, 1, { sinAck: true, source: 'watchdog' })
    }, 90_000)
    _pendingAcks.set(msgId, wdTimer)
    if (!esLid) entrada.socket.fetchStatus(sendJid).catch(() => {})

    // Persistir: outbox sent + mensajes_wa msg_id/status
    await supabase.from('wa_outbox').update({ outbox_status: 'sent', wa_msg_id: msgId }).eq('id', item.id)
    if (item.mensaje_id) {
      await supabase.from('mensajes_wa').update({ msg_id: msgId, status: 1 }).eq('id', item.mensaje_id)
    }

    broadcast({ tipo: 'wa:outbox_sent', numero, sede, outboxId: item.id, mensajeId: item.mensaje_id, msgId })
    _waLog('OUTBOX_SENT', { numero, sede, outboxId: item.id, msgId, intentos, tipo: item.tipo, esRecovery })

  } catch (e) {
    _waLog('OUTBOX_ERROR', { numero, sede, outboxId: item.id, error: e.message, intentos, esRecovery })

    if (esRecovery) {
      // Recovery fallido: el estado del mensaje es desconocido → marcar incierto y detener
      await supabase.from('wa_outbox')
        .update({ outbox_status: 'sending', delivery_uncertain: true, error: e.message })
        .eq('id', item.id)
      broadcast({ tipo: 'wa:msg_uncertain', numero, sede, outboxId: item.id, mensajeId: item.mensaje_id })
    } else {
      // Error pre-sendMessage: reintento normal con contador
      const newStatus = intentos >= OUTBOX_MAX_INTENTOS ? 'failed' : 'pending'
      await supabase.from('wa_outbox').update({ outbox_status: newStatus, error: e.message }).eq('id', item.id)
      if (newStatus === 'failed') {
        broadcast({ tipo: 'wa:msg_failed', numero, sede, outboxId: item.id, mensajeId: item.mensaje_id })
      }
    }
  }
}

// ── Auto-arranque al iniciar el backend ────────────────────────────────────
// Lee sesiones_wa con status 'conectado' o 'reconectando' y las reinicia sin pedir QR nuevo
export async function autoReconectarSesiones() {
  if (!supabase) {
    console.log('[WA] Auto-arranque omitido — Supabase no disponible')
    return
  }
  const { data, error } = await supabase
    .from('sesiones_wa')
    .select('numero, sede')
    .in('status', ['conectado', 'reconectando'])

  if (error) {
    console.error('[WA] Error leyendo sesiones_wa para auto-arranque:', error.message)
    return
  }
  if (!data || data.length === 0) {
    console.log('[WA] Auto-arranque: no hay sesiones previas que reconectar')
    return
  }
  console.log(`[WA] Auto-arranque: reconectando ${data.length} sesión(es) escalonadas cada 3s...`)
  for (let i = 0; i < data.length; i++) {
    const { numero, sede } = data[i]
    setTimeout(() => {
      console.log(`[WA] Auto-arranque → ${numero} (${sede})`)
      iniciarSesion(numero, sede).catch(e =>
        console.error(`[WA] Error auto-arrancando ${numero}:`, e.message)
      )
    }, i * 3000)
  }
}

export async function eliminarMensaje(numero, msgId, contacto) {
  const entrada = sesiones.get(numero)
  if (!entrada?.socket || entrada.status !== 'conectado') {
    throw new Error(`Sesión ${numero} no disponible`)
  }

  const destRaw  = contacto.replace(/@s\.whatsapp\.net$/, '').replace(/@lid$/, '')
  const esLid    = entrada.lidToPhone?.has(destRaw) || destRaw.length > 12
  const jid      = esLid ? destRaw + '@lid' : destRaw + '@s.whatsapp.net'

  await entrada.socket.sendMessage(jid, {
    delete: { remoteJid: jid, id: msgId, fromMe: true, participant: undefined }
  })

  if (supabase) {
    await supabase.from('mensajes_wa').delete().eq('msg_id', msgId)
  }
}

export async function editarMensaje(numero, msgId, contacto, texto, asesor) {
  const entrada = sesiones.get(numero)
  if (!entrada?.socket || entrada.status !== 'conectado') {
    throw new Error(`Sesión ${numero} no disponible`)
  }
  const destRaw = contacto.replace(/@s\.whatsapp\.net$/, '').replace(/@lid$/, '')
  const esLid   = entrada.lidToPhone?.has(destRaw) || destRaw.length > 12
  const jid     = esLid ? destRaw + '@lid' : destRaw + '@s.whatsapp.net'
  const textoWA = asesor ? `*${asesor}:*\n${texto}` : texto

  await entrada.socket.sendMessage(jid, {
    edit: { remoteJid: jid, id: msgId, fromMe: true, participant: undefined },
    text: textoWA,
  })
  if (supabase) {
    await supabase.from('mensajes_wa').update({ texto, editado: true }).eq('msg_id', msgId)
  }
}

// ── SIGTERM: liberar locks antes de que PM2 mate el proceso ─────────────────
// Crítico para pm2 reload: el proceso viejo debe soltar los locks para que
// el proceso nuevo pueda adquirirlos y reconectar las sesiones.
process.once('SIGTERM', async () => {
  _waLog('PROC', { evento: 'SIGTERM_recibido', sesiones_activas: sesiones.size })
  const releases = []
  for (const [num, entrada] of sesiones.entries()) {
    if (entrada.heartbeatInterval) {
      clearInterval(entrada.heartbeatInterval)
      entrada.heartbeatInterval = null
    }
    if (entrada.reconcileInterval) {
      clearInterval(entrada.reconcileInterval)
      entrada.reconcileInterval = null
    }
    if (entrada.lockOwner) releases.push(_releaseLock(num, entrada.lockOwner))
  }
  await Promise.allSettled(releases)
  _waLog('PROC', { evento: 'locks_liberados', count: releases.length })
  // Breve pausa para que el log se escriba antes de salir
  setTimeout(() => process.exit(0), 300)
})
