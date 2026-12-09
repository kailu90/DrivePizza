/**
 * gastosSemana.js — Financiero / Planta
 *
 * Reporte semanal de gastos en efectivo agrupados por categoría.
 * Muestra 4 columnas: Compras, Gastos Fijos, Nómina, Otros Gastos.
 *
 * Fuente: caja_movimientos WHERE tipo='egreso', filtrado por semana.
 * Acceso: planta-admin, admin.
 */

import { supabase }              from '../Api/supabaseConfig.js'
import { verificarAccesoPlanta } from '../Auth/plantaAuth.js'
import {
    ultimoDiaDelMes, getPeriodoParaFecha, toISO,
} from '../Shared/semanas.js'
import { fechaISOColombia } from '../Shared/fechasColombia.js'

// ── Columnas ──────────────────────────────────────────────────────────────────
const COLS = [
    {
        key:   'compras',
        label: 'Compras',
        cats:  ['proveedor'],
        cls:   'gs-col--compras',
    },
    {
        key:   'fijos',
        label: 'Gastos Fijos',
        cats:  ['servicios', 'impuestos', 'gastos_bancarios'],
        cls:   'gs-col--fijos',
    },
    {
        key:   'nomina',
        label: 'Nómina',
        cats:  ['nomina', 'colaborador'],
        cls:   'gs-col--nomina',
    },
    {
        key:   'otros',
        label: 'Otros Gastos',
        cats:  ['otro'],
        cls:   'gs-col--otros',
    },
]

// ── Estado ────────────────────────────────────────────────────────────────────
let _year, _month, _semanas = [], _semIdx = 0, _movimientos = []

const MESES = [
    'Enero','Febrero','Marzo','Abril','Mayo','Junio',
    'Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre',
]

// ── Auth ──────────────────────────────────────────────────────────────────────
verificarAccesoPlanta(async () => {
    document.body.classList.add('loaded')
    const hoy = fechaISOColombia().split('-').map(Number)   // [yyyy, mm, dd]
    _year  = hoy[0]
    _month = hoy[1] - 1   // 0-indexed

    _calcularSemanas()
    _semIdx = _semanaActual()
    _actualizarLabel()
    _renderTabs()
    await _cargar()
    _renderGrid()
    _bindNav()
}, ['planta-admin', 'admin'])

// ── Semanas del mes ───────────────────────────────────────────────────────────
// Misma lógica que _semanasDelMes() en cuadreCaja.js:
// cursor a mediodía para evitar desfases de DST; avance con setDate+1.
function _calcularSemanas() {
    _semanas = []
    let cursor = new Date(_year, _month, 1, 12, 0, 0)
    while (cursor.getMonth() === _month) {
        const sem = getPeriodoParaFecha(cursor)
        _semanas.push(sem)
        const siguiente = new Date(sem.hasta)
        siguiente.setDate(siguiente.getDate() + 1)
        siguiente.setHours(12, 0, 0, 0)
        cursor = siguiente
    }
}

function _semanaActual() {
    const hoyISO = fechaISOColombia()
    const hoy    = new Date(hoyISO + 'T12:00:00')
    const idx    = _semanas.findIndex(s => hoy >= s.desde && hoy <= s.hasta)
    return idx >= 0 ? idx : _semanas.length - 1
}

// ── Período label ─────────────────────────────────────────────────────────────
function _actualizarLabel() {
    document.getElementById('gs-period-label').textContent =
        `${MESES[_month]} ${_year}`
}

// ── Tabs de semana ────────────────────────────────────────────────────────────
function _renderTabs() {
    const tabs = document.getElementById('gs-tabs')
    tabs.innerHTML = ''
    _semanas.forEach((sem, i) => {
        const btn = document.createElement('button')
        btn.className = 'gs-tab' + (i === _semIdx ? ' gs-tab--active' : '')
        btn.textContent = `Semana ${i + 1}`
        btn.addEventListener('click', () => {
            _semIdx = i
            _renderTabs()
            _renderGrid()
        })
        tabs.appendChild(btn)
    })
}

