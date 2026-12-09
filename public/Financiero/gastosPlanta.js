/**
 * gastosPlanta.js — Financiero / Planta
 *
 * Registro y visualización de gastos de la Planta de Producción.
 * Muestra 4 columnas de categorías (Compras, Fijos, Nómina, Otros)
 * con navegación por mes y semana.
 *
 * Tab GASTOS   → entradas individuales por categoría
 * Tab RESUMEN  → balance mensual: ingresos vs gastos (efectivo / banco)
 *
 * Fuente: caja_movimientos (tipo='egreso' para gastos, tipo='ingreso' para ingresos)
 * Acceso: planta-admin, admin
 */

import { supabase }              from '../Api/supabaseConfig.js'
import { verificarAccesoPlanta } from '../Auth/plantaAuth.js'
import { CAJA_CATEGORIAS }       from '../Planta/planta.config.js'
import {
    ultimoDiaDelMes, getPeriodoParaFecha, toISO,
} from '../Shared/semanas.js'
import { fechaISOColombia } from '../Shared/fechasColombia.js'

// ── Columnas de categorías ────────────────────────────────────────────────────
const COLS = [
    { key: 'compras', label: 'Compras',      cats: ['proveedor'],                                   cls: 'gp-col--compras' },
    { key: 'fijos',   label: 'Gastos Fijos', cats: ['servicios', 'impuestos', 'gastos_bancarios'],  cls: 'gp-col--fijos'   },
    { key: 'nomina',  label: 'Nómina',       cats: ['nomina', 'colaborador'],                        cls: 'gp-col--nomina'  },
    { key: 'otros',   label: 'Otros Gastos', cats: ['otro'],                                         cls: 'gp-col--otros'   },
]

const MESES = ['Enero','Febrero','Marzo','Abril','Mayo','Junio',
               'Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre']

// ── Estado ────────────────────────────────────────────────────────────────────
let _year, _month
let _semanas  = []
let _semIdx   = -1        // -1 = Todo el mes
let _egresos  = []        // caja_movimientos tipo='egreso'
let _ingresos = []        // caja_movimientos tipo='ingreso' categoria='pago_sede'
let _vista    = 'efectivo'  // 'efectivo' | 'banco' | 'ingresos' | 'balance'
let _usuario  = 'Admin'
let _esAdmin  = false
let _dialogColKey = null  // key de la columna que abrió el dialog

// ── Auth ──────────────────────────────────────────────────────────────────────
verificarAccesoPlanta(async ({ username, rol }) => {
    _usuario = username || 'Admin'
    _esAdmin = ['planta-admin', 'admin'].includes(rol)
    document.body.classList.add('loaded')

    const [y, m] = fechaISOColombia().split('-').map(Number)
    _year  = y
    _month = m - 1   // 0-indexed

    _calcularSemanas()
    _semIdx = _semanaActual()
    _actualizarLabel()
    _renderWeekTabs()
    _bindNav()
    _bindMainTabs()
    _bindDialog()

    await _cargar()
    _render()
}, ['planta-admin', 'admin'])

// ── Semanas ───────────────────────────────────────────────────────────────────
function _calcularSemanas() {
    _semanas = []
    let cursor = new Date(_year, _month, 1, 12, 0, 0)
    while (cursor.getMonth() === _month) {
        const sem = getPeriodoParaFecha(cursor)
        _semanas.push(sem)
        const sig = new Date(sem.hasta)
        sig.setDate(sig.getDate() + 1)
        sig.setHours(12, 0, 0, 0)
        cursor = sig
    }
}

function _semanaActual() {
    const hoy = new Date(fechaISOColombia() + 'T12:00:00')
    const idx = _semanas.findIndex(s => hoy >= s.desde && hoy <= s.hasta)
    return idx >= 0 ? idx : _semanas.length - 1
}

// ── Período label ─────────────────────────────────────────────────────────────
function _actualizarLabel() {
    document.getElementById('gp-period-label').textContent =
        `${MESES[_month]} ${_year}`
}

