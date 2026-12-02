import { WS_URL, HETZNER_URL } from '../Api/config.js'
import { supabase } from '../Api/supabaseConfig.js'

// ── Auth — solo admin / callcenter-admin ──────────────────────────────────────
const { data: { user } } = await supabase.auth.getUser()
if (!user) { window.top.location.href = '../index.html'; throw new Error('no auth') }
const { data: perfil } = await supabase.from('usuarios').select('rol').eq('id', user.id).single()
if (!['admin', 'callcenter-admin'].includes(perfil?.rol)) {
  window.top.location.href = '../index.html'; throw new Error('sin acceso')
}

// ── State ─────────────────────────────────────────────────────────────────────
const MAX_LOG      = 150
const MAX_CARD_LOG = 5       // entradas por card
const DISCONNECT_ALERT_MS = 2 * 60_000  // 2 minutos

const sessions = new Map()   // numero → { numero, sede, status, ultima_conexion, msgs,
                              //            degraded, degradedAt, badSessions, decryptFails,
                              //            recovering, recoveryAt,
                              //            sinAck, sinAckCount, sinAckOldestAge, sinAckAt,
                              //            sessionLogs[], disconnectTimer, disconnectedSince, disconnectAlerted }
const logEntries = []
let _ws      = null
let _wsRetry = 0

const DR_NAMES = {
  401: 'loggedOut',
  403: 'forbidden',
  408: 'connectionLost',
  428: 'connectionClosed',
  440: 'connectionReplaced',
  500: 'badSession',
  503: 'unavailableService',
  515: 'restartRequired',
}

const STATUS_LABEL = {
  conectado:    'Conectado',
  reconectando: 'Reconectando...',
  conectando:   'Conectando...',
  esperando_qr: 'Esperando QR',
  desconectado: 'Desconectado',
}

// ── Alarma de sonido (Web Audio API — sin archivo externo) ────────────────────
function _playAlarm() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)()
    // Compresor para maximizar volumen percibido
    const comp = ctx.createDynamicsCompressor()
    comp.threshold.value = -6
    comp.ratio.value = 4
    comp.connect(ctx.destination)

    const beep = (freq, start, dur) => {
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      o.connect(g); g.connect(comp)
      o.type = 'square'; o.frequency.value = freq
      g.gain.setValueAtTime(0.8, ctx.currentTime + start)
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + start + dur)
      o.start(ctx.currentTime + start)
      o.stop(ctx.currentTime + start + dur)
    }
    // Tres beeps rápidos × 2 ráfagas
    beep(960, 0.00, 0.14)
    beep(960, 0.18, 0.14)
    beep(960, 0.36, 0.14)
    beep(760, 0.60, 0.14)
    beep(960, 0.78, 0.14)
    beep(760, 0.96, 0.14)
  } catch {}
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function timeAgo(iso) {
  if (!iso) return '—'
  const s = Math.floor((Date.now() - new Date(iso)) / 1000)
  if (s < 60)   return `hace ${s}s`
  if (s < 3600) return `hace ${Math.floor(s / 60)}min`
  return `hace ${Math.floor(s / 3600)}h`
}

function nowTime() {
  return new Date().toLocaleTimeString('es-CO', { hour12: false })
}

// ── Log por sesión ────────────────────────────────────────────────────────────
function addSessionLog(numero, tipo, msg) {
  const s = sessions.get(numero)
  if (!s) return
  s.sessionLogs.push({ time: nowTime(), tipo, msg })
  if (s.sessionLogs.length > MAX_CARD_LOG) s.sessionLogs.shift()
}

// ── Alerta desconexión sostenida (>2 min) ─────────────────────────────────────
function _alertDisconnect(numero) {
  const s = sessions.get(numero)
  if (!s || s.status !== 'desconectado') return
  s.disconnectAlerted = true
  s.disconnectTimer   = null
  renderCards()
  _playAlarm()
  addSessionLog(numero, 'alerta', '⚠ Sin conexión >2 min — requiere atención')
  addLog('desconectado', s.sede, `ALERTA: ${s.sede} lleva >2 min desconectada`)
  try { window.opener?.postMessage({ type: 'wa-alert' }, '*') } catch {}
}