// ── Carga datos del mes ───────────────────────────────────────────────────────
async function _cargar() {
    document.getElementById('gs-loading').style.display = ''
    document.getElementById('gs-grid').innerHTML = ''
    document.getElementById('gs-total-general').style.display = 'none'

    const desde = toISO(new Date(_year, _month, 1))
    const hasta  = toISO(ultimoDiaDelMes(_year, _month))

    const { data, error } = await supabase
        .from('caja_movimientos')
        .select('id, concepto, proveedor_nombre, fecha, monto, categoria')
        .eq('tipo', 'egreso')
        .gte('fecha', desde)
        .lte('fecha', hasta)
        .order('fecha')

    if (error) console.error('[gastosSemana] cargar:', error)
    _movimientos = data || []
    document.getElementById('gs-loading').style.display = 'none'
}

// ── Render grid ───────────────────────────────────────────────────────────────
function _renderGrid() {
    const sem     = _semanas[_semIdx]
    const semNum  = _semIdx + 1
    const desdeS  = toISO(sem.desde)
    const hastaS  = toISO(sem.hasta)

    document.getElementById('gs-sem-titulo').textContent =
        `Gastos en Efectivo — Semana #${semNum}`

    const movSem = _movimientos.filter(m => m.fecha >= desdeS && m.fecha <= hastaS)

    let totalGeneral = 0
    const grid = document.getElementById('gs-grid')
    grid.innerHTML = COLS.map(col => {
        const items = movSem.filter(m => col.cats.includes(m.categoria))
        const total = items.reduce((s, m) => s + Number(m.monto), 0)
        totalGeneral += total

        const filas = items.length
            ? items.map((m, idx) => `
                <tr class="${idx % 2 === 0 ? 'gs-tr--par' : ''}">
                    <td class="gs-td-desc">${m.proveedor_nombre || m.concepto || '—'}</td>
                    <td class="gs-td-fecha">${_fmtFecha(m.fecha)}</td>
                    <td class="gs-td-monto">${_fmt(m.monto)}</td>
                </tr>`).join('')
            : `<tr><td colspan="3" class="gs-empty">Sin registros</td></tr>`

        return `
        <div class="gs-col ${col.cls}">
            <div class="gs-col-header">${col.label}</div>
            <table class="gs-table">
                <thead>
                    <tr>
                        <th class="gs-th-desc">Descripción</th>
                        <th class="gs-th-fecha">Fecha</th>
                        <th class="gs-th-monto">Valor</th>
                    </tr>
                </thead>
                <tbody>${filas}</tbody>
                <tfoot>
                    <tr>
                        <td colspan="2" class="gs-foot-label">TOTAL</td>
                        <td class="gs-foot-valor">${_fmt(total)}</td>
                    </tr>
                </tfoot>
            </table>
        </div>`
    }).join('')

    // Total general
    document.getElementById('gs-total-gral-valor').textContent = _fmt(totalGeneral)
    document.getElementById('gs-total-general').style.display = ''
}

// ── Navegación mes ────────────────────────────────────────────────────────────
function _bindNav() {
    document.getElementById('gs-prev').addEventListener('click', async () => {
        if (_month === 0) { _month = 11; _year-- } else { _month-- }
        _semIdx = 0
        _calcularSemanas()
        _actualizarLabel()
        _renderTabs()
        await _cargar()
        _renderGrid()
    })
    document.getElementById('gs-next').addEventListener('click', async () => {
        if (_month === 11) { _month = 0; _year++ } else { _month++ }
        _semIdx = 0
        _calcularSemanas()
        _actualizarLabel()
        _renderTabs()
        await _cargar()
        _renderGrid()
    })
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function _fmt(n) {
    return '$ ' + Number(n).toLocaleString('es-CO', { minimumFractionDigits: 0 })
}

function _fmtFecha(iso) {
    // 'YYYY-MM-DD' → 'DD/MM'
    const [, m, d] = iso.split('-')
    return `${d}/${m}`
}
