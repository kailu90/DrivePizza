import { supabase } from '../Api/supabaseConfig.js';
import { getProductos, invalidarProductos } from '../DrivePizza/Shared/productosService.js';
import { ejecutarAjusteStock } from './inventoryService.js';
import { verificarAccesoPlanta } from '../Auth/plantaAuth.js';
import { colFechaToUTC } from '../Shared/semanas.js';
import { CargarHeader, CargarSidebar, CargarFooter, capitalizarSede } from '../DrivePizza/Shared/components.js';

CargarSidebar();

const ROLES_TOMA = ['admin', 'planta-admin'];

// ── Estado global ─────────────────────────────────────────────────────────────
let usuarioActual = '';
let tomaActual    = null;   // registro completo de inventarios donde estado='en_progreso'
let categoriasMap = {};     // String(idCategory) → nombre categoria
let _pendienteSave = false;

// ── DOM refs ──────────────────────────────────────────────────────────────────
const vistaSinToma  = document.getElementById('ti-vista-sin-toma');
const vistaActiva   = document.getElementById('ti-vista-activa');
const tbody         = document.getElementById('ti-tbody');
const tiSearch      = document.getElementById('ti-search');
const tiFilterCat   = document.getElementById('ti-filter-cat');
const tiOnlyDiff    = document.getElementById('ti-only-diff');
const tiOnlyUncount = document.getElementById('ti-only-uncounted');
const autosaveText  = document.getElementById('ti-autosave-text');

// ── Auth ──────────────────────────────────────────────────────────────────────
verificarAccesoPlanta(async ({ username, sede, rol }) => {
    usuarioActual = username;
    CargarHeader(capitalizarSede(sede));
    CargarFooter();

    if (!ROLES_TOMA.includes(rol)) {
        vistaSinToma.innerHTML = `
            <div class="ti-iniciar-card">
                <p style="font-size:1.4rem;color:#721c24">
                    No tienes permiso para acceder a esta seccion.
                </p>
            </div>`;
        return;
    }

    await init();
});

// ── Helpers ───────────────────────────────────────────────────────────────────
function formatFecha(iso) {
    if (!iso) return '—';
    return new Date(iso).toLocaleString('es-CO', {
        day: '2-digit', month: '2-digit', year: 'numeric',
        hour: '2-digit', minute: '2-digit',
    });
}

