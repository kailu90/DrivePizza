/**
 * Drive Pizza — Push Notifications Routes
 * Deploy: scp scripts/push.routes.js hetzner:/root/backend/src/modules/push/push.routes.js
 *
 * Dependencia: npm install web-push (en el backend)
 *
 * Variables de entorno requeridas (.env en el servidor):
 *   VAPID_PUBLIC_KEY=...
 *   VAPID_PRIVATE_KEY=...
 *   VAPID_EMAIL=mailto:soporte@drivepizza.com
 *
 * Generar claves: npx web-push generate-vapid-keys
 * Pegar VAPID_PUBLIC_KEY también en public/PaginaWeb/js/pwa.js
 */

import webpush from 'web-push'
import { supabase } from '../../config/supabase.js'

const VAPID_PUBLIC  = process.env.VAPID_PUBLIC_KEY
const VAPID_PRIVATE = process.env.VAPID_PRIVATE_KEY
const VAPID_EMAIL   = process.env.VAPID_EMAIL || 'mailto:soporte@drivepizza.com'

webpush.setVapidDetails(VAPID_EMAIL, VAPID_PUBLIC, VAPID_PRIVATE)

export default async function pushRoutes(fastify) {

  /**
   * POST /push/subscribe
   * Body: { userId: string (UUID Supabase Auth), subscription: PushSubscription JSON }
   * Guarda o actualiza la suscripción push del usuario.
   */
  fastify.post('/push/subscribe', async (req, reply) => {
    const { userId, subscription } = req.body ?? {}
    if (!userId || !subscription?.endpoint) {
      return reply.code(400).send({ error: 'invalid_body' })
    }

    const { error } = await supabase
      .from('fid_push_subscriptions')
      .upsert(
        { user_id: userId, subscription, updated_at: new Date().toISOString() },
        { onConflict: 'user_id' }
      )

    if (error) {
      fastify.log.error({ error }, '[push] Error guardando suscripción')
      return reply.code(500).send({ error: 'db_error' })
    }
    return { ok: true }
  })

  /**
   * POST /push/send
   * Body: { userId: string, title: string, body: string, url?: string, tag?: string }
   * Endpoint interno — llamar desde el flujo de fidelizacion al sumar puntos.
   * Ejemplo de uso:
   *   await fetch('http://localhost:3000/push/send', {
   *     method: 'POST', headers: { 'Content-Type': 'application/json' },
   *     body: JSON.stringify({ userId, title: '¡+50 puntos!', body: 'Gracias por tu pedido...', tag: 'puntos' })
   *   })
   */
  fastify.post('/push/send', async (req, reply) => {
    const { userId, title, body, url, tag } = req.body ?? {}
    if (!userId) return reply.code(400).send({ error: 'invalid_body' })

    const { data, error } = await supabase
      .from('fid_push_subscriptions')
      .select('subscription')
      .eq('user_id', userId)
      .single()

    if (error || !data) {
      return reply.code(404).send({ error: 'no_subscription' })
    }

    const payload = JSON.stringify({
      title: title ?? 'Drive Pizza',
      body:  body  ?? '',
      url:   url   ?? '/PaginaWeb/menu.html?v=cuenta',
      tag:   tag   ?? 'dp-notif',
    })

    try {
      await webpush.sendNotification(data.subscription, payload)
      return { ok: true }
    } catch (err) {
      fastify.log.warn({ statusCode: err.statusCode }, '[push] Error enviando push')

      // Suscripción expirada o inválida → limpiar BD
      if (err.statusCode === 410 || err.statusCode === 404) {
        await supabase.from('fid_push_subscriptions').delete().eq('user_id', userId)
      }
      return reply.code(500).send({ error: 'push_failed', detail: err.message })
    }
  })

}