// ── Notificar shell (flash botón) ─────────────────────────────────────────────
function _notifyShell() {
  try { window.opener?.postMessage({ type: 'wa-alert' }, '*') } catch {}
}

// ── Recovery action ───────────────────────────────────────────────────────────
async function _recrearSocket(numero) {
  const s = sessions.get(numero)
  if (!s || s.recovering) return
  const sede = s.sede

  s.recovering = true
  s.recoveryAt = new Date().toISOString()
  renderCards()
  addLog('info', sede, `Recreando socket (conservando auth)...`)

  try {
    const res  = await fetch(`${HETZNER_URL}/wa/admin/sesiones/${numero}/recrear-socket`, { method: 'POST' })
    const data = await res.json()
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
    const snap = data.snapshot
    addLog('info', sede,
      `Socket recreado — previo: sent=${snap?.msgSent ?? '?'} recv=${snap?.msgRecv ?? '?'} ` +
      `uptime=${snap?.uptimeMs != null ? Math.round(snap.uptimeMs / 1000) + 's' : '?'} — ` +
      `aguardando primer entrante...`
    )
  } catch (e) {
    s.recovering = false
    renderCards()
    addLog('info', sede, `Error al recrear socket: ${e.message}`)
  }
}

// ── Render cards ──────────────────────────────────────────────────────────────
function renderCards() {
  const el = document.getElementById('mon-cards')
  if (!sessions.size) {
    el.innerHTML = '<div class="mon-empty">Sin sesiones registradas</div>'
    return
  }
  const order = { desconectado: 0, esperando_qr: 1, reconectando: 2, conectando: 2, conectado: 3 }
  el.innerHTML = [...sessions.values()]
    .sort((a, b) => {
      // Alertas de desconexión siempre primero
      const aAlert = a.disconnectAlerted ? -10 : 0
      const bAlert = b.disconnectAlerted ? -10 : 0
      if (aAlert !== bAlert) return aAlert - bAlert
      const da = a.degraded ? -1 : 0, db = b.degraded ? -1 : 0
      return (order[a.status] ?? 0) - (order[b.status] ?? 0) || db - da || a.sede.localeCompare(b.sede)
    })
    .map(s => {
      const isDisc    = s.disconnectAlerted && s.status === 'desconectado'
      const isDeg     = s.degraded && s.status === 'conectado' && !isDisc
      const isRec     = s.recovering
      const isStream  = s.streamDegraded && s.status === 'conectado' && !isDeg && !isRec
      const isSinAck  = s.sinAck && s.status === 'conectado' && !isDeg && !isRec && !isStream
      const cardMod   = isDisc   ? ' mon-card--disconnect-alert'
        : isStream ? ' mon-card--stream-degraded'
        : isRec    ? ' mon-card--recovering'
        : isDeg    ? ' mon-card--degraded'
        : isSinAck ? ' mon-card--sin-ack'
        : ''
      const badge = isDisc
        ? '<span class="mon-badge mon-badge--disconnect-alert">SIN CONEXIÓN</span>'
        : isStream
          ? '<span class="mon-badge mon-badge--stream-degraded">STREAM SORDO</span>'
          : isRec
            ? '<span class="mon-badge mon-badge--recovering">Recreando...</span>'
            : isDeg
              ? '<span class="mon-badge mon-badge--degraded">Degradado</span>'
              : isSinAck
                ? '<span class="mon-badge mon-badge--sin-ack">Sin ACK</span>'
                : ''
      const statLabel = isDisc   ? `Desconectado >2 min — ${timeAgo(s.disconnectedSince)}`
        : isStream ? `Sordo ${s.streamSilentMin} min · ping sin respuesta`
        : isRec    ? 'Recreando conexión...'
        : isDeg    ? `Conectado · Sin entrantes · ${s.badSessions ?? 0} bad sessions`
        : isSinAck ? `Sin ACK · ${s.sinAckCount} msg · +${s.sinAckOldestAge} min`
        : STATUS_LABEL[s.status] || s.status
      const statMod = isDisc ? 'disconnect-alert' : isStream ? 'stream-degraded' : isRec ? 'recovering' : isDeg ? 'degraded' : isSinAck ? 'sin-ack' : s.status
      const metaExtra = isDeg && !isRec
        ? `<br>Degradado: ${timeAgo(s.degradedAt)} · Decrypt fails: <b>${s.decryptFails ?? 0}</b>`
        : isRec
          ? `<br>Recovery iniciado: ${timeAgo(s.recoveryAt)}`
          : isStream
            ? `<br>Sin entrantes desde: ${timeAgo(s.streamDegradedAt)}`
            : isSinAck
              ? `<br>Sin ACK desde: ${timeAgo(s.sinAckAt)}`
              : ''
      const btnRec = isDeg && !isRec
        ? `<button class="mon-btn-recrear" data-numero="${s.numero}">Recrear conexión</button>`
        : ''
      const miniLog = s.sessionLogs?.length
        ? `<div class="mon-card-log">${[...s.sessionLogs].reverse().map(e =>
            `<div class="mon-clog-entry mon-clog--${e.tipo}">
              <span class="mon-clog-time">${e.time}</span>
              <span class="mon-clog-msg">${e.msg}</span>
            </div>`).join('')}</div>`
        : ''
      return `
        <div class="mon-card mon-card--${s.status}${cardMod}">
          <div class="mon-card-head">
            <span class="mon-dot mon-dot--${s.status}"></span>
            <span class="mon-card-num">${s.numero}</span>
            ${badge}
          </div>
          <div class="mon-card-sede">${s.sede}</div>
          <div class="mon-card-stat mon-card-stat--${statMod}">${statLabel}</div>
          <div class="mon-card-meta">
            Última actualización: ${timeAgo(s.ultima_conexion)}<br>
            Mensajes sesión: <b>${s.msgs}</b>${metaExtra}
          </div>
          ${miniLog}
          ${btnRec}
        </div>
      `
    }).join('')
}