function debounce(fn, ms) {
    let t;
    return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

function redondear(n) {
    return Math.round(n * 1000) / 1000;
}

const formatCOP = new Intl.NumberFormat('es-CO', {
    style: 'currency', currency: 'COP', minimumFractionDigits: 0,
});

// ── Init ──────────────────────────────────────────────────────────────────────
async function init() {
    const { data: activa, error } = await supabase
        .from('inventarios')
        .select('*')
        .eq('estado', 'en_progreso')
        .maybeSingle();

    if (error) {
        console.error('Error buscando toma activa:', error);
        return;
    }

    if (activa) {
        tomaActual = activa;
        await mostrarVistaActiva();
    } else {
        mostrarVistaSinToma();
        cargarHistorial();
    }
}

// ══════════════════════════════════════════════════════════════════════════════
//  VISTA: SIN TOMA ACTIVA
// ══════════════════════════════════════════════════════════════════════════════

function mostrarVistaSinToma() {
    vistaSinToma.style.display = '';
    vistaActiva.style.display  = 'none';
}

document.getElementById('btn-iniciar-toma').addEventListener('click', iniciarToma);

async function iniciarToma() {
    const btn = document.getElementById('btn-iniciar-toma');
    btn.disabled    = true;
    btn.textContent = 'Preparando...';

    try {
        // 1. Cargar categorias y productos frescos en paralelo
        const [{ data: rawCats, error: errCat }, productos] = await Promise.all([
            supabase.from('categorias').select('id_category, name'),
            getProductos(true),
        ]);
        if (errCat) throw errCat;

        rawCats.forEach(c => { categoriasMap[String(c.id_category)] = c.name; });

        // 2. Construir snapshot ordenado por categoria → nombre
        const snap = productos
            .filter(p => p.active !== false && !p.excluirInventario)
            .sort((a, b) => {
                const catA = (categoriasMap[String(a.idCategory)] || '').localeCompare(
                              categoriasMap[String(b.idCategory)] || '', 'es');
                return catA !== 0 ? catA : (a.name || '').localeCompare(b.name || '', 'es');
            })
            .map(p => ({
                productoId:     p.id,
                productoNombre: p.name,
                categoria:      categoriasMap[String(p.idCategory)] || '—',
                unidad:         p.measurementUnit || '',
                stockSistema:   p.stock ?? 0,
                precio:         p.price ?? 0,
                stockFisico:    null,
                diferencia:     null,
                observacion:    '',
            }));

        // 3. Crear registro en Supabase
        const { data: nueva, error: errIns } = await supabase
            .from('inventarios')
            .insert({ usuario: usuarioActual, estado: 'en_progreso', productos: snap })
            .select('*')
            .single();
        if (errIns) throw errIns;

        tomaActual = nueva;
        await mostrarVistaActiva();

    } catch (e) {
        console.error('Error iniciando toma:', e);
        alert('Error al iniciar la toma: ' + e.message);
        btn.disabled    = false;
        btn.textContent = '+ Iniciar Nueva Toma';
    }
}

// ── Historial ─────────────────────────────────────────────────────────────────
async function cargarHistorial() {
    const contenido = document.getElementById('ti-historial-contenido');

    const { data, error } = await supabase
        .from('inventarios')
        .select('id, fecha_inicio, fecha_cierre, usuario, estado, resumen')
        .neq('estado', 'en_progreso')
        .order('fecha_inicio', { ascending: false })
        .limit(30);

    if (error || !data?.length) {
        contenido.innerHTML = '<p class="inf-empty" style="padding:2rem 0;font-size:1.3rem">No hay tomas registradas aun.</p>';
        return;
    }

    contenido.innerHTML = `
        <div style="overflow-x:auto">
            <table class="ti-hist-table">
                <thead>
                    <tr>
                        <th>#</th>
                        <th>Fecha Inicio</th>
                        <th>Fecha Cierre</th>
                        <th>Usuario</th>
                        <th>Estado</th>
                        <th class="col-num">Productos</th>
                        <th class="col-num">Contados</th>
                        <th class="col-num">Sin contar</th>
                        <th class="col-num">Con diferencia</th>
                        <th class="col-num">IRA</th>
                        <th class="col-num">Valor diferencias</th>
                        <th>Ajustes</th>
                        <th></th>
                    </tr>
                </thead>
                <tbody>
                    ${data.map(t => {
                        const r = t.resumen || {};
                        const estadoBadge = t.estado === 'cerrado'
                            ? '<span class="ti-badge ti-badge--cerrado">Cerrado</span>'
                            : '<span class="ti-badge ti-badge--cancelado">Cancelado</span>';
                        const ajBadge = r.ajustesAplicados
                            ? '<span class="ti-badge ti-badge--cerrado">Aplicados</span>'
                            : (t.estado === 'cerrado' ? '<span class="ti-badge" style="background:#f8f9fa;color:#666">No aplicados</span>' : '—');
                        const ira = r.ira != null ? r.ira : null;
                        const iraHtml = ira === null ? '—'
                            : `<span style="font-weight:700;color:${ira >= 98 ? '#2e7d32' : ira >= 95 ? '#795548' : '#c0392b'}">${ira}%</span>`;
                        const valorHtml = r.valorDiferencias != null
                            ? formatCOP.format(r.valorDiferencias)
                            : '—';
                        return `<tr>
                            <td>${t.id}</td>
                            <td>${formatFecha(t.fecha_inicio)}</td>
                            <td>${formatFecha(t.fecha_cierre)}</td>
                            <td>${t.usuario}</td>
                            <td>${estadoBadge}</td>
                            <td class="col-num">${r.totalProductos ?? '—'}</td>
                            <td class="col-num">${r.contados ?? '—'}</td>
                            <td class="col-num">${r.sinContar ?? '—'}</td>
                            <td class="col-num">${r.conDiferencia ?? '—'}</td>
                            <td class="col-num">${iraHtml}</td>
                            <td class="col-num" style="white-space:nowrap">${valorHtml}</td>
                            <td>${ajBadge}</td>
                            <td>
                                <button class="ap-btn ap-btn--ghost ti-btn-detalle"
                                        data-id="${t.id}"
                                        style="font-size:12px;padding:4px 10px">
                                    Ver detalle
                                </button>
                            </td>
                        </tr>`;
                    }).join('')}
                </tbody>
            </table>
        </div>`;

    contenido.addEventListener('click', async (e) => {
        const btn = e.target.closest('.ti-btn-detalle');
        if (!btn) return;
        await abrirDetalle(Number(btn.dataset.id));
    });
}

async function abrirDetalle(id) {
    const { data, error } = await supabase
        .from('inventarios')
        .select('id, fecha_inicio, fecha_cierre, usuario, estado, productos, resumen')
        .eq('id', id)
        .single();
    if (error || !data) return;

    const r = data.resumen || {};
    document.getElementById('modal-detalle-title').textContent =
        `Toma #${data.id} — ${formatFecha(data.fecha_inicio)}`;
    document.getElementById('ti-detalle-stats').innerHTML =
        renderResumenStats(r, data.productos);
    document.getElementById('ti-detalle-tabla-wrap').innerHTML =
        renderTablaResumen(data.productos, true);
    const mesCierre = document.getElementById('ti-mes-cierre');
    mesCierre.value = sugerirMesCierre(data.fecha_cierre || data.fecha_inicio);
    document.getElementById('btn-exportar-toma').onclick = (event) => {
        if (mesCierre.reportValidity()) return exportarToma(data, event.currentTarget, mesCierre.value);
    };

    document.getElementById('modal-ti-detalle').showModal();
}

function sugerirMesCierre(fechaToma, hoy = new Date()) {
    const formatoMes = new Intl.DateTimeFormat('sv-SE', {
        timeZone: 'America/Bogota', year: 'numeric', month: '2-digit',
    });
    const mesActual = formatoMes.format(hoy);
    const mesToma = fechaToma ? formatoMes.format(new Date(fechaToma)) : mesActual;
    if (mesToma < mesActual) return mesToma;
    const [anio, mes] = mesActual.split('-').map(Number);
    return new Date(Date.UTC(anio, mes - 2, 1)).toISOString().slice(0, 7);
}

async function exportarToma(toma, boton, mes) {
    const XLSX = window.XLSX;
    if (!XLSX) {
        alert('No se pudo cargar el exportador de Excel. Recarga la página e intenta de nuevo.');
        return;
    }

    boton.disabled = true;
    try {
        const [{ data: categorias, error }, productos] = await Promise.all([
            supabase.from('categorias').select('id_category, name'),
            getProductos(true),
        ]);
        if (error) throw error;

        const nombresCategorias = new Map(categorias.map(c => [String(c.id_category), c.name]));
        const idsEnToma = new Set(toma.productos.map(p => String(p.productoId)));
        const contados = toma.productos
            .filter(p => p.stockFisico != null)
            .sort((a, b) => (a.productoNombre || '').localeCompare(b.productoNombre || '', 'es'));
        const excluidos = productos
            .filter(p => p.excluirInventario && !idsEnToma.has(String(p.id)))
            .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'es'));
        const embalajes = productos
            .filter(p => nombresCategorias.get(String(p.idCategory))?.toLowerCase().includes('embalaje'))
            .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'es'));
        const filaContada = p => [
            p.productoNombre, p.categoria, p.stockFisico, p.unidad, p.precio,
        ];
        const fuenteToma = `Toma #${toma.id} · ${formatFecha(toma.fecha_cierre || toma.fecha_inicio)}`;
        const hojaConteo = crearHojaToma(XLSX, contados.map(filaContada), 'Stock contado', fuenteToma);

        const hojaExcluidos = crearHojaToma(XLSX, excluidos.map(p => [
            p.name, nombresCategorias.get(String(p.idCategory)) || '', null, p.measurementUnit, null,
        ]), 'Stock contado', 'Exclusiones del catálogo vigente. La toma no guarda conteos ni precios para estas referencias.');
        const embalajesContados = contados.filter(p => p.categoria?.toLowerCase().includes('embalaje'));
        const hojaEmbalajes = crearHojaToma(XLSX, embalajesContados.map(filaContada),
            'Stock contado', fuenteToma, true);
        const hojaSalidas = await crearHojaSalidasEmbalajes(XLSX, embalajes, mes);

        const libro = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(libro, hojaConteo, 'Productos contados');
        XLSX.utils.book_append_sheet(libro, hojaExcluidos, 'Excluidos (catálogo actual)');
        XLSX.utils.book_append_sheet(libro, hojaEmbalajes, 'Embalajes');
        XLSX.utils.book_append_sheet(libro, hojaSalidas, 'Salidas de embalajes');
        XLSX.writeFile(libro, `toma_inventario_${toma.id}_${mes}.xlsx`);
    } catch (error) {
        console.error('Error exportando toma de inventario:', error);
        alert('No se pudo descargar el Excel de la toma. Intenta de nuevo.');
    } finally {
        boton.disabled = false;
    }
}

