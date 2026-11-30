/* ============================================================
   Drive Pizza — PWA: registro del Service Worker y push
   ============================================================ */

// Clave pública VAPID — generar con: npx web-push generate-vapid-keys
// Pegar aquí la PUBLIC key; la PRIVATE key va en .env del backend.
const VAPID_PUBLIC_KEY = '';   // TODO: completar antes de activar push

// ── Auto-registro al cargar el módulo ────────────────────────
if ('serviceWorker' in navigator) {
  navigator.serviceWorker
    .register('/PaginaWeb/sw.js', { scope: '/PaginaWeb/' })
    .then(reg => {
      console.debug('[PWA] SW registrado, scope:', reg.scope);
      _listenForUpdates(reg);
    })
    .catch(err => console.warn('[PWA] Error registrando SW:', err));
}

// Escuchar navegación enviada desde el SW (notificationclick)
navigator.serviceWorker?.addEventListener('message', event => {
  if (event.data?.type === 'sw-nav') {
    const url = new URL(event.data.url, location.origin);
    const v = url.searchParams.get('v');
    if (v && window.__dpSwitchView) window.__dpSwitchView(v);
  }
});

// ── API pública ───────────────────────────────────────────────

/**
 * Solicita permiso de notificaciones y guarda la suscripción push.
 * Llamar solo tras un gesto del usuario.
 * @param {string} userId - UUID del usuario autenticado (Supabase Auth)
 * @returns {PushSubscription|null}
 */
export async function subscribeToPush(userId) {
  if (!VAPID_PUBLIC_KEY) {
    console.warn('[PWA] VAPID_PUBLIC_KEY no configurada — push desactivado');
    return null;
  }
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return null;

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return null;

  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: _urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
    });

    await fetch('https://api.everest-central.com/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId, subscription: sub.toJSON() }),
    });

    localStorage.setItem('dp_push_enabled', '1');
    return sub;
  } catch (err) {
    console.warn('[PWA] Error suscribiendo a push:', err);
    return null;
  }
}

/**
 * Verifica si el usuario ya tiene suscripción push activa.
 * @returns {boolean}
 */
export async function isPushSubscribed() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return false;
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  return !!sub;
}

// ── Helpers privados ──────────────────────────────────────────

function _urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64  = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  return Uint8Array.from([...rawData].map(c => c.charCodeAt(0)));
}

function _listenForUpdates(reg) {
  reg.addEventListener('updatefound', () => {
    const newSW = reg.installing;
    newSW?.addEventListener('statechange', () => {
      if (newSW.state === 'installed' && navigator.serviceWorker.controller) {
        // Hay una nueva versión disponible — el próximo reload la activa
        console.debug('[PWA] Nueva versión disponible, se aplicará en el próximo acceso');
      }
    });
  });
}
