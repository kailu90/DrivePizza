import { supabase } from '../Api/supabaseConfig.js';

export const ROLES_DESCUENTOS = ['admin', 'planta-admin'];
export const formatoDescuento = new Intl.NumberFormat('es-CO', { style: 'percent', maximumFractionDigits: 2 });

export async function cargarCatalogoDescuentos({ incluirInactivos = false } = {}) {
    const descuentos = [];
    const pagina = 500;
    for (let inicio = 0; ; inicio += pagina) {
        const consulta = supabase.from('descuentos_planta').select('id, nombre, porcentaje, descripcion, activo');
        if (!incluirInactivos) consulta.eq('activo', true);
        const { data, error } = await consulta.order('id').range(inicio, inicio + pagina - 1);
        if (error) throw error;
        descuentos.push(...data);
        if (data.length < pagina) break;
    }
    return descuentos.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}