// ── Tabs de semana ────────────────────────────────────────────────────────────
function _renderWeekTabs() {
    const cont = document.getElementById('gp-week-tabs')
    cont.innerHTML = ''

    // "Todo el mes"
    const todo = document.createElement('button')
    todo.className = 'gp-week-tab' + (_semIdx === -1 ? ' gp-week-tab--active' : '')
    todo.textContent = 'Todo'
    todo.addEventListener('click', () => { _semIdx = -1; _renderWeekTabs(); _render() })
    cont.appendChild(todo)

    _semanas.forEach((_, i) => {
        const btn = document.createElement('button')
        btn.className = 'gp-week-tab' + (i === _semIdx ? ' gp-week-tab--active' : '')
        btn.textContent = `Semana ${i + 1}`
        btn.addEventListener('click', () => { _semIdx = i; _renderWeekTabs(); _render() })
        cont.appendChild(btn)
    })
}

// ── Carga de datos ────────────────────────────────────────────────────────────
async function _cargar() {
    document.getElementById('gp-loading').style.display = ''
    document.getElementById('gp-grid').innerHTML = ''
    document.getElementById('gp-balance-bar').style.display = 'none'

    const desde = toISO(new Date(_year, _month, 1))
    const hasta  = toISO(ultimoDiaDelMes(_year, _month))

    const [{ data: eg, error: errEg }, { data: ing, error: errIng }] = await Promise.all([
        supabase
            .from('caja_movimientos')
            .select('id, concepto, proveedor_nombre, fecha, monto, categoria, metodo_pago, notas, estado')
            .eq('tipo', 'egreso')
            .gte('fecha', desde)
            .lte('fecha', hasta)
            .order('fecha'),
        supabase
            .from('caja_movimientos')
            .select('id, fecha, monto, metodo_pago, sede, periodo_ref')
            .eq('tipo', 'ingreso')
            .eq('categoria', 'pago_sede')
            .gte('fecha', desde)
            .lte('fecha', hasta)
            .order('fecha'),
    ])

    if (errEg)  console.error('[gastosPlanta] egresos:', errEg)
    if (errIng) console.error('[gastosPlanta] ingresos:', errIng)

    _egresos  = eg  || []
    _ingresos = ing || []
    document.getElementById('gp-loading').style.display = 'none'
}

// ── Render central ────────────────────────────────────────────────────────────
function _render() {
    const esGastos = _vista === 'efectivo' || _vista === 'banco'
    document.getElementById('gp-week-tabs').style.display     = esGastos ? '' : 'none'
    document.getElementById('gp-view-main').style.display     = esGastos ? '' : 'none'
    document.getElementById('gp-view-ingresos').style.display = _vista === 'ingresos' ? '' : 'none'
    document.getElementById('gp-view-balance').style.display  = _vista === 'balance'  ? '' : 'none'

    if (esGastos)                _renderGastos(_vista)
    else if (_vista === 'ingresos') _renderIngresos()
    else                         _renderBalance()
}