// Delegación de eventos para botón de recovery
document.getElementById('mon-cards').addEventListener('click', e => {
  const btn = e.target.closest('.mon-btn-recrear')
  if (btn) _recrearSocket(btn.dataset.numero)
})

// ── Render log ────────────────────────────────────────────────────────────────
function renderLog() {
  const el    = document.getElementById('mon-log')
  const count = document.getElementById('log-count')
  count.textContent = `${logEntries.length} eventos`
  if (!logEntries.length) {
    el.innerHTML = '<div class="mon-empty">Esperando eventos...</div>'
    return
  }
  const wasAtBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 60
  el.innerHTML = logEntries.map(e => `
    <div class="mon-entry mon-entry--${e.tipo}">
      <span class="mon-entry-time">${e.time}</span>
      <span class="mon-entry-sede">${e.label}</span>
      <span class="mon-entry-msg">${e.msg}</span>
    </div>
  `).join('')
  if (wasAtBottom) el.scrollTop = el.scrollHeight
}

function addLog(tipo, label, msg) {
  logEntries.push({ tipo, label, msg, time: nowTime() })
  if (logEntries.length > MAX_LOG) logEntries.shift()
  renderLog()
}

// ── Cargar sesiones desde Supabase ────────────────────────────────────────────
async function loadSessions() {
  const { data, error } = await supabase
    .from('sesiones_wa')
    .select('numero, sede, status, ultima_conexion')
    .order('sede')
  if (error || !data) return
  for (const s of data) {
    const prev = sessions.get(s.numero)
    sessions.set(s.numero, {
      numero:            s.numero,
      sede:              s.sede,
      status:            s.status,
      ultima_conexion:   s.ultima_conexion,
      msgs:              prev?.msgs ?? 0,
      sinAck:            prev?.sinAck ?? false,
      sinAckCount:       prev?.sinAckCount ?? 0,
      sinAckOldestAge:   prev?.sinAckOldestAge ?? 0,
      sinAckAt:          prev?.sinAckAt ?? null,
      sessionLogs:       prev?.sessionLogs ?? [],
      disconnectTimer:   prev?.disconnectTimer ?? null,
      disconnectedSince: prev?.disconnectedSince ?? null,
      disconnectAlerted: prev?.disconnectAlerted ?? false,
    })
  }
  renderCards()
}

