import { colFechaToUTC, fechaISOColombia, sumarDiasISO } from '../Shared/fechasColombia.js';

async function leerPaginas(consulta) {
    const filas = [];
    const pagina = 500;
    for (let offset = 0; ; offset += pagina) {
        const { data, error } = await consulta().order('id').range(offset, offset + pagina - 1);
        if (error) throw error;
        filas.push(...data);
        if (data.length < pagina) return filas;
    }
}

export async function cargarOperacionMensual(supabase, mes) {
    const inicio = `${mes}-01`;
    const [anio, numeroMes] = mes.split('-').map(Number);
    const fin = new Date(Date.UTC(anio, numeroMes, 1)).toISOString().slice(0, 10);
    const [pedidos, ordenes] = await Promise.all([
        leerPaginas(() => supabase.from('pedidos_planta')
            .select('delivery_date, user_sede, products, eliminado')
            .in('status', ['entregado', 'pagado'])
            .gte('delivery_date', inicio)
            .lt('delivery_date', sumarDiasISO(fin, 1))),
        leerPaginas(() => supabase.from('ordenes_produccion')
            .select('materiales, producto_salida, notas')
            .eq('estado', 'finalizado')
            .gte('fecha_finalizacion', colFechaToUTC(inicio))
            .lt('fecha_finalizacion', colFechaToUTC(fin))),
    ]);
    const entregas = pedidos.filter(pedido => {
        const sede = pedido.user_sede?.trim().toLowerCase();
        if (pedido.eliminado || !sede || ['planta', 'planta producción'].includes(sede)) return false;
        const fecha = fechaISOColombia(pedido.delivery_date);
        return fecha >= inicio && fecha < fin;
    });
    return resumirOperacion(entregas, ordenes);
}

export function resumirOperacion(pedidos, ordenes) {
    const productos = new Map();
    const sedes = new Map();
    const despachos = new Map();
    for (const pedido of pedidos) {
        const sede = pedido.user_sede.trim().toLowerCase();
        const resumen = sedes.get(sede) ?? { pedidos: 0, despachos: new Map() };
        resumen.pedidos++;
        sedes.set(sede, resumen);

        for (const producto of pedido.products ?? []) {
            const nombre = producto.name?.trim() || 'Producto sin nombre';
            const cantidad = Number(producto.quantity);
            if (!Number.isFinite(cantidad) || cantidad <= 0) continue;
            const unidad = producto.measurementUnit?.trim().toLowerCase() || 'sin unidad registrada';
            despachos.set(unidad, (despachos.get(unidad) ?? 0) + cantidad);
            resumen.despachos.set(unidad, (resumen.despachos.get(unidad) ?? 0) + cantidad);
            const clave = String(producto.idProduct || nombre.toLowerCase());
            const referencia = productos.get(clave) ?? { nombre, entregado: null, producido: null };
            referencia.entregado = (referencia.entregado ?? 0) + cantidad;
            productos.set(clave, referencia);
        }
    }

    let entradaKg = 0;
    let salidaKg = 0;
    let lotes = 0;
    let lotesOmitidos = 0;
    for (const orden of ordenes) {
        const salida = orden.producto_salida;
        const salidas = Array.isArray(salida) ? salida : [salida];
        for (const producto of salidas) {
            const cantidad = Number(producto?.cantidad);
            if (!producto?.productoId || !Number.isFinite(cantidad) || cantidad <= 0) continue;
            const clave = String(producto.productoId);
            const referencia = productos.get(clave) ?? {
                nombre: producto.productoNombre || clave, entregado: null, producido: null,
            };
            referencia.producido = (referencia.producido ?? 0) + cantidad;
            productos.set(clave, referencia);
        }
        if (String(salida?.productoId) !== '46') continue;
        const ingredientes = orden.materiales ?? [];
        const entrada = ingredientes.reduce((total, ingrediente) =>
            String(ingrediente.productoId) === '1571' ? total + Number(ingrediente.cantidad) : total, 0);
        const gramos = Number(orden.notas?.match(/Gramos sobrantes:\s*([\d.]+)g/)?.[1] ?? 0);
        const bolsas = Number(salida.cantidad);
        const peso = bolsas * 2.5 + gramos / 1000;
        if (!Number.isFinite(entrada) || entrada <= 0 || !Number.isFinite(peso) || bolsas <= 0 || peso > entrada) {
            lotesOmitidos++;
            continue;
        }
        entradaKg += entrada;
        salidaKg += peso;
        lotes++;
    }
    const mermaKg = entradaKg - salidaKg;
    return {
        pedidos: pedidos.length, despachos, ordenes: ordenes.length, lotes, lotesOmitidos,
        entradaKg, salidaKg, mermaKg, mermaPct: entradaKg > 0 ? mermaKg / entradaKg : null,
        productos: [...productos.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')),
        sedes: [...sedes].sort((a, b) => b[1].pedidos - a[1].pedidos || a[0].localeCompare(b[0], 'es')),
    };
}