// ── GASTOS: grid de 4 columnas (efectivo o banco) ─────────────────────────────
function _renderGastos(metodo) {
    const esEfectivo = metodo === 'efectivo'
    const movs = _filtrarPorPeriodo(_egresos).filter(m =>
        esEfectivo ? m.metodo_pago === 'efectivo' : m.metodo_pago !== 'efectivo'
    )
    const grid = document.getElementById('gp-grid')
    let totalGral = 0

    grid.innerHTML = COLS.map(col => {
        const items = movs.filter(m => col.cats.includes(m.categoria))
        const total = items.reduce((s, m) => s + Number(m.monto), 0)
        totalGral += total

        const filas = items.length
            ? items.map(m => `
                <tr class="gp-tr">
                    <td class="gp-td-desc">${_esc(m.proveedor_nombre || m.concepto || '—')}</td>
                    <td class="gp-td-fecha">${_fmtFecha(m.fecha)}</td>
                    <td class="gp-td-monto">${_fmt(m.monto)}</td>
                    ${_esAdmin ? `<td class="gp-td-del"><button class="gp-btn-del" data-id="${m.id}" title="Eliminar">✕</button></td>` : '<td></td>'}
                </tr>`).join('')
            : `<tr><td colspan="4" class="gp-empty">Sin registros</td></tr>`

        return `
        <div class="gp-col ${col.cls}">
            <div class="gp-col-head">
                <span class="gp-col-name">${col.label}</span>
                <button class="gp-btn-add" data-col="${col.key}">+ Agregar</button>
            </div>
            <div class="gp-col-body">
                <table class="gp-table">
                    <thead>
                        <tr>
                            <th class="gp-th-desc">Descripción</th>
                            <th class="gp-th-fecha">Fecha</th>
                            <th class="gp-th-monto">Valor</th>
                            <th class="gp-th-del"></th>
                        </tr>
                    </thead>
                    <tbody>${filas}</tbody>
                </table>
            </div>
            <div class="gp-col-foot">
                <div class="gp-col-subtotal gp-col-total-row">
                    <span class="gp-sub-label">Total</span>
                    <span class="gp-sub-valor">${_fmt(total)}</span>
                </div>
            </div>
        </div>`
    }).join('')

    // Barra de total
    const bar = document.getElementById('gp-balance-bar')
    const badge = esEfectivo
        ? '<span class="gp-badge gp-badge--ef">E</span>'
        : '<span class="gp-badge gp-badge--bco">B</span>'
    const label = esEfectivo ? 'Total Gastos Efectivo' : 'Total Gastos Banco'
    bar.innerHTML = `
        <div class="gp-bal-item gp-bal-total" style="justify-content:center;gap:1.2rem">
            ${badge}
            <span class="gp-bal-label">${label}</span>
            <span class="gp-bal-valor">${_fmt(totalGral)}</span>
        </div>`
    bar.style.display = ''

    // Listeners "+ Agregar" — pre-selecciona método según pestaña activa
    grid.querySelectorAll('.gp-btn-add').forEach(btn => {
        btn.addEventListener('click', () => _abrirDialog(btn.dataset.col, metodo))
    })
    if (_esAdmin) {
        grid.querySelectorAll('.gp-btn-del').forEach(btn => {
            btn.addEventListener('click', () => _eliminarGasto(Number(btn.dataset.id)))
        })
    }
}

// ── INGRESOS: tabla del mes ───────────────────────────────────────────────────
function _renderIngresos() {
    const cont = document.getElementById('gp-ingresos-contenido')

    const totEf   = _ingresos.filter(m => m.metodo_pago === 'efectivo').reduce((s, m) => s + Number(m.monto), 0)
    const totBco  = _ingresos.filter(m => m.metodo_pago !== 'efectivo').reduce((s, m) => s + Number(m.monto), 0)
    const totGral = totEf + totBco

    const filas = _ingresos.length
        ? _ingresos.map(m => `
            <tr>
                <td class="gp-rtd-label">${_esc(m.sede || '—')}</td>
                <td class="gp-rtd-num">${_fmtFecha(m.fecha)}</td>
                <td class="gp-rtd-num">
                    <span class="gp-badge gp-badge--${m.metodo_pago === 'efectivo' ? 'ef' : 'bco'}">
                        ${m.metodo_pago === 'efectivo' ? 'E' : 'B'}
                    </span>
                </td>
                <td class="gp-rtd-num gp-rtd-total">${_fmt(m.monto)}</td>
            </tr>`).join('')
        : `<tr><td colspan="4" class="gp-empty">Sin ingresos registrados</td></tr>`

    cont.innerHTML = `
    <div class="gp-res-bloque">
        <h3 class="gp-res-titulo">Ingresos — ${MESES[_month]} ${_year}</h3>
        <table class="gp-res-table">
            <thead>
                <tr>
                    <th>Sede / Concepto</th>
                    <th class="gp-rth-num">Fecha</th>
                    <th class="gp-rth-num">M</th>
                    <th class="gp-rth-num">Valor</th>
                </tr>
            </thead>
            <tbody>${filas}</tbody>
            <tfoot>
                <tr>
                    <td class="gp-rtd-label"><strong>Efectivo</strong></td>
                    <td colspan="2"></td>
                    <td class="gp-rtd-num gp-rtd-total"><strong>${_fmt(totEf)}</strong></td>
                </tr>
                <tr>
                    <td class="gp-rtd-label"><strong>Banco</strong></td>
                    <td colspan="2"></td>
                    <td class="gp-rtd-num gp-rtd-total"><strong>${_fmt(totBco)}</strong></td>
                </tr>
                <tr>
                    <td class="gp-rtd-label"><strong>TOTAL</strong></td>
                    <td colspan="2"></td>
                    <td class="gp-rtd-num gp-rtd-total"><strong>${_fmt(totGral)}</strong></td>
                </tr>
            </tfoot>
        </table>
    </div>`
}