async function crearHojaSalidasEmbalajes(XLSX, embalajes, mes) {
    const referencias = new Map(embalajes.map((p, indice) => [String(p.id), indice]));
    const normalizarNombre = nombre => (nombre || '').trim().toLowerCase();
    const porNombre = new Map(embalajes.map((p, indice) => [normalizarNombre(p.name), indice]));
    const [anio, numeroMes] = mes.split('-').map(Number);
    const primerDia = `${mes}-01`;
    const ultimoDia = new Date(Date.UTC(anio, numeroMes, 0)).toISOString().slice(0, 10);
    const siguienteMes = new Date(Date.UTC(anio, numeroMes, 1)).toISOString().slice(0, 10);
    const salidas = [];
    const pagina = 500;

    for (let offset = 0; embalajes.length; offset += pagina) {
        const { data, error } = await supabase.from('movimientos')
            .select('sede, referencia_id, entidad, producto_id, producto_nombre, cantidad, productos')
            .eq('tipo', 'SALIDA')
            .gte('fecha', colFechaToUTC(primerDia))
            .lt('fecha', colFechaToUTC(siguienteMes))
            .order('fecha').order('id')
            .range(offset, offset + pagina - 1);
        if (error) throw error;
        for (const movimiento of data) {
            const productos = movimiento.productos?.length ? movimiento.productos : [{
                productoId: movimiento.producto_id,
                productoNombre: movimiento.producto_nombre,
                cantidad: movimiento.cantidad,
            }];
            for (const producto of productos) {
                const columna = producto.productoId == null
                    ? porNombre.get(normalizarNombre(producto.productoNombre))
                    : referencias.get(String(producto.productoId));
                if (columna === undefined) continue;
                salidas.push({
                    columna,
                    cantidad: Math.abs(Number(producto.cantidad)) || 0,
                    sede: movimiento.sede?.trim(),
                    pedidoId: movimiento.entidad === 'Pedido' ? movimiento.referencia_id : null,
                });
            }
        }
        if (data.length < pagina) break;
    }

    const pedidos = [...new Set(salidas.filter(s => !s.sede && s.pedidoId).map(s => s.pedidoId))];
    const sedesPedidos = new Map();
    for (let inicio = 0; inicio < pedidos.length; inicio += 100) {
        const { data, error } = await supabase.from('pedidos_planta')
            .select('id, user_sede').in('id', pedidos.slice(inicio, inicio + 100));
        if (error) throw error;
        data.forEach(p => sedesPedidos.set(String(p.id), p.user_sede?.trim()));
    }

    const porSede = new Map();
    const totales = embalajes.map(() => 0);
    for (const salida of salidas) {
        const sede = (salida.sede || sedesPedidos.get(String(salida.pedidoId)) || 'Sin sede').toLowerCase();
        if (!porSede.has(sede)) porSede.set(sede, embalajes.map(() => 0));
        porSede.get(sede)[salida.columna] += salida.cantidad;
        totales[salida.columna] += salida.cantidad;
    }

    const sumar = valores => valores.reduce((total, valor) => total + valor, 0);
    const codColumna = XLSX.utils.encode_col;
    const columnaTotal = codColumna(embalajes.length + 1);
    const filas = [...porSede].sort(([a], [b]) => a.localeCompare(b, 'es')).map(([sede, cantidades], indice) => {
        const fila = indice + 3;
        const ultimaReferencia = codColumna(embalajes.length);
        return [capitalizarSede(sede), ...cantidades, {
            t: 'n', v: sumar(cantidades), f: `SUM(B${fila}:${ultimaReferencia}${fila})`,
        }];
    });
    const filaTotal = filas.length + 3;
    const pie = [...totales, sumar(totales)].map((total, indice) => {
        if (!filas.length) return total;
        const columna = codColumna(indice + 1);
        return { t: 'n', v: total, f: `SUM(${columna}3:${columna}${filaTotal - 1})` };
    });
    const hoja = XLSX.utils.aoa_to_sheet([
        [`Salidas registradas del ${primerDia} al ${ultimoDia} · hora de Colombia · unidades`],
        ['Sede', ...embalajes.map(p => p.name), 'Total general'],
        ...filas,
        ['Total general', ...pie],
    ]);
    hoja['!cols'] = [{ wch: 32 }, ...embalajes.map(p => ({ wch: Math.max(14, p.name.length + 2) })), { wch: 17 }];
    if (filas.length) hoja['!autofilter'] = { ref: `A2:${columnaTotal}${filaTotal - 1}` };
    return hoja;
}

