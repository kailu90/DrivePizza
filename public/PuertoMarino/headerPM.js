/**
 * headerPM.js — Puerto Marino
 * Inyecta el header estándar en <div id="header-container">.
 *
 * Uso: import { initHeaderPM } from './headerPM.js'
 *      await initHeaderPM(usuario, 'pagina')
 */

import { signOutPM } from './authPM.js'
import { initNavPM }  from './nav.js'

const _HOME_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24"
     fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>
    <polyline points="9 22 9 12 15 12 15 22"/>
</svg>`

const _LOGOUT_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24"
     fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>
    <polyline points="16 17 21 12 16 7"/>
    <line x1="21" y1="12" x2="9" y2="12"/>
</svg>`

export function initHeaderPM(usuario, paginaActual) {
    const container = document.getElementById('header-container')
    if (!container) return

    const homeBtn = paginaActual !== 'home'
        ? `<button class="pm-logo-home" id="pm-btn-home" data-tooltip="Inicio">${_HOME_SVG}</button>`
        : ''

    container.innerHTML = `
        <header class="pm-header">
            <div class="pm-header__center">
                ${homeBtn}
                <span class="pm-header__title">${usuario.sede || 'Puerto Marino'}</span>
            </div>
            <div id="header-controls">
                <button id="pm-btn-logout" class="btn-historial with-tooltip" data-tooltip="Cerrar sesión">
                    ${_LOGOUT_SVG}
                </button>
            </div>
        </header>
    `

    if (paginaActual !== 'home') {
        document.getElementById('pm-btn-home').addEventListener('click', () => {
            window.parent.postMessage({ type: 'nav-switch', page: 'home' }, '*')
        })
    }

    document.getElementById('pm-btn-logout').addEventListener('click', async () => {
        await signOutPM()
        window.parent.postMessage({ type: 'logout' }, '*')
    })

    initNavPM(paginaActual, { rol: usuario.rol })
}
