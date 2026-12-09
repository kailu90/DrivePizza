import { CargarHeader, CargarSidebar, CargarFooter, capitalizarSede, initVersionBanner } from '../DrivePizza/Shared/components.js'
import { getSedes } from '../DrivePizza/Shared/sedesService.js'
import { verificarAccesoFinanciero } from './financiero-auth.js'

const frame  = document.getElementById('fin-frame')
const navBar = document.getElementById('shell-nav-bar')

let _currentPage = './resumen.html'
let _sedeActiva  = null   // null = todas las sedes (admin), string = sede fija (admin-sede)
let _barTimer    = null

// ── Barra de progreso ─────────────────────────────────────────────────────────
function _barStart() {
    clearTimeout(_barTimer)
    navBar.classList.remove('done')
    navBar.classList.add('loading')
}
function _barDone() {
    navBar.classList.remove('loading')
    navBar.classList.add('done')
    _barTimer = setTimeout(() => navBar.classList.remove('done'), 500)
}

function _alinearNavBar() {
    const header = document.querySelector('.header')
    if (!header) return
    navBar.style.top = header.getBoundingClientRect().height + 'px'
}

// ── Construye URL de página con ?sede= si aplica ──────────────────────────────
function _urlConSede(page) {
    const base   = page.split('?')[0]
    const params = new URLSearchParams(page.includes('?') ? page.split('?')[1] : '')
    if (_sedeActiva) params.set('sede', _sedeActiva)
    const qs = params.toString()
    return qs ? `${base}?${qs}` : base
}

// ── Navegación entre páginas ──────────────────────────────────────────────────
function _navTo(page) {
    const baseNueva   = page.split('?')[0]
    const baseActual  = _currentPage.split('?')[0]
    if (!page) return

    _currentPage = baseNueva   // guardar sin params para comparaciones de link activo
    _setActiveLink(baseNueva)
    _barStart()
    frame.src = _urlConSede(page)
}

function _interceptarSidebar() {
    document.querySelectorAll('.sidebar__link').forEach(link => {
        link.addEventListener('click', e => {
            const href = link.getAttribute('href')
            if (!href || href.startsWith('http') || href.includes('..')) return
            e.preventDefault()
            _navTo(href)
        })
    })
}

function _setActiveLink(page) {
    document.querySelectorAll('.sidebar__link').forEach(l => l.classList.remove('sidebar__link--active'))
    document.querySelector(`.sidebar__link[href="${page}"]`)?.classList.add('sidebar__link--active')
}

// ── Iframe: ocultar splash propio ─────────────────────────────────────────────
frame?.addEventListener('load', () => {
    try {
        const iDoc = frame.contentDocument
        if (iDoc?.body) {
            iDoc.body.classList.add('loaded')
            iDoc.getElementById('pw-page-transition')?.remove()
        }
    } catch {}
    _barDone()
})

// ── Auth y arranque ───────────────────────────────────────────────────────────
verificarAccesoFinanciero(async ({ username, sede, rol, sedeActiva }) => {
    // admin sin pasar por selector → redirigir a selector
    if (rol === 'admin' && !sessionStorage.getItem('fin_via_selector')) {
        window.top.location.href = '../selector.html'; return
    }
    sessionStorage.removeItem('fin_via_selector')

    _sedeActiva = sedeActiva

    // Header muestra sede del perfil (admin-sede) o nombre de usuario (admin)
    const labelHeader = sedeActiva ? capitalizarSede(sedeActiva) : (username || 'Admin')
    CargarHeader(labelHeader)
    requestAnimationFrame(_alinearNavBar)
    CargarFooter()
    initVersionBanner()

    CargarSidebar(async () => {
        _interceptarSidebar()
        _setActiveLink(_currentPage)

        if (sedeActiva) {
            // admin-sede: mostrar label fijo con nombre de la sede
            const labelEl = document.getElementById('fin-sede-label')
            if (labelEl) {
                labelEl.textContent = capitalizarSede(sedeActiva)
                labelEl.style.display = 'block'
            }
        } else if (rol === 'planta-admin') {
            // planta-admin: solo ve la sección Planta, sin selector de sedes
            document.querySelectorAll('.fin-admin-only').forEach(el => {
                el.style.display = ''
            })
        } else {
            // admin: selector de sede + items exclusivos de admin
            const selectEl = document.getElementById('fin-sede-select')
            if (selectEl) {
                selectEl.style.display = 'block'
                await _poblarSedes(selectEl)
                selectEl.addEventListener('change', () => {
                    _sedeActiva = selectEl.value || null
                    // Recargar la página actual con la nueva sede
                    frame.src = _urlConSede(_currentPage)
                })
            }
            document.querySelectorAll('.fin-admin-only').forEach(el => {
                el.style.display = ''
            })
        }

        // Cargar página inicial con sede si aplica
        frame.src = _urlConSede('./resumen.html')
    })
})

// ── Poblar selector de sedes ──────────────────────────────────────────────────
async function _poblarSedes(selectEl) {
    try {
        const sedes = await getSedes()
        sedes.forEach(s => {
            const opt   = document.createElement('option')
            opt.value   = s.name.toLowerCase()
            opt.textContent = s.name
            selectEl.appendChild(opt)
        })
    } catch (err) {
        console.error('financiero-shell — error cargando sedes:', err)
    }
}