function crearHojaToma(XLSX, productos, encabezadoStock, fuente, mostrarTotalUnidades = false) {
    const formatoCOP = '"$"#,##0.00';
    const filaEncabezados = 4;
    const primeraFila = filaEncabezados + 1;
    const ultimaFila = Math.max(primeraFila, filaEncabezados + productos.length);
    let total = 0;
    let totalUnidades = 0;
    const filas = productos.map(([nombre, categoria, stock, unidad, precio], indice) => {
        const cantidad = stock == null ? null : Number(stock) || 0;
        const precioUnitario = Number(precio) || 0;
        const valor = cantidad * precioUnitario;
        const fila = primeraFila + indice;
        total += valor;
        totalUnidades += cantidad;
        return [
            nombre, categoria, cantidad, unidad,
            precioUnitario === 0 ? null : { t: 'n', v: precioUnitario, z: formatoCOP },
            cantidad === null
                ? { t: 's', v: '', f: `IF(ISNUMBER(C${fila}),C${fila}*E${fila},"")`, z: formatoCOP }
                : { t: 'n', v: valor, f: `C${fila}*E${fila}`, z: formatoCOP },
        ];
    });

    const hoja = XLSX.utils.aoa_to_sheet([
        [
            'Total de productos', { t: 'n', v: productos.length, f: `COUNTA(A${primeraFila}:A${ultimaFila})` },
            null, 'Total de inventario (COP)', { t: 'n', v: total, f: `SUM(F${primeraFila}:F${ultimaFila})`, z: formatoCOP },
        ],
        mostrarTotalUnidades
            ? ['Total de unidades en stock', { t: 'n', v: totalUnidades, f: `SUM(C${primeraFila}:C${ultimaFila})` }]
            : [],
        [fuente],
        ['Producto', 'Categoría', encabezadoStock, 'Unidad', 'Precio unitario (COP)', 'Total por producto (COP)'],
        ...filas,
    ]);
    hoja['!cols'] = [45, 24, 16, 26, 23, 26].map(wch => ({ wch }));
    hoja['!autofilter'] = { ref: `A${filaEncabezados}:F${ultimaFila}` };
    return hoja;
}

document.getElementById('btn-cerrar-detalle').addEventListener('click', () => {
    document.getElementById('modal-ti-detalle').close();
});
document.getElementById('modal-ti-detalle').addEventListener('click', (e) => {
    if (e.target === document.getElementById('modal-ti-detalle'))
        document.getElementById('modal-ti-detalle').close();
});

// ══════════════════════════════════════════════════════════════════════════════
//  VISTA: TOMA ACTIVA
// ══════════════════════════════════════════════════════════════════════════════

async function mostrarVistaActiva() {
    // Categorias pueden no estar cargadas si venimos de un reload con toma existente
    if (!Object.keys(categoriasMap).length) {
        const { data: rawCats } = await supabase.from('categorias').select('id_category, name');
        (rawCats || []).forEach(c => { categoriasMap[String(c.id_category)] = c.name; });
    }

    vistaSinToma.style.display = 'none';
    vistaActiva.style.display  = '';

    document.getElementById('ti-status-fecha').textContent =
        `Iniciada: ${formatFecha(tomaActual.fecha_inicio)}`;
    document.getElementById('ti-status-usuario').textContent =
        `Usuario: ${tomaActual.usuario}`;

    // Poblar filtro de categorias
    const cats = [...new Set(tomaActual.productos.map(p => p.categoria))].sort();
    tiFilterCat.innerHTML =
        '<option value="">Todas las categorias</option>' +
        cats.map(c => `<option value="${c}">${c}</option>`).join('');

    renderTabla();
    actualizarProgreso();
}

