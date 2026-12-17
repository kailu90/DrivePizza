import { verificarAccesoPlanta } from '../Auth/plantaAuth.js';
import { CargarHeader, CargarSidebar, CargarFooter, capitalizarSede } from '../DrivePizza/Shared/components.js';
import { getProductos } from '../DrivePizza/Shared/productosService.js';

import { supabase } from '../Api/supabaseConfig.js';
import { colFechaToUTC, fechaISOColombia, formatearFechaColombia, inicioSemanaColombia, sumarDiasISO } from '../Shared/fechasColombia.js';
CargarSidebar();

verificarAccesoPlanta(({ sede }) => {
    CargarHeader(capitalizarSede(sede));
    CargarFooter();
});

// ── Formato texto ─────────────────────────────────────────────────────────────
const EXCEPCIONES_TC = new Set(['x', 'de', 'del', 'la', 'las', 'el', 'los', 'y', 'en', 'con', 'sin', 'por']);
function toTitleCase(str) {
    if (!str) return '';
    return str.toLowerCase().split(' ').map((w, i) =>
        (i === 0 || !EXCEPCIONES_TC.has(w)) ? w.charAt(0).toUpperCase() + w.slice(1) : w
    ).join(' ');
}

function formatFecha(isoStr) {
    if (!isoStr) return '—';
    return formatearFechaColombia(isoStr, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

// ── Estilos Excel ─────────────────────────────────────────────────────────────
function boldHeader(ws) {
    if (!ws['!ref']) return;
    const range = window.XLSX.utils.decode_range(ws['!ref']);
    for (let c = range.s.c; c <= range.e.c; c++) {
        const addr = window.XLSX.utils.encode_cell({ r: 0, c });
        if (!ws[addr]) ws[addr] = { t: 's', v: '' };
        ws[addr].s = {
            font:      { bold: true, color: { rgb: 'FFFFFF' } },
            fill:      { patternType: 'solid', fgColor: { rgb: '8B0000' } },
            alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
        };
    }
    ws['!freeze'] = { xSplit: 0, ySplit: 1 };
}

// ── Inicializar fechas ────────────────────────────────────────────────────────
const desdeEl = document.getElementById('ii-desde');
const hastaEl = document.getElementById('ii-hasta');

desdeEl.value = hastaEl.value = fechaISOColombia();

document.getElementById('ii-btn-hoy').addEventListener('click', () => {
    desdeEl.value = hastaEl.value = fechaISOColombia();
});
document.getElementById('ii-btn-semana').addEventListener('click', () => {
    hastaEl.value = fechaISOColombia();
    desdeEl.value = inicioSemanaColombia(hastaEl.value);
});
document.getElementById('ii-btn-mes').addEventListener('click', () => {
    hastaEl.value = fechaISOColombia();
    desdeEl.value = hastaEl.value.slice(0, 7) + '-01';
});

// ── Generar informe ───────────────────────────────────────────────────────────
document.getElementById('ii-btn-generar').addEventListener('click', generarInforme);

async function generarInforme() {
    const desde = desdeEl.value;
    const hasta = hastaEl.value;

    if (!desde || !hasta) {
        alert('Selecciona un rango de fechas.');
        return;
    }

    const btn = document.getElementById('ii-btn-generar');
    const status = document.getElementById('ii-status');
    btn.disabled = true;
    btn.textContent = 'Generando...';

    try {
        // ── 1. Categorías + Productos ─────────────────────────────────────
        status.textContent = 'Cargando categorías y productos...';
        const [{ data: rawCategorias, error: errCat }, productos] = await Promise.all([
            supabase.from('categorias').select('id_category, name'),
            getProductos(),
        ]);
        if (errCat) throw errCat;

        const categorias = rawCategorias.map(c => ({ idCategory: c.id_category, name: c.name }));

        const categoriasMap = {}; // idCategory → name
        categorias.forEach(c => { categoriasMap[c.idCategory] = c.name; });

        const embalajeCatId = categorias.find(
            c => c.name.toLowerCase().includes('embalaje')
        )?.idCategory;

        const masaCatId = categorias.find(
            c => c.name.toLowerCase().includes('masa')
        )?.idCategory;

        // Hoja 1: Embalajes
        const filasEmbalajes = productos
            .filter(p => embalajeCatId && String(p.idCategory) === String(embalajeCatId))
            .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'es'))
            .map(p => ({
                'Producto': toTitleCase(p.name),
                'Stock':    p.stock ?? 0,
                'Precio':   p.price ?? '',
                'Unidad':   p.measurementUnit || '',
            }));

        // Hoja 2: Stock Productos (excluye embalajes y stock negativo)
        const filasStock = productos
            .filter(p => {
                if (embalajeCatId && String(p.idCategory) === String(embalajeCatId)) return false;
                if ((p.stock ?? 0) < 0) return false;
                return true;
            })
            .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'es'))
            .map(p => ({
                'Producto':  toTitleCase(p.name),
                'Categoria': toTitleCase(categoriasMap[p.idCategory] || '—'),
                'Stock':     p.stock ?? 0,
                'Precio':    p.price ?? '',
                'Unidad':    p.measurementUnit || '',
            }));

        // Hoja 3: Masa
        const filasMasa = productos
            .filter(p => masaCatId && String(p.idCategory) === String(masaCatId))
            .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'es'))
            .map(p => ({
                'Producto': toTitleCase(p.name),
                'Stock':    p.stock ?? 0,
                'Precio':   p.price ?? '',
                'Unidad':   p.measurementUnit || '',
            }));

        // Hoja Conteo Físico — 100% productos para toma de inventario
        const filasConteo = [...productos]
            .sort((a, b) => {
                const catA = (categoriasMap[a.idCategory] || '').localeCompare(categoriasMap[b.idCategory] || '', 'es');
                return catA !== 0 ? catA : (a.name || '').localeCompare(b.name || '', 'es');
            })
            .map(p => ({
                'Producto':          toTitleCase(p.name),
                'Categoria':         toTitleCase(categoriasMap[p.idCategory] || '—'),
                'Unidad':            p.measurementUnit || '',
                'Stock Sistema':     p.stock ?? 0,
                'Inventario Físico': '',
                'Diferencia':        '',
                'Observación':       '',
            }));

        // ── 2. Pedidos ─────────────────────────────────────────────────────
        status.textContent = 'Cargando pedidos y movimientos...';
        const { data: rawPedidos, error: errP } = await supabase
            .from('pedidos_planta')
            .select('id, id_pedido, delivery_date, user_sede, status, net_cost, products, eliminado')
            .gte('delivery_date', desde)
            .lt('delivery_date', sumarDiasISO(hasta, 1))
            .order('id_pedido', { ascending: true });
        if (errP) throw errP;

        // ── 3. Movimientos paginados (max_rows del servidor = 1000) ────────
        const PAGE = 1000;
        const fechaInicio = colFechaToUTC(desde, 'inicio');
        const fechaFin    = colFechaToUTC(sumarDiasISO(hasta, 1));
        let rawMovs = [];
        let offset = 0;
        while (true) {
            const { data: page, error: errM } = await supabase
                .from('movimientos')
                .select('fecha, tipo, producto_nombre, cantidad, pedido_numero, motivo, usuario, sede')
                .gte('fecha', fechaInicio)
                .lt('fecha', fechaFin)
                .order('fecha', { ascending: true })
                .range(offset, offset + PAGE - 1);
            if (errM) throw errM;
            rawMovs = rawMovs.concat(page || []);
            if (!page || page.length < PAGE) break;
            offset += PAGE;
        }

        const pedidosData = (rawPedidos || []).map(p => ({
            idPedido:    p.id_pedido,
            deliveryDate: p.delivery_date ? fechaISOColombia(p.delivery_date) : '',
            user:        p.user_sede,
            status:      p.status,
            netCost:     p.net_cost,
            products:    p.products,
            eliminado:   p.eliminado,
        }));

        const movimientosData = (rawMovs || []).map(m => ({
            fecha:         m.fecha,
            tipo:          m.tipo,
            productoNombre: m.producto_nombre,
            cantidad:      m.cantidad,
            pedidoNumero:  m.pedido_numero,
            motivo:        m.motivo,
            usuario:       m.usuario,
            sede:          m.sede,
        }));

        // Índice nombre producto → categoría (para Detalle Pedidos)
        const nombreCatMap = {};
        productos.forEach(p => {
            if (p.name) nombreCatMap[p.name.toLowerCase()] = toTitleCase(categoriasMap[p.idCategory] || '—');
        });

        // Hoja 3: Detalle Pedidos
        const filasDetalle = [];
        pedidosData
            .filter(p => !p.eliminado)
            .sort((a, b) => (a.idPedido ?? 0) - (b.idPedido ?? 0))
            .forEach(pedido => {
                const prods = pedido.products || [];
                if (prods.length === 0) {
                    filasDetalle.push({
                        'ID Pedido':       pedido.idPedido ?? '',
                        'Fecha Entrega':   pedido.deliveryDate ?? '',
                        'Sede':            (pedido.user || '').toLowerCase(),
                        'Estado':          pedido.status ?? '',
                        'Producto':        '(sin productos)',
                        'Categoria':       '',
                        'Cantidad':        '',
                        'Precio Unitario': '',
                        'Total Producto':  '',
                        'Total Pedido':    pedido.netCost ?? 0,
                    });
                } else {
                    prods.forEach(prod => {
                        const nombreKey = (prod.name ?? '').toLowerCase();
                        filasDetalle.push({
                            'ID Pedido':       pedido.idPedido ?? '',
                            'Fecha Entrega':   pedido.deliveryDate ?? '',
                            'Sede':            (pedido.user || '').toLowerCase(),
                            'Estado':          pedido.status ?? '',
                            'Producto':        toTitleCase(prod.name ?? ''),
                            'Categoria':       nombreCatMap[nombreKey] || '—',
                            'Cantidad':        prod.quantity ?? 0,
                            'Precio Unitario': prod.unitPrice ?? 0,
                            'Total Producto':  prod.totalPrice ?? 0,
                            'Total Pedido':    pedido.netCost ?? 0,
                        });
                    });
                }
            });

        // Hoja Detalle Productos — agrupado por producto, suma de cantidades
        const resumenMap = new Map();
        filasDetalle.forEach(fila => {
            const nombre = fila['Producto'];
            if (!nombre || nombre === '(sin productos)') return;
            if (!resumenMap.has(nombre)) {
                resumenMap.set(nombre, { categoria: fila['Categoria'], cantidad: 0 });
            }
            resumenMap.get(nombre).cantidad += (fila['Cantidad'] || 0);
        });
        const filasDetalleProductos = [...resumenMap.entries()]
            .sort(([nomA, a], [nomB, b]) => {
                const catCmp = (a.categoria || '').localeCompare(b.categoria || '', 'es');
                return catCmp !== 0 ? catCmp : nomA.localeCompare(nomB, 'es');
            })
            .map(([nombre, r]) => ({
                'Producto':  nombre,
                'Categoria': r.categoria,
                'Cantidad':  r.cantidad,
            }));

        // Hoja 4: Movimientos
        const filasMovimientos = movimientosData.map(m => ({
            'Fecha':      formatFecha(m.fecha),
            'Tipo':       toTitleCase(m.tipo),
            'Producto':   toTitleCase(m.productoNombre),
            'Cantidad':   m.cantidad ?? '',
            'N Pedido':   m.pedidoNumero || '',
            'Motivo':     m.motivo || '',
            'Usuario':    m.usuario || '—',
            'Sede':       m.sede || '',
        }));

        // ── 3. Construir workbook ──────────────────────────────────────────
        status.textContent = 'Generando archivo...';
        const wb = window.XLSX.utils.book_new();

        // Hoja 1: Conteo Físico (primera hoja)
        const wsConteo = window.XLSX.utils.json_to_sheet(
            filasConteo.length ? filasConteo : [{ 'Producto': '(sin datos)' }]
        );
        const conteoRange = window.XLSX.utils.decode_range(wsConteo['!ref']);
        for (let r = 1; r <= conteoRange.e.r; r++) {
            wsConteo[window.XLSX.utils.encode_cell({ r, c: 5 })] = { t: 'f', f: `E${r + 1}-D${r + 1}` };
        }
        wsConteo['!cols'] = [{ wch: 42 }, { wch: 20 }, { wch: 10 }, { wch: 14 }, { wch: 16 }, { wch: 14 }, { wch: 30 }];
        boldHeader(wsConteo);
        window.XLSX.utils.book_append_sheet(wb, wsConteo, 'Conteo Físico');

        const wsEmbalajes = window.XLSX.utils.json_to_sheet(
            filasEmbalajes.length ? filasEmbalajes : [{ 'Producto': '(sin datos)', 'Stock': '', 'Precio': '', 'Unidad': '' }]
        );
        wsEmbalajes['!cols'] = [{ wch: 42 }, { wch: 10 }, { wch: 14 }, { wch: 14 }];
        boldHeader(wsEmbalajes);
        window.XLSX.utils.book_append_sheet(wb, wsEmbalajes, 'Embalajes');

        const wsStock = window.XLSX.utils.json_to_sheet(
            filasStock.length ? filasStock : [{ 'Producto': '(sin datos)', 'Categoria': '', 'Stock': '', 'Precio': '', 'Unidad': '' }]
        );
        wsStock['!cols'] = [{ wch: 42 }, { wch: 20 }, { wch: 10 }, { wch: 14 }, { wch: 14 }];
        boldHeader(wsStock);
        window.XLSX.utils.book_append_sheet(wb, wsStock, 'Stock Productos');

        const wsMasa = window.XLSX.utils.json_to_sheet(
            filasMasa.length ? filasMasa : [{ 'Producto': '(sin datos)', 'Stock': '', 'Precio': '', 'Unidad': '' }]
        );
        wsMasa['!cols'] = [{ wch: 42 }, { wch: 10 }, { wch: 14 }, { wch: 14 }];
        boldHeader(wsMasa);
        window.XLSX.utils.book_append_sheet(wb, wsMasa, 'Masa');

        const wsDetalle = window.XLSX.utils.json_to_sheet(
            filasDetalle.length ? filasDetalle : [{ 'ID Pedido': '(sin datos)' }]
        );
        wsDetalle['!cols'] = [
            { wch: 10 }, { wch: 14 }, { wch: 14 }, { wch: 12 },
            { wch: 36 }, { wch: 20 }, { wch: 10 }, { wch: 16 }, { wch: 16 }, { wch: 14 }
        ];
        boldHeader(wsDetalle);
        window.XLSX.utils.book_append_sheet(wb, wsDetalle, 'Detalle Pedidos');

        const wsDetalleProductos = window.XLSX.utils.json_to_sheet(
            filasDetalleProductos.length ? filasDetalleProductos : [{ 'Producto': '(sin datos)', 'Categoria': '', 'Cantidad': '' }]
        );
        wsDetalleProductos['!cols'] = [{ wch: 36 }, { wch: 20 }, { wch: 12 }];
        boldHeader(wsDetalleProductos);
        window.XLSX.utils.book_append_sheet(wb, wsDetalleProductos, 'Detalle Productos');

        const wsMovimientos = window.XLSX.utils.json_to_sheet(
            filasMovimientos.length ? filasMovimientos : [{ 'Fecha': '(sin datos)' }]
        );
        wsMovimientos['!cols'] = [
            { wch: 18 }, { wch: 12 }, { wch: 32 }, { wch: 10 },
            { wch: 12 }, { wch: 30 }, { wch: 15 }, { wch: 14 }
        ];
        boldHeader(wsMovimientos);
        window.XLSX.utils.book_append_sheet(wb, wsMovimientos, 'Movimientos');

        window.XLSX.writeFile(wb, `informe_inventario_${desde}_${hasta}.xlsx`);

        status.textContent = `Informe generado · ${filasConteo.length} productos en Conteo · ${filasEmbalajes.length} embalajes · ${filasMasa.length} masa · ${filasDetalle.length} filas pedidos · ${filasDetalleProductos.length} productos · ${filasMovimientos.length} movimientos`;

    } catch (e) {
        console.error('Error generando informe:', e);
        status.textContent = 'Error generando el informe. Revisa la consola.';
    } finally {
        btn.disabled = false;
        btn.textContent = '⬇ Generar Informe';
    }
}
