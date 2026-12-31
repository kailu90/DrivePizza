/**
 * nav.js — Puerto Marino
 * Inyecta botones de navegación en #header-controls, antes de #pm-btn-logout.
 *
 * Uso: import { initNavPM } from './nav.js';
 *      initNavPM('home', { rol: 'pm-cc' });
 *
 * Toda navegación usa postMessage({ type: 'nav-switch', page }) al shell padre.
 * Módulos exclusivos de admin: asesores, fidelizacion, metricas.
 */

const PAGES = {
    home: {
        tooltip: 'Inicio',
        icon: `<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24"
                   fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                 <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>
                 <polyline points="9 22 9 12 15 12 15 22"/>
               </svg>`,
    },
    callcenter: {
        tooltip: 'Crear Pedido',
        icon: `<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24"
                   fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                 <path d="M3 18v-6a9 9 0 0 1 18 0v6"/>
                 <path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/>
               </svg>`,
    },
    pedidos: {
        tooltip: 'Pedidos Activos',
        restauranteOnly: true,
        icon: `<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24"
                   fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                 <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/>
                 <line x1="3" y1="6" x2="21" y2="6"/>
                 <path d="M16 10a4 4 0 0 1-8 0"/>
               </svg>`,
    },
    historial: {
        tooltip: 'Historial de Pedidos',
        icon: `<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24"
                   fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                 <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
                 <polyline points="14 2 14 8 20 8"/>
                 <line x1="16" y1="13" x2="8" y2="13"/>
                 <line x1="16" y1="17" x2="8" y2="17"/>
                 <polyline points="10 9 9 9 8 9"/>
               </svg>`,
    },
    reservas: {
        tooltip: 'Reservas',
        icon: `<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24"
                   fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                 <rect x="3" y="4" width="18" height="18" rx="2" ry="2"/>
                 <line x1="16" y1="2" x2="16" y2="6"/>
                 <line x1="8" y1="2" x2="8" y2="6"/>
                 <line x1="3" y1="10" x2="21" y2="10"/>
               </svg>`,
    },
    clientes: {
        tooltip: 'Clientes',
        icon: `<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24"
                   fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                 <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/>
                 <circle cx="9" cy="7" r="4"/>
                 <path d="M23 21v-2a4 4 0 0 0-3-3.87"/>
                 <path d="M16 3.13a4 4 0 0 1 0 7.75"/>
               </svg>`,
    },
    asesores: {
        tooltip: 'Reporte por Asesor',
        adminOnly: true,
        icon: `<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24"
                   fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                 <line x1="18" y1="20" x2="18" y2="10"/>
                 <line x1="12" y1="20" x2="12" y2="4"/>
                 <line x1="6" y1="20" x2="6" y2="14"/>
               </svg>`,
    },
    fidelizacion: {
        tooltip: 'Fidelización',
        adminOnly: true,
        icon: `<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24"
                   fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                 <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
               </svg>`,
    },
    barrios: {
        tooltip: 'Admin Barrios',
        adminOnly: true,
        icon: `<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24"
                   fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                 <circle cx="11" cy="11" r="8"/>
                 <line x1="21" y1="21" x2="16.65" y2="16.65"/>
               </svg>`,
    },
    metricas: {
        tooltip: 'Métricas',
        adminOnly: true,
        icon: `<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24"
                   fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                 <polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/>
                 <polyline points="17 6 23 6 23 12"/>
               </svg>`,
    },
};

// Orden global de izquierda a derecha
const GLOBAL_ORDER = ['callcenter', 'pedidos', 'historial', 'barrios'];

const ROLES_ADMIN       = ['pm-cc-admin', 'pm-admin', 'admin', 'callcenter-admin'];
const ROLES_RESTAURANTE = ['pm-restaurante'];

/**
 * @param {string} paginaActual  - clave de la página activa (se omite del menú)
 * @param {{ rol?: string, exclude?: string[] }} opciones
 */
export function initNavPM(paginaActual, { rol = '', exclude = [] } = {}) {
    const logout = document.getElementById('pm-btn-logout');
    if (!logout) return;

    // Restaurante solo ve su página, sin navegación adicional
    if (ROLES_RESTAURANTE.includes(rol)) return;

    const esAdmin       = ROLES_ADMIN.includes(rol);
    const esRestaurante = ROLES_RESTAURANTE.includes(rol);
    const fragment = document.createDocumentFragment();

    GLOBAL_ORDER
        .filter(key => key !== paginaActual)
        .filter(key => !exclude.includes(key))
        .filter(key => !PAGES[key]?.adminOnly || esAdmin)
        .filter(key => !PAGES[key]?.restauranteOnly || esRestaurante)
        .forEach(key => {
            const page = PAGES[key];
            if (!page) return;

            const btn = document.createElement('button');
            btn.className       = 'btn-historial with-tooltip';
            btn.dataset.tooltip = page.tooltip;
            btn.innerHTML       = page.icon;
            btn.addEventListener('click', () => {
                window.parent.postMessage({ type: 'nav-switch', page: key }, '*');
            });
            fragment.appendChild(btn);
        });

    logout.parentElement.insertBefore(fragment, logout);
}