// ── Render tabla ──────────────────────────────────────────────────────────────
function renderTabla() {
    const term      = tiSearch.value.trim().toLowerCase();
    const catFilt   = tiFilterCat.value;
    const onlyDiff  = tiOnlyDiff.checked;
    const onlyUnc   = tiOnlyUncount.checked;

    let items = tomaActual.productos;
    if (term)     items = items.filter(p => p.productoNombre.toLowerCase().includes(term));
    if (catFilt)  items = items.filter(p => p.categoria === catFilt);
    if (onlyDiff) items = items.filter(p => p.stockFisico !== null && p.diferencia !== 0);
    if (onlyUnc)  items = items.filter(p => p.stockFisico === null);

    if (!items.length) {
        tbody.innerHTML = `<tr><td colspan="7" class="inf-empty" style="padding:3rem">Sin productos que coincidan.</td></tr>`;
        return;
    }

    tbody.innerHTML = items.map(p => {
        // Buscar indice real en el array maestro (por referencia)
        const idx = tomaActual.productos.indexOf(p);
        const contado  = p.stockFisico !== null;
        const tieneDif = contado && p.diferencia !== 0;
        const rowCls   = !contado ? '' : (tieneDif ? 'ti-row--diff' : 'ti-row--ok');

        let difHtml = '<td class="col-num ti-dif-cell">—</td>';
        if (contado) {
            const d   = p.diferencia;
            const cls = d > 0 ? 'ti-dif--pos' : (d < 0 ? 'ti-dif--neg' : 'ti-dif--zero');
            const sig = d > 0 ? '+' : '';
            difHtml = `<td class="col-num ti-dif-cell"><span class="ti-dif ${cls}">${sig}${d}</span></td>`;
        }

        return `<tr class="ti-row ${rowCls}" data-idx="${idx}">
            <td class="ti-cell-prod" title="${p.productoNombre}">${p.productoNombre}</td>
            <td class="ti-cell-cat">${p.categoria}</td>
            <td class="col-num">${p.unidad}</td>
            <td class="col-num">${p.stockSistema}</td>
            <td class="col-num">
                <input type="number" class="ti-input-fisico"
                       min="0" step="any" data-idx="${idx}"
                       value="${p.stockFisico !== null ? p.stockFisico : ''}"
                       placeholder="—">
            </td>
            ${difHtml}
            <td>
                <input type="text" class="ti-input-obs" data-idx="${idx}"
                       value="${p.observacion || ''}" placeholder="Observacion...">
            </td>
        </tr>`;
    }).join('');
}

// ── Listeners de inputs en tabla ──────────────────────────────────────────────
tbody.addEventListener('input', (e) => {
    const target = e.target;
    const idx    = parseInt(target.dataset.idx);
    if (isNaN(idx)) return;

    const prod = tomaActual.productos[idx];

    if (target.classList.contains('ti-input-fisico')) {
        const val = target.value.trim();
        if (val === '') {
            prod.stockFisico = null;
            prod.diferencia  = null;
        } else {
            const num = parseFloat(val);
            prod.stockFisico = isNaN(num) ? null : num;
            prod.diferencia  = prod.stockFisico !== null
                ? redondear(prod.stockFisico - prod.stockSistema)
                : null;
        }
        actualizarFilaDif(target.closest('tr'), prod);
        actualizarProgreso();
        scheduleSave();
    }

    if (target.classList.contains('ti-input-obs')) {
        prod.observacion = target.value;
        scheduleSave();
    }
});

function actualizarFilaDif(row, prod) {
    const contado  = prod.stockFisico !== null;
    const tieneDif = contado && prod.diferencia !== 0;
    row.className = `ti-row ${!contado ? '' : (tieneDif ? 'ti-row--diff' : 'ti-row--ok')}`;

    const cell = row.querySelector('.ti-dif-cell');
    if (!cell) return;
    if (!contado) {
        cell.textContent = '—';
        return;
    }
    const d   = prod.diferencia;
    const cls = d > 0 ? 'ti-dif--pos' : (d < 0 ? 'ti-dif--neg' : 'ti-dif--zero');
    const sig = d > 0 ? '+' : '';
    cell.innerHTML = `<span class="ti-dif ${cls}">${sig}${d}</span>`;
}

// ── Progreso ──────────────────────────────────────────────────────────────────
function actualizarProgreso() {
    const total    = tomaActual.productos.length;
    const contados = tomaActual.productos.filter(p => p.stockFisico !== null).length;
    const pct      = total ? Math.round((contados / total) * 100) : 0;
    document.getElementById('ti-status-progreso').textContent =
        `${contados} / ${total} productos contados`;
    document.getElementById('ti-progress-bar').style.width = pct + '%';
}

// ── Filtros ───────────────────────────────────────────────────────────────────
tiSearch.addEventListener('input', renderTabla);
tiFilterCat.addEventListener('change', renderTabla);
tiOnlyDiff.addEventListener('change', renderTabla);
tiOnlyUncount.addEventListener('change', renderTabla);

// ── Auto-save ─────────────────────────────────────────────────────────────────
const debouncedSave = debounce(guardarProgreso, 2000);