// ── WebSocket ─────────────────────────────────────────────────────────────────
function setDot(estado) {
  document.getElementById('ws-dot').className = `mon-ws-dot mon-ws-dot--${estado}`
}

function connectWs() {
  setDot('reconectando')
  _ws = new WebSocket(WS_URL)

  _ws.onopen = () => {
    _wsRetry = 0
    setDot('ok')
    addLog('info', 'Monitor', 'WebSocket conectado')
    loadSessions()
  }

  _ws.onmessage = e => {
    try {
      const msg  = JSON.parse(e.data)
      const s    = sessions.get(msg.numero)
      const sede = msg.sede || s?.sede || msg.numero || '?'

      // ── wa:status ──
      if (msg.tipo === 'wa:status') {
        if (s) {
          s.status          = msg.status
          s.sede            = sede
          s.ultima_conexion = new Date().toISOString()
          if (msg.status === 'conectado' && !s.recovering) {
            s.degraded = false; s.degradedAt = null
            s.sinAck = false; s.sinAckCount = 0; s.sinAckAt = null
            s.streamDegraded = false; s.streamDegradedAt = null; s.streamSilentMin = 0
          }
          // ── Timer desconexión ──
          if (msg.status === 'desconectado') {
            if (!s.disconnectTimer) {
              s.disconnectedSince = new Date().toISOString()
              s.disconnectTimer   = setTimeout(() => _alertDisconnect(msg.numero), DISCONNECT_ALERT_MS)
            }
          } else {
            // Reconectando o conectado → cancelar timer
            if (s.disconnectTimer) { clearTimeout(s.disconnectTimer); s.disconnectTimer = null }
            s.disconnectedSince   = null
            s.disconnectAlerted   = false
          }
        } else {
          sessions.set(msg.numero, { numero: msg.numero, sede, status: msg.status,
            ultima_conexion: new Date().toISOString(), msgs: 0,
            degraded: false, degradedAt: null, badSessions: 0, decryptFails: 0,
            recovering: false, recoveryAt: null,
            sinAck: false, sinAckCount: 0, sinAckOldestAge: 0, sinAckAt: null,
            streamDegraded: false, streamDegradedAt: null, streamSilentMin: 0,
            sessionLogs: [], disconnectTimer: null, disconnectedSince: null, disconnectAlerted: false })
        }
        renderCards()

        const tipo  = { conectado: 'conectado', reconectando: 'reconectando', desconectado: 'desconectado' }[msg.status] || 'info'
        const razon = msg.codigo ? ` — ${DR_NAMES[msg.codigo] || 'desconocido'} (${msg.codigo})` : ''
        const razonCorta = msg.codigo ? ` (${DR_NAMES[msg.codigo] || msg.codigo})` : ''
        addLog(tipo, sede, `${STATUS_LABEL[msg.status] || msg.status}${razon}`)
        addSessionLog(msg.numero, tipo, `${STATUS_LABEL[msg.status] || msg.status}${razonCorta}`)
      }

      // ── wa:qr ──
      if (msg.tipo === 'wa:qr') {
        if (s) { s.status = 'esperando_qr'; s.ultima_conexion = new Date().toISOString(); renderCards() }
        addLog('qr', sede, 'QR generado — pendiente escaneo')
        addSessionLog(msg.numero, 'qr', 'QR generado — pendiente escaneo')
      }

      // ── wa:mensaje — contar entrantes; limpiar degraded si llega tras recovery ──
      if (msg.tipo === 'wa:mensaje' && !msg.fromMe && s) {
        s.msgs++
        if (s.recovering) {
          // Primer mensaje tras recreación de socket — recovery confirmado en frontend
          s.recovering   = false
          s.degraded     = false
          s.recoveryAt   = null
          addLog('conectado', sede, 'Primer mensaje entrante recibido tras recreación — sesión recuperada')
        }
        renderCards()
      }

      // ── wa:session_degraded ──
      if (msg.tipo === 'wa:session_degraded') {
        if (s) {
          s.degraded     = true
          s.degradedAt   = new Date().toISOString()
          s.badSessions  = msg.badSessions  ?? 0
          s.decryptFails = msg.decryptFails ?? 0
          renderCards()
        }
        addLog('reconectando', sede,
          `SESSION DEGRADED — ${msg.badSessions ?? '?'} bad sessions · ` +
          `recv=${msg.msgRecv} sent=${msg.msgSent} · ` +
          `decrypt fails=${msg.decryptFails ?? 0} · ` +
          `Hipótesis: disrupción Signal (sin confirmar)`
        )
        addSessionLog(msg.numero, 'reconectando', `Degradado — ${msg.badSessions ?? '?'} bad sessions · decrypt fails=${msg.decryptFails ?? 0}`)
      }

      // ── wa:recovery_socket_open ── (fase 1: socket abierto)
      if (msg.tipo === 'wa:recovery_socket_open') {
        if (s) {
          s.recovering = false
          s.degraded   = false
          renderCards()
        }
        const downStr = msg.downtime_ms != null ? `${(msg.downtime_ms / 1000).toFixed(1)}s` : '?'
        addLog('conectado', sede, `Socket recuperado — downtime=${downStr}${msg.is_proactive ? ' (proactivo)' : ''}`)
        addSessionLog(msg.numero, 'conectado', `Socket recuperado — downtime=${downStr}`)
      }

      // ── wa:recovery_complete ── (fase 2: tráfico confirmado)
      if (msg.tipo === 'wa:recovery_complete') {
        if (s) {
          s.recovering = false
          s.degraded   = false
          renderCards()
        }
        const ttf = msg.ttf_ms != null ? `${(msg.ttf_ms / 1000).toFixed(1)}s` : '?'
        addLog('conectado', sede, `Tráfico confirmado post-recovery — TTF=${ttf}${msg.is_proactive ? ' (proactivo)' : ''}`)
        addSessionLog(msg.numero, 'conectado', `Tráfico confirmado — TTF=${ttf}`)
      }
      // ── wa:stream_incoming_degraded ──
      if (msg.tipo === 'wa:stream_incoming_degraded') {
        if (s) {
          s.streamDegraded    = true
          s.streamDegradedAt  = new Date().toISOString()
          s.streamSilentMin   = msg.silentMin
          renderCards()
        }
        _playAlarm()
        _notifyShell()
        addLog('warn', sede, `STREAM SORDO — ${msg.silentMin} min sin mensajes entrantes · ping sin respuesta`)
        addSessionLog(msg.numero, 'alerta', `Stream sordo ${msg.silentMin} min — ping sin respuesta`)
      }

      // ── wa:sin_ack_warning ──
      if (msg.tipo === 'wa:sin_ack_warning') {
        if (s) {
          s.sinAck         = true
          s.sinAckCount    = msg.count
          s.sinAckOldestAge = msg.oldestAgeMin
          s.sinAckAt       = new Date().toISOString()
          renderCards()
        }
        _playAlarm()
        _notifyShell()
        addLog('warn', sede,
          `SIN ACK — ${msg.count} mensaje${msg.count !== 1 ? 's' : ''} sin confirmar · más antiguo: ${msg.oldestAgeMin} min`)
        addSessionLog(msg.numero, 'warn', `Sin ACK: ${msg.count} msgs · más antiguo ${msg.oldestAgeMin} min`)
      }
    } catch {}
  }

  _ws.onclose = () => {
    setDot('desconectado')
    const delay = Math.min(1000 * Math.pow(2, _wsRetry), 30_000)
    _wsRetry++
    setTimeout(connectWs, delay)
  }

  _ws.onerror = () => setDot('desconectado')
}

// Exponer para botón de prueba en el HTML
window._testAlarm = () => {
  _playAlarm()
  _notifyShell()
}

// ── Reloj ─────────────────────────────────────────────────────────────────────
setInterval(() => {
  document.getElementById('mon-clock').textContent =
    new Date().toLocaleTimeString('es-CO', { hour12: false })
}, 1000)

// Refrescar timeAgo en cards cada 30s
setInterval(() => { if (sessions.size) renderCards() }, 30_000)

// ── Init ──────────────────────────────────────────────────────────────────────
document.getElementById('btn-refresh').addEventListener('click', async () => {
  await loadSessions()
  addLog('info', 'Monitor', 'Estado recargado desde Supabase')
})

document.getElementById('mon-clock').textContent = nowTime()
await loadSessions()
connectWs()
