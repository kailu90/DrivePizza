/* ============================================================
   Drive Pizza — Service Worker
   Estrategia: cache-first para /PaginaWeb/, network-first para APIs
   ============================================================ */

const CACHE_VERSION = 'dp-v1';

// App shell: archivos core del SPA
const APP_SHELL = [
  '/PaginaWeb/menu.html',
  '/PaginaWeb/checkout.html',
  '/PaginaWeb/confirmacion.html',
  '/PaginaWeb/manifest.json',
  '/PaginaWeb/css/brand.css',
  '/PaginaWeb/css/pagWeb.css',
  '/PaginaWeb/js/pwa.js',
  '/PaginaWeb/js/menu.js',
  '/PaginaWeb/js/home.js',
  '/PaginaWeb/js/cuenta.js',
  '/PaginaWeb/js/checkout.js',
  '/PaginaWeb/js/checkout-sheet.js',
  '/PaginaWeb/js/carrito.js',
  '/PaginaWeb/js/sede.js',
  '/PaginaWeb/js/menuData.js',
  '/PaginaWeb/js/promos.js',
  '/PaginaWeb/js/bottomNav.js',
  '/PaginaWeb/js/header.js',
  '/PaginaWeb/js/auth.js',
  '/PaginaWeb/js/misPedidos.js',
  '/PaginaWeb/js/misDirecciones.js',
  '/PaginaWeb/js/misFavoritos.js',
  '/PaginaWeb/js/verificacion.js',
  '/PaginaWeb/js/normalizarDir.js',
];

// ── Install: pre-cachear app shell ────────────────────────────
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then(cache => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

// ── Activate: limpiar caches viejos ──────────────────────────
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(k => k !== CACHE_VERSION).map(k => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

// ── Fetch: estrategia por URL ─────────────────────────────────
self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // APIs → network-first (con fallback a cache si está offline)
  if (url.hostname === 'api.everest-central.com' ||
      url.hostname === 'supabase.everest-central.com') {
    event.respondWith(networkFirst(request));
    return;
  }

  // Assets propios de /PaginaWeb/ → cache-first
  if (url.pathname.startsWith('/PaginaWeb/')) {
    event.respondWith(cacheFirst(request));
    return;
  }

  // Todo lo demás (CDN, fonts, Meta Pixel) → red directa
});

// ── Estrategias ───────────────────────────────────────────────

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(CACHE_VERSION);
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    // Offline: si es navegación HTML, devolver el shell
    if (request.destination === 'document') {
      return caches.match('/PaginaWeb/menu.html');
    }
    return new Response('', { status: 503, statusText: 'Offline' });
  }
}

async function networkFirst(request) {
  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(CACHE_VERSION);
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    const cached = await caches.match(request);
    if (cached) return cached;
    return new Response(JSON.stringify({ error: 'offline' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}

// ── Push: mostrar notificacion ────────────────────────────────
self.addEventListener('push', event => {
  if (!event.data) return;

  let payload;
  try { payload = event.data.json(); }
  catch { payload = { title: 'Drive Pizza', body: event.data.text() }; }

  const title   = payload.title || 'Drive Pizza';
  const options = {
    body:    payload.body  || '',
    icon:    '/Imagenes/Isotipo.png',
    badge:   '/Imagenes/Isotipo.png',
    tag:     payload.tag   || 'dp-notif',
    vibrate: [100, 50, 100],
    data:    { url: payload.url || '/PaginaWeb/menu.html?v=cuenta' },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

// ── Notificationclick: abrir / enfocar app ────────────────────
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || '/PaginaWeb/menu.html';

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true })
      .then(clientList => {
        // Si ya hay una ventana abierta del SPA, enfocarla y pasarle la URL
        for (const client of clientList) {
          if (client.url.includes('/PaginaWeb/') && 'focus' in client) {
            client.postMessage({ type: 'sw-nav', url: targetUrl });
            return client.focus();
          }
        }
        return clients.openWindow(targetUrl);
      })
  );
});