function scheduleSave() {
    _pendienteSave = true;
    autosaveText.textContent = 'Sin guardar...';
    autosaveText.className   = '';
    debouncedSave();
}

async function guardarProgreso() {
    if (!tomaActual || !_pendienteSave) return;
    autosaveText.textContent = 'Guardando...';
    try {
        const { error } = await supabase
            .from('inventarios')
            .update({ productos: tomaActual.productos })
            .eq('id', tomaActual.id);
        if (error) throw error;
        _pendienteSave = false;
        const hora = new Date().toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' });
        autosaveText.textContent = `Guardado ${hora}`;
        autosaveText.className   = 'ti-autosave--ok';
    } catch (e) {
        console.error('Error guardando progreso:', e);
        autosaveText.textContent = 'Error al guardar';
        autosaveText.className   = 'ti-autosave--err';
    }
}

// Forzar guardado antes de cerrar pestaña si hay cambios pendientes
window.addEventListener('beforeunload', (e) => {
    if (_pendienteSave) {
        guardarProgreso();
        e.preventDefault();
        e.returnValue = '';
    }
});

// ── Actualizar Stock Sistema ──────────────────────────────────────────────────
document.getElementById('btn-actualizar-stock').addEventListener('click', async () => {
    const btn = document.getElementById('btn-actualizar-stock');
    btn.disabled    = true;
    btn.textContent = 'Actualizando...';

    try {
        const ids = tomaActual.productos.map(p => p.productoId);
        const { data, error } = await supabase
            .from('productos')
            .select('id, stock')
            .in('id', ids);
        if (error) throw error;

        const mapaStock = {};
        data.forEach(p => { mapaStock[p.id] = p.stock ?? 0; });

        tomaActual.productos.forEach(p => {
            const nuevo = mapaStock[p.productoId];
            if (nuevo === undefined) return;
            p.stockSistema = nuevo;
            if (p.stockFisico !== null) {
                p.diferencia = redondear(p.stockFisico - nuevo);
            }
        });

        renderTabla();
        scheduleSave();
        btn.textContent = 'Stock actualizado';
    } catch (e) {
        console.error('Error actualizando stock:', e);
        alert('Error al actualizar: ' + e.message);
        btn.textContent = 'Actualizar Stock Sistema';
    } finally {
        btn.disabled = false;
        setTimeout(() => { btn.textContent = 'Actualizar Stock Sistema'; }, 3000);
    }
});

// ── Sincronizar exclusiones ───────────────────────────────────────────────────
document.getElementById('btn-sync-exclusiones').addEventListener('click', async () => {
    const btn = document.getElementById('btn-sync-exclusiones');
    btn.disabled    = true;
    btn.textContent = 'Sincronizando...';

    try {
        const productos = await getProductos(true);
        const excluidos = new Set(
            productos.filter(p => p.excluirInventario).map(p => String(p.id))
        );

        const antes = tomaActual.productos.length;
        tomaActual.productos = tomaActual.productos.filter(
            p => !excluidos.has(String(p.productoId))
        );
        const eliminados = antes - tomaActual.productos.length;

        if (eliminados === 0) {
            btn.textContent = 'Sin cambios';
            setTimeout(() => { btn.textContent = 'Sincronizar exclusiones'; btn.disabled = false; }, 2000);
            return;
        }

        const { error } = await supabase
            .from('inventarios')
            .update({ productos: tomaActual.productos })
            .eq('id', tomaActual.id);
        if (error) throw error;

        renderTabla();
        actualizarProgreso();
        btn.textContent = `${eliminados} producto${eliminados !== 1 ? 's' : ''} eliminado${eliminados !== 1 ? 's' : ''}`;
    } catch (e) {
        console.error('Error sincronizando exclusiones:', e);
        alert('Error: ' + e.message);
        btn.textContent = 'Sincronizar exclusiones';
    } finally {
        btn.disabled = false;
        setTimeout(() => { btn.textContent = 'Sincronizar exclusiones'; }, 3000);
    }
});

// ── Cancelar toma ─────────────────────────────────────────────────────────────
document.getElementById('btn-cancelar-toma').addEventListener('click', async () => {
    if (!confirm('Seguro que deseas cancelar esta toma? Se perdera el progreso actual.')) return;

    const { error } = await supabase
        .from('inventarios')
        .update({ estado: 'cancelado', fecha_cierre: new Date().toISOString() })
        .eq('id', tomaActual.id);

    if (error) { alert('Error al cancelar: ' + error.message); return; }

    tomaActual = null;
    _pendienteSave = false;
    mostrarVistaSinToma();
    cargarHistorial();
});

// ── Abrir modal de resumen ────────────────────────────────────────────────────
document.getElementById('btn-ver-resumen').addEventListener('click', () => {
    if (!tomaActual) return;
    const r = calcularResumen();
    document.getElementById('ti-resumen-stats').innerHTML =
        renderResumenStats(r, null);
    document.getElementById('ti-resumen-tabla-wrap').innerHTML =
        renderTablaResumen(tomaActual.productos, false);
    document.getElementById('modal-ti-resumen').showModal();
});

document.getElementById('btn-resumen-actualizar').addEventListener('click', () => {
    if (!tomaActual) return;
    const r = calcularResumen();
    document.getElementById('ti-resumen-stats').innerHTML = renderResumenStats(r, null);
    document.getElementById('ti-resumen-tabla-wrap').innerHTML = renderTablaResumen(tomaActual.productos, false);
});

