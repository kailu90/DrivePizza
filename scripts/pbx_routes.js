import { readFileSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import { startDevStateSync, queueState, lastState } from './devstate.js'
import { sendAmiAction } from '../../config/ami-events.js'
import { supabase } from '../../config/supabase.js'
import { iniciarPbxLogger, registrarExtensionUsuario, registrarIvrConnect, getIvrConnected, getIvrConnectedBga, getIvrConnectedCar, setWsClients, getEnProgreso, getExtensionUsuarios } from './pbxLogger.js'
import { wsBroadcast } from '../../shared/ws-notify.js'
import { redis } from '../../config/redis.js'

const REDIS_KEY         = 'pbx:queue:connected'
const REDIS_IVR_BGA_KEY = 'pbx:queue:ivr:bga'
const REDIS_IVR_CAR_KEY = 'pbx:queue:ivr:car'
const IVR_QUEUES_BGA    = ['801','802','803','804','805','806']
const IVR_QUEUES_CAR    = ['811','812']

const REDIS_USERS_KEY = 'pbx:queue:usernames'

async function restoreQueueState() {
    try {
        const [extensions, usernames, ivrBgaExts, ivrCarExts] = await Promise.all([
            redis.smembers(REDIS_KEY),
            redis.hgetall(REDIS_USERS_KEY),
            redis.smembers(REDIS_IVR_BGA_KEY),
            redis.smembers(REDIS_IVR_CAR_KEY),
        ])
        // Restaurar usernames
        if (usernames) {
            for (const [ext, username] of Object.entries(usernames)) {
                registrarExtensionUsuario(ext, username)
            }
            console.log('[queue] Usernames restaurados:', Object.keys(usernames).length)
        }
        // Restaurar IVR por ciudad
        const ivrRestoreMap = [
            { exts: ivrBgaExts, queues: IVR_QUEUES_BGA, ciudad: 'bucaramanga' },
            { exts: ivrCarExts, queues: IVR_QUEUES_CAR, ciudad: 'cartago' },
        ]
        for (const { exts, queues, ciudad } of ivrRestoreMap) {
            if (!exts || !exts.length) continue
            console.log(`[queue] Restaurando IVR ${ciudad} desde Redis:`, exts)
            for (const ext of exts) {
                registrarIvrConnect(ext, true, ciudad)
                if (process.env.ENABLE_PBX) {
                    for (const q of queues) {
                        await sendAmiAction({
                            Action:         'QueueAdd',
                            Queue:          q,
                            Interface:      'Local/' + ext + '@queue-cc/n',
                            MemberName:     'Agente ' + ext,
                            StateInterface: 'Custom:cc' + ext,
                            Penalty:        '0',
                            Paused:         'false',
                            Ringinuse:      'no',
                        }).catch(() => {})
                        await sendAmiAction({
                            Action:    'QueuePause',
                            Interface: 'Local/' + ext + '@queue-cc/n',
                            Queue:     q,
                            Paused:    'false',
                        }).catch(() => {})
                    }
                }
            }
        }
        // Restaurar queue 800 conectados
        if (!extensions.length) return
        console.log('[queue] Restaurando estado desde Redis:', extensions)
        for (const ext of extensions) {
            queueState[ext] = 'connected'
            if (process.env.ENABLE_PBX) {
                await sendAmiAction({
                    Action:    'QueuePause',
                    Interface: 'Local/' + ext + '@queue-cc/n',
                    Queue:     '800',
                    Paused:    'false',
                }).catch(e => console.error('[queue] QueuePause restore error cc' + ext + ':', e.message))
            }
            console.log('[queue] ' + ext + ' -> restaurado (connected)')
        }
    } catch (e) {
        console.error('[queue] Error restaurando estado:', e.message)
    }
}

const __dirname = dirname(fileURLToPath(import.meta.url))

export async function pbxRoutes(fastify, options = {}) {
    const { wsClients } = options
    fastify.get('/pbx', async (req, reply) => {
        const html = readFileSync(join(__dirname, 'softphone.html'), 'utf8')
        return reply.type('text/html').send(html)
    })

    fastify.get('/pbx/jssip.min.js', async (req, reply) => {
        const js = readFileSync(join(__dirname, 'jssip.min.js'))
        return reply.type('application/javascript').send(js)
    })

    // ── Queue: conectar asesor al IVR ──────────────────────────────
    fastify.post('/pbx/queue/connect', async (req, reply) => {
        const { extension, username } = req.body || {}
        if (!extension) return reply.status(400).send({ error: 'extension required' })
        try {
            if (process.env.ENABLE_PBX) {
                await sendAmiAction({
                    Action: 'QueuePause',
                    Interface: 'Local/' + extension + '@queue-cc/n',
                    Queue: '800',
                    Paused: 'false',
                })
            }
            const yaConectado = queueState[extension] === 'connected'
            queueState[extension] = 'connected'
            redis.sadd(REDIS_KEY, extension).catch(() => {})
            if (username) redis.hset(REDIS_USERS_KEY, extension, username).catch(() => {})
            registrarExtensionUsuario(extension, username)
            console.log('[queue] ' + extension + ' -> conectado')
            if (supabase && !yaConectado) {
                supabase.from('sesiones_agente').insert({ extension, username: username || null, evento: 'connect' })
                    .then(({ error }) => { if (error) console.error('[queue] Error sesion connect:', error.message) })
                wsBroadcast(wsClients, 'pbx:sesion')
            }
            return { ok: true }
        } catch (e) {
            console.error('[queue] connect error:', e.message)
            return reply.status(500).send({ error: e.message })
        }
    })

    // ── Queue: desconectar asesor del IVR ─────────────────────────
    fastify.post('/pbx/queue/disconnect', async (req, reply) => {
        const { extension, username } = req.body || {}
        if (!extension) return reply.status(400).send({ error: 'extension required' })
        try {
            if (process.env.ENABLE_PBX) {
                await sendAmiAction({
                    Action: 'QueuePause',
                    Interface: 'Local/' + extension + '@queue-cc/n',
                    Queue: '800',
                    Paused: 'true',
                })
            }
            const yaDesconectado = queueState[extension] !== 'connected'
            queueState[extension] = 'disconnected'
            redis.srem(REDIS_KEY, extension).catch(() => {})
            registrarExtensionUsuario(extension, null)
            console.log('[queue] ' + extension + ' -> desconectado')
            if (supabase && !yaDesconectado) {
                supabase.from('sesiones_agente').insert({ extension, username: username || null, evento: 'disconnect' })
                    .then(({ error }) => { if (error) console.error('[queue] Error sesion disconnect:', error.message) })
                wsBroadcast(wsClients, 'pbx:sesion')
            }
            return { ok: true }
        } catch (e) {
            console.error('[queue] disconnect error:', e.message)
            return reply.status(500).send({ error: e.message })
        }
    })


    // -- IVR publico: conectar asesor por ciudad
    fastify.post('/pbx/queue/connect-ivr', async (req, reply) => {
        const { extension, ciudad = 'bucaramanga' } = req.body || {}
        if (!extension) return reply.status(400).send({ error: 'extension required' })
        const queues   = ciudad === 'cartago' ? IVR_QUEUES_CAR : IVR_QUEUES_BGA
        const redisKey = ciudad === 'cartago' ? REDIS_IVR_CAR_KEY : REDIS_IVR_BGA_KEY
        try {
            if (process.env.ENABLE_PBX) {
                for (const q of queues) {
                    await sendAmiAction({
                        Action:         'QueueAdd',
                        Queue:          q,
                        Interface:      'Local/' + extension + '@queue-cc/n',
                        MemberName:     'Agente ' + extension,
                        StateInterface: 'Custom:cc' + extension,
                        Penalty:        '0',
                        Paused:         'false',
                        Ringinuse:      'no',
                    }).catch(() => {})
                    await sendAmiAction({
                        Action:    'QueuePause',
                        Interface: 'Local/' + extension + '@queue-cc/n',
                        Queue:     q,
                        Paused:    'false',
                    }).catch(() => {})
                }
            }
            registrarIvrConnect(extension, true, ciudad)
            redis.sadd(redisKey, extension).catch(() => {})
            const usernameIvr = getExtensionUsuarios().get(extension) || null
            supabase.from('sesiones_agente').insert({ extension, username: usernameIvr, evento: 'ivr_connect' }).then(() => {}).catch(() => {})
            console.log(`[queue] ${extension} -> conectado IVR ${ciudad} (queues: ${queues.join(',')})`)
            wsBroadcast(wsClients, 'pbx:sesion')
            return { ok: true }
        } catch (e) {
            console.error('[queue] connect-ivr error:', e.message)
            return reply.status(500).send({ error: e.message })
        }
    })

    // -- IVR publico: desconectar asesor por ciudad
    fastify.post('/pbx/queue/disconnect-ivr', async (req, reply) => {
        const { extension, ciudad = 'bucaramanga' } = req.body || {}
        if (!extension) return reply.status(400).send({ error: 'extension required' })
        const queues   = ciudad === 'cartago' ? IVR_QUEUES_CAR : IVR_QUEUES_BGA
        const redisKey = ciudad === 'cartago' ? REDIS_IVR_CAR_KEY : REDIS_IVR_BGA_KEY
        try {
            if (process.env.ENABLE_PBX) {
                for (const q of queues) {
                    await sendAmiAction({
                        Action:    'QueueRemove',
                        Queue:     q,
                        Interface: 'Local/' + extension + '@queue-cc/n',
                    }).catch(() => {})
                }
            }
            registrarIvrConnect(extension, false, ciudad)
            redis.srem(redisKey, extension).catch(() => {})
            const usernameIvrD = getExtensionUsuarios().get(extension) || null
            supabase.from('sesiones_agente').insert({ extension, username: usernameIvrD, evento: 'ivr_disconnect' }).then(() => {}).catch(() => {})
            console.log(`[queue] ${extension} -> desconectado IVR ${ciudad} (queues: ${queues.join(',')})`)
            wsBroadcast(wsClients, 'pbx:sesion')
            return { ok: true }
        } catch (e) {
            console.error('[queue] disconnect-ivr error:', e.message)
            return reply.status(500).send({ error: e.message })
        }
    })

    // ── Llamadas recientes por extensión ──────────────────────────
    fastify.get('/pbx/calls/recent', async (req, reply) => {
        const { extension } = req.query
        if (!supabase) return []
        let query = supabase
            .from('llamadas')
            .select('extension, username, numero_cliente, hora_inicio, duracion_seg, estado, direccion, sede')
            .order('hora_inicio', { ascending: false })
            .limit(100)
        if (extension) query = query.eq('extension', extension)
        const { data, error } = await query
        if (error) return reply.status(500).send({ error: error.message })
        const calls = data || []

        // Enriquecer username faltante desde sesiones_agente
        const sinNombre = [...new Set(calls.filter(c => !c.username && c.extension).map(c => c.extension))]
        if (sinNombre.length) {
            const { data: sesiones } = await supabase
                .from('sesiones_agente')
                .select('extension, username')
                .in('extension', sinNombre)
                .not('username', 'is', null)
                .order('id', { ascending: false })
            if (sesiones) {
                const mapa = {}
                for (const s of sesiones) {
                    if (!mapa[s.extension]) mapa[s.extension] = s.username
                }
                calls.forEach(c => { if (!c.username && mapa[c.extension]) c.username = mapa[c.extension] })
            }
        }

        return calls
    })

    // ── Limpiar llamadas zombie al reconectar ─────────────────────
    // Cierra cualquier llamada en_curso > 2 min para una extensión.
    // Se llama desde pbxPanel al primer 'registered' tras recargar la página.
    fastify.post('/pbx/calls/end-stale', async (req, reply) => {
        const { extension } = req.body || {}
        if (!extension) return reply.status(400).send({ error: 'extension required' })
        if (!supabase) return { ok: true, updated: 0 }
        try {
            const cutoff = new Date(Date.now() - 2 * 60 * 1000).toISOString()
            const { data, error } = await supabase
                .from('llamadas')
                .update({ estado: 'perdida' })
                .eq('extension', extension)
                .eq('estado', 'en_curso')
                .lt('hora_inicio', cutoff)
                .select('id')
            if (error) throw error
            const n = data?.length || 0
            if (n > 0) {
                console.log(`[pbx] end-stale: ${n} llamada(s) zombie cerradas para ext ${extension}`)
                wsBroadcast(wsClients, 'pbx:llamada')
            }
            return { ok: true, updated: n }
        } catch (e) {
            console.error('[pbx] end-stale error:', e.message)
            return reply.status(500).send({ error: e.message })
        }
    })

    // ── Sesiones recientes de todos los asesores ──────────────────
    fastify.get('/pbx/sessions/recent', async (req, reply) => {
        if (!supabase) return []
        const { data, error } = await supabase
            .from('sesiones_agente')
            .select('id, extension, username, evento, timestamp')
            .order('timestamp', { ascending: false })
            .limit(100)
        if (error) return reply.status(500).send({ error: error.message })
        return data || []
    })

    // ── Estado de todos los agentes ───────────────────────────────
    fastify.get('/pbx/agents/status', async (req, reply) => {
        const EXTENSIONS = ['8000','8001','8002','8003','8004','8005','8006','8007','8008','8009','8010','8011','8012','8013','8014','8015','8016','8017','8018','8019','8020']
        const enProgreso = getEnProgreso()
        const extUsuarios = getExtensionUsuarios()

        // Consultar Supabase como fuente de verdad para llamadas en_curso
        // (enProgreso puede limpiarse por eventos intermedios de Asterisk)
        let enCursoSupa = {}
        if (supabase) {
            const { data } = await supabase
                .from('llamadas')
                .select('extension, numero_cliente, hora_inicio')
                .eq('estado', 'en_curso')
            if (data) data.forEach(c => { if (c.extension) enCursoSupa[c.extension] = c })
        }

        return EXTENSIONS.map(ext => {
            const memRec  = [...enProgreso.values()].find(c => c.extension === ext)
            const supaRec = enCursoSupa[ext]
            const inCall  = !!memRec || !!supaRec
            const ivrBga = getIvrConnectedBga(ext)
            const ivrCtg = getIvrConnectedCar(ext)
            return {
                extension:         ext,
                username:          extUsuarios.get(ext) || null,
                sip_registered:    lastState[ext] === 'NOT_INUSE',
                queue_connected:   queueState[ext] === 'connected',
                in_call:           inCall,
                ivr_connected:     ivrBga || ivrCtg,
                ivr_connected_bga: ivrBga,
                ivr_connected_car: ivrCtg,
                numero_cliente:    memRec?.numero_cliente || supaRec?.numero_cliente || null,
                hora_inicio:       memRec?.hora_inicio?.toISOString() || supaRec?.hora_inicio || null,
            }
        })
    })

    // ── Queue: estado actual del asesor ───────────────────────────
    fastify.get('/pbx/queue/status', async (req, reply) => {
        const { extension } = req.query
        if (!extension) return reply.status(400).send({ error: 'extension required' })
        const connected = queueState[extension] === 'connected'
        return { extension, connected }
    })

    await restoreQueueState()
    startDevStateSync(
        (ext) => {
            // Auto-disconnect: SIP se cayó estando en cola
            const username = getExtensionUsuarios().get(ext) || null
            redis.srem(REDIS_KEY, ext).catch(() => {})
            console.log('[queue] Auto-disconnect (devstate UNAVAILABLE):', ext)
            if (supabase) {
                supabase.from('sesiones_agente').insert({ extension: ext, username, evento: 'disconnect' })
                    .then(({ error }) => { if (error) console.error('[queue] Error sesion auto-disconnect:', error.message) })
            }
            // Si estaba en IVR → desconectar de ambas ciudades
            const ivrDisconnectMap = [
                { ciudad: 'bucaramanga', queues: IVR_QUEUES_BGA, redisKey: REDIS_IVR_BGA_KEY, connected: getIvrConnectedBga(ext) },
                { ciudad: 'cartago',     queues: IVR_QUEUES_CAR, redisKey: REDIS_IVR_CAR_KEY, connected: getIvrConnectedCar(ext) },
            ]
            for (const { ciudad, queues, redisKey, connected } of ivrDisconnectMap) {
                if (!connected) continue
                console.log(`[queue] Auto-disconnect IVR ${ciudad} por caída de SIP:`, ext)
                if (process.env.ENABLE_PBX) {
                    for (const q of queues) {
                        sendAmiAction({ Action: 'QueueRemove', Queue: q, Interface: 'Local/' + ext + '@queue-cc/n' }).catch(() => {})
                    }
                }
                registrarIvrConnect(ext, false, ciudad)
                redis.srem(redisKey, ext).catch(() => {})
                supabase.from('sesiones_agente').insert({ extension: ext, username, evento: 'ivr_disconnect' }).then(() => {}).catch(() => {})
            }
        },
        () => wsBroadcast(wsClients, 'pbx:sesion'),
        (ext) => {
            // Auto-reconnect: SIP volvió después de caída, estaba en cola → restaurar Redis
            const username = getExtensionUsuarios().get(ext) || null
            redis.sadd(REDIS_KEY, ext).catch(() => {})
            console.log('[queue] Auto-reconnect (volvió de caída):', ext)
            wsBroadcast(wsClients, 'pbx:sesion')
        },
    )
    setWsClients(wsClients)
    iniciarPbxLogger()
}