// ── BALANCE: resumen mensual ──────────────────────────────────────────────────
function _renderBalance() {
    const cont = document.getElementById('gp-balance-contenido')

    const totEgEf  = _egresos.filter(m => m.metodo_pago === 'efectivo').reduce((s, m) => s + Number(m.monto), 0)
    const totEgBco = _egresos.filter(m => m.metodo_pago !== 'efectivo').reduce((s, m) => s + Number(m.monto), 0)
    const totEg    = totEgEf + totEgBco

    const totIngEf  = _ingresos.filter(m => m.metodo_pago === 'efectivo').reduce((s, m) => s + Number(m.monto), 0)
    const totIngBco = _ingresos.filter(m => m.metodo_pago !== 'efectivo').reduce((s, m) => s + Number(m.monto), 0)
    const totIng    = totIngEf + totIngBco

    const balEf    = totIngEf  - totEgEf
    const balBco   = totIngBco - totEgBco
    const balTotal = balEf + balBco

    cont.innerHTML = `
    <div class="gp-res-bloque">
        <h3 class="gp-res-titulo">Balance — ${MESES[_month]} ${_year}</h3>
        <div class="gp-bal-cards">
            <div class="gp-bal-card">
                <div class="gp-bal-card-titulo">
                    <span class="gp-badge gp-badge--ef">E</span> Efectivo
                </div>
                <div class="gp-bal-card-row">
                    <span>Ingresos</span><span class="gp-color-ing">${_fmt(totIngEf)}</span>
                </div>
                <div class="gp-bal-card-row">
                    <span>Gastos</span><span class="gp-color-eg">${_fmt(totEgEf)}</span>
                </div>
                <div class="gp-bal-card-row gp-bal-card-net">
                    <span>Balance</span>
                    <span class="${balEf >= 0 ? 'gp-color-pos' : 'gp-color-neg'}">${_fmt(balEf)}</span>
                </div>
            </div>
            <div class="gp-bal-card">
                <div class="gp-bal-card-titulo">
                    <span class="gp-badge gp-badge--bco">B</span> Banco
                </div>
                <div class="gp-bal-card-row">
                    <span>Ingresos</span><span class="gp-color-ing">${_fmt(totIngBco)}</span>
                </div>
                <div class="gp-bal-card-row">
                    <span>Gastos</span><span class="gp-color-eg">${_fmt(totEgBco)}</span>
                </div>
                <div class="gp-bal-card-row gp-bal-card-net">
                    <span>Balance</span>
                    <span class="${balBco >= 0 ? 'gp-color-pos' : 'gp-color-neg'}">${_fmt(balBco)}</span>
                </div>
            </div>
            <div class="gp-bal-card gp-bal-card--total">
                <div class="gp-bal-card-titulo">Total mes</div>
                <div class="gp-bal-card-row">
                    <span>Ingresos</span><span class="gp-color-ing">${_fmt(totIng)}</span>
                </div>
                <div class="gp-bal-card-row">
                    <span>Gastos</span><span class="gp-color-eg">${_fmt(totEg)}</span>
                </div>
                <div class="gp-bal-card-row gp-bal-card-net">
                    <span>Balance neto</span>
                    <span class="${balTotal >= 0 ? 'gp-color-pos' : 'gp-color-neg'}">${_fmt(balTotal)}</span>
                </div>
            </div>
        </div>
    </div>`
}

// ── Filtrar por período ───────────────────────────────────────────────────────
function _filtrarPorPeriodo(movs, semIdxOverride) {
    const idx = semIdxOverride !== undefined ? semIdxOverride : _semIdx
    if (idx < 0) return movs
    const sem = _semanas[idx]
    const d = toISO(sem.desde), h = toISO(sem.hasta)
    return movs.filter(m => m.fecha >= d && m.fecha <= h)
}