document.getElementById('btn-resumen-seguir').addEventListener('click', () => {
    document.getElementById('modal-ti-resumen').close();
});
document.getElementById('modal-ti-resumen').addEventListener('click', (e) => {
    if (e.target === document.getElementById('modal-ti-resumen'))
        document.getElementById('modal-ti-resumen').close();
});

// ── Cerrar sin aplicar ────────────────────────────────────────────────────────
document.getElementById('btn-cerrar-sin-aplicar').addEventListener('click', async () => {
    if (!confirm('Cerrar la toma sin aplicar los ajustes de stock?')) return;
    await cerrarToma(false);
});

// ── Aplicar y cerrar ──────────────────────────────────────────────────────────
document.getElementById('btn-aplicar-cerrar').addEventListener('click', async () => {
    const conDif = tomaActual.productos.filter(
        p => p.stockFisico !== null && p.diferencia !== 0
    );
    if (!conDif.length) {
        if (!confirm('No hay diferencias que aplicar. Cerrar la toma igualmente?')) return;
        await cerrarToma(false);
        return;
    }
    if (!confirm(`Se aplicaran ${conDif.length} ajuste(s) de stock. Confirmar?`)) return;
    await cerrarToma(true);
});

// ── Helpers de resumen ────────────────────────────────────────────────────────
function calcularResumen() {
    const prods    = tomaActual.productos;
    const contados = prods.filter(p => p.stockFisico !== null).length;
    const sinDif   = prods.filter(p => p.stockFisico !== null && p.diferencia === 0).length;
    const conDif   = prods.filter(p => p.stockFisico !== null && p.diferencia !== 0);

    // IRA — Precisión de Inventario (inventory record accuracy)
    const ira = contados > 0 ? Math.round((sinDif / contados) * 1000) / 10 : null;

    // Valor monetario de las diferencias: suma de |diferencia| × precio
    const valorDiferencias = conDif.reduce((sum, p) => {
        return sum + Math.abs(p.diferencia ?? 0) * (p.precio ?? 0);
    }, 0);

    // Valor total del inventario contado (stock sistema × precio)
    const valorTotalInventario = prods
        .filter(p => p.stockFisico !== null && (p.precio ?? 0) > 0)
        .reduce((sum, p) => sum + p.stockSistema * (p.precio ?? 0), 0);

    return {
        totalProductos:      prods.length,
        contados,
        sinContar:           prods.length - contados,
        conDiferencia:       conDif.length,
        sinDiferencia:       sinDif,
        ira,
        valorDiferencias,
        valorTotalInventario,
    };
}

function renderResumenStats(r, productos) {
    // Acepta resumen pre-calculado o calcula desde el array de productos
    const total    = r?.totalProductos ?? productos?.length ?? 0;
    const contados = r?.contados       ?? productos?.filter(p => p.stockFisico !== null).length ?? 0;
    const sinC     = r?.sinContar      ?? (total - contados);
    const conDif   = r?.conDiferencia  ?? productos?.filter(p => p.stockFisico !== null && p.diferencia !== 0).length ?? 0;
    const ira      = r?.ira            ?? null;
    const valorDif = r?.valorDiferencias ?? null;

    // Color IRA segun meta estandar de inventarios
    const iraColor = ira === null ? '' :
        ira >= 98 ? 'ti-stat__val--ok' :
        ira >= 95 ? 'ti-stat__val--warn' : 'ti-stat__val--err';
    const iraLabel = ira === null ? '—' : `${ira}%`;

    const valorLabel = valorDif === null || valorDif === 0
        ? (valorDif === 0 ? formatCOP.format(0) : '—')
        : formatCOP.format(valorDif);

    return `<div class="ti-stats-row">
        <div class="ti-stat">
            <span class="ti-stat__val">${total}</span>
            <span class="ti-stat__label">Total</span>
        </div>
        <div class="ti-stat">
            <span class="ti-stat__val ti-stat__val--ok">${contados}</span>
            <span class="ti-stat__label">Contados</span>
        </div>
        <div class="ti-stat">
            <span class="ti-stat__val ti-stat__val--warn">${sinC}</span>
            <span class="ti-stat__label">Sin contar</span>
        </div>
        <div class="ti-stat">
            <span class="ti-stat__val ti-stat__val--err">${conDif}</span>
            <span class="ti-stat__label">Con diferencia</span>
        </div>
        <div class="ti-stat ti-stat--ira">
            <span class="ti-stat__val ${iraColor}">${iraLabel}</span>
            <span class="ti-stat__label">IRA</span>
        </div>
        <div class="ti-stat ti-stat--valor">
            <span class="ti-stat__val ti-stat__val--dinero">${valorLabel}</span>
            <span class="ti-stat__label">Valor en diferencias</span>
        </div>
    </div>
    <p class="ti-ira-nota">
        <strong>IRA</strong> (Inventory Record Accuracy): porcentaje de productos contados que cuadran exactamente con el sistema.
        Meta recomendada: <strong>&ge;98%</strong>.
        ${ira !== null && ira < 98 ? `<span style="color:#c0392b">Esta toma: ${ira}% — revisar causas de diferencias.</span>` : ''}
    </p>`;
}

function renderTablaResumen(productos, mostrarTodos) {
    // mostrarTodos=true: todos los contados (historial)
    // mostrarTodos=false: solo los que tienen diferencia (resumen antes de cerrar)
    const items = mostrarTodos
        ? productos.filter(p => p.stockFisico !== null).sort((a, b) =>
            (a.productoNombre || '').localeCompare(b.productoNombre || '', 'es'))
        : productos.filter(p => p.stockFisico !== null && p.diferencia !== 0);

    if (!items.length) {
        return `<p class="inf-empty" style="padding:2rem 0">
            ${mostrarTodos ? 'No se contaron productos.' : 'No hay diferencias. Todo cuadra!'}
        </p>`;
    }

    const hayPrecios = items.some(p => (p.precio ?? 0) > 0);
    const totalValorDif = items.reduce((sum, p) =>
        sum + Math.abs(p.diferencia ?? 0) * (p.precio ?? 0), 0);

    const filas = items.map(p => {
        const d   = p.diferencia ?? 0;
        const cls = d > 0 ? 'ti-dif--pos' : (d < 0 ? 'ti-dif--neg' : 'ti-dif--zero');
        const sig = d > 0 ? '+' : '';
        const precio = p.precio ?? 0;
        const valDif = precio > 0
            ? `<td class="col-val">${formatCOP.format(Math.abs(d) * precio)}</td>`
            : `<td class="col-val--vacio">—</td>`;
        return `<tr>
            <td class="col-prod" title="${p.productoNombre}">${p.productoNombre}</td>
            <td class="col-num">${p.stockSistema}</td>
            <td class="col-num" style="font-weight:600">${p.stockFisico}</td>
            <td class="col-num"><span class="ti-dif ${cls}">${sig}${d}</span></td>
            ${valDif}
        </tr>`;
    }).join('');

    const filaPie = hayPrecios ? `
        <tr class="ti-resumen-foot">
            <td>Total valor en diferencias</td>
            <td colspan="3"></td>
            <td class="col-right">${formatCOP.format(totalValorDif)}</td>
        </tr>` : '';

    return `<div class="ti-resumen-wrap">
        <table class="ti-resumen-table">
            <thead>
                <tr>
                    <th>Producto</th>
                    <th class="col-num">Stock Sistema</th>
                    <th class="col-num">Conteo Fisico</th>
                    <th class="col-num">Diferencia</th>
                    <th class="col-right">Valor</th>
                </tr>
            </thead>
            <tbody>${filas}${filaPie}</tbody>
        </table>
    </div>`;
}

// ── Cerrar toma ───────────────────────────────────────────────────────────────
async function cerrarToma(aplicarAjustes) {
    const btnAplicar = document.getElementById('btn-aplicar-cerrar');
    const btnSin     = document.getElementById('btn-cerrar-sin-aplicar');
    const btn        = aplicarAjustes ? btnAplicar : btnSin;
    btn.disabled    = true;
    btn.textContent = 'Procesando...';

    try {
        // 1. Aplicar ajustes de stock producto por producto
        if (aplicarAjustes) {
            const conDif = tomaActual.productos.filter(
                p => p.stockFisico !== null && p.diferencia !== 0
            );

            // Leer stocks actuales desde BD — pueden diferir del snapshot
            // por movimientos legítimos ocurridos después de iniciar la toma
            const ids = conDif.map(p => p.productoId);
            const { data: stocksActuales, error: errStocks } = await supabase
                .from('productos').select('id, stock').in('id', ids);
            if (errStocks) throw errStocks;
            const mapaStock = Object.fromEntries(
                stocksActuales.map(p => [p.id, p.stock ?? 0])
            );

            for (const p of conDif) {
                // stockNuevo = stock actual en BD + diferencia detectada en el conteo
                // Así los movimientos posteriores al inventario no se pierden
                const stockActualBD = mapaStock[p.productoId] ?? p.stockSistema;
                const stockNuevo    = redondear(stockActualBD + p.diferencia);
                await ejecutarAjusteStock({
                    productId:  p.productoId,
                    name:       p.productoNombre,
                    stockNuevo,
                    motivo:     `Toma de Inventario #${tomaActual.id}`,
                    notas:      p.observacion || '',
                    usuario:    usuarioActual,
                });
            }
            invalidarProductos();
        }

        // 2. Calcular y guardar resumen final
        const resumenCalc = calcularResumen();
        const resumen = {
            ...resumenCalc,
            ajustesAplicados: aplicarAjustes,
        };

        // 3. Marcar como cerrado
        const { error } = await supabase
            .from('inventarios')
            .update({
                estado:       'cerrado',
                fecha_cierre: new Date().toISOString(),
                productos:    tomaActual.productos,
                resumen,
            })
            .eq('id', tomaActual.id);
        if (error) throw error;

        document.getElementById('modal-ti-resumen').close();
        tomaActual     = null;
        _pendienteSave = false;

        mostrarVistaSinToma();
        cargarHistorial();

        const msg = aplicarAjustes
            ? `Toma cerrada. ${resumen.conDiferencia} ajuste(s) aplicados al stock.`
            : 'Toma cerrada sin aplicar ajustes.';
        alert(msg);

    } catch (e) {
        console.error('Error cerrando toma:', e);
        alert('Error al cerrar la toma: ' + e.message);
        btn.disabled    = false;
        btn.textContent = aplicarAjustes ? 'Aplicar Ajustes y Cerrar' : 'Cerrar sin aplicar ajustes';
    }
}