// ── Navegación mes ────────────────────────────────────────────────────────────
function _bindNav() {
    document.getElementById('gp-prev').addEventListener('click', async () => {
        if (_month === 0) { _month = 11; _year-- } else { _month-- }
        await _cambiarMes()
    })
    document.getElementById('gp-next').addEventListener('click', async () => {
        if (_month === 11) { _month = 0; _year++ } else { _month++ }
        await _cambiarMes()
    })
}

async function _cambiarMes() {
    _semIdx = -1
    _calcularSemanas()
    _actualizarLabel()
    _renderWeekTabs()
    await _cargar()
    _render()
}

// ── Tabs principales ──────────────────────────────────────────────────────────
function _bindMainTabs() {
    document.querySelectorAll('.gp-main-tab').forEach(btn => {
        btn.addEventListener('click', () => {
            _vista = btn.dataset.tab
            document.querySelectorAll('.gp-main-tab').forEach(b => b.classList.remove('gp-main-tab--active'))
            btn.classList.add('gp-main-tab--active')
            _render()
        })
    })
}

// ── Dialog agregar gasto ──────────────────────────────────────────────────────
function _bindDialog() {
    const dialog  = document.getElementById('gp-dialog-gasto')
    const form    = document.getElementById('gp-form-gasto')
    const errEl   = document.getElementById('gp-dialog-error')

    document.getElementById('gp-btn-cancelar').addEventListener('click', () => dialog.close())

    form.addEventListener('submit', async e => {
        e.preventDefault()
        const col      = COLS.find(c => c.key === _dialogColKey)
        const concepto = document.getElementById('gp-f-concepto').value.trim()
        const monto    = Number(document.getElementById('gp-f-monto').value)
        const fecha    = document.getElementById('gp-f-fecha').value
        const notas    = document.getElementById('gp-f-notas').value.trim()
        const metodo   = form.querySelector('input[name="gp_metodo"]:checked').value

        if (!concepto || !monto || !fecha) {
            errEl.textContent = 'Completa todos los campos requeridos.'
            errEl.style.display = ''
            return
        }

        const btn = document.getElementById('gp-btn-guardar')
        btn.disabled = true
        btn.textContent = 'Guardando...'
        errEl.style.display = 'none'

        const { error } = await supabase.from('caja_movimientos').insert({
            tipo:        'egreso',
            categoria:   col.cats[0],   // categoría principal de la columna
            concepto,
            monto,
            fecha,
            metodo_pago: metodo,
            notas:       notas || null,
            estado:      'pagado',
            periodo_ref: `${_year}-${String(_month + 1).padStart(2, '0')}`,
            usuario:     _usuario,
        })

        btn.disabled = false
        btn.textContent = 'Guardar'

        if (error) {
            errEl.textContent = error.message
            errEl.style.display = ''
            return
        }

        dialog.close()
        await _cargar()
        _render()
    })
}

function _abrirDialog(colKey, metodo = 'efectivo') {
    _dialogColKey = colKey
    const col = COLS.find(c => c.key === colKey)
    document.getElementById('gp-dialog-titulo').textContent = `Registrar — ${col.label}`
    document.getElementById('gp-f-concepto').value = ''
    document.getElementById('gp-f-monto').value    = ''
    document.getElementById('gp-f-notas').value    = ''
    document.getElementById('gp-f-fecha').value    = fechaISOColombia()
    document.getElementById('gp-dialog-error').style.display = 'none'
    // Pre-seleccionar método según la pestaña activa
    const radioVal = metodo === 'efectivo' ? 'efectivo' : 'transferencia'
    document.querySelector(`input[name="gp_metodo"][value="${radioVal}"]`).checked = true
    document.getElementById('gp-dialog-gasto').showModal()
}

// ── Eliminar gasto ────────────────────────────────────────────────────────────
async function _eliminarGasto(id) {
    if (!confirm('¿Eliminar este registro?')) return
    const { error } = await supabase.from('caja_movimientos').delete().eq('id', id)
    if (error) { alert('Error al eliminar: ' + error.message); return }
    await _cargar()
    _render()
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function _fmt(n) {
    return '$ ' + Number(n).toLocaleString('es-CO', { minimumFractionDigits: 0 })
}

function _fmtFecha(iso) {
    const [, m, d] = iso.split('-')
    return `${d}/${m}`
}

function _esc(str) {
    return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
}
