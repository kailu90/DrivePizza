import { supabase } from '../Api/supabaseConfig.js';
import { ROLES_FIDELIZACION, ROLES_FIDELIZACION_ADMIN } from './fidelizacionAcceso.js';

// Mostrar las tarjetas que corresponden al perfil.
(async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const { data } = await supabase
        .from('usuarios')
        .select('rol, active')
        .eq('id', user.id)
        .single();
    if (data && ROLES_FIDELIZACION_ADMIN.includes(data.rol)) {
        document.getElementById('btn_admin_barrios').style.display = '';
        document.getElementById('btn_metricas').style.display = '';
    }
    if (data?.active && ROLES_FIDELIZACION.includes(data.rol)) {
        document.getElementById('btn_fidelizacion').style.display = '';
    }
})();

// El home nunca muestra el panel WA
if (window.parent !== window) {
    window.parent.postMessage({ type: 'wa-visible', show: false }, '*');
}

function navTo(href) {
    window.location.href = href;
}

document.getElementById('btn_pedidos_sedes').addEventListener('click', () => navTo('./pedidosCallCenter.html'));
document.getElementById('btn_historial').addEventListener('click', () => window.parent.postMessage({ type: 'nav-switch', page: 'historial' }, '*'));
document.getElementById('btn_reporte_asesores').addEventListener('click', () => navTo('./reporteAsesores.html'));
const _btnReservas = document.getElementById('btn_reservas');
_btnReservas.addEventListener('click', () => window.parent.postMessage({ type: 'nav-switch', page: 'historial', params: { tipo: 'reserva' } }, '*'));

// Ocultar reservas en Cartago
if ((localStorage.getItem('cc_ciudad') || '').toLowerCase() === 'cartago') {
    _btnReservas.style.display = 'none';
}

const _btnTaller = document.getElementById('btn_reserva_pizzeritos');
_btnTaller.addEventListener('click', () => window.parent.postMessage({ type: 'nav-switch', page: 'historial', params: { tipo: 'reserva_pizzeritos' } }, '*'));
if ((localStorage.getItem('cc_ciudad') || '').toLowerCase() === 'cartago') {
    _btnTaller.style.display = 'none';
}
document.getElementById('btn_pbx').addEventListener('click', () => navTo('./pbx.html'));
document.getElementById('btn_clientes').addEventListener('click', () => navTo('./clientesCall.html'));
document.getElementById('btn_fidelizacion').addEventListener('click', () => navTo('./fidelizacion.html'));
document.getElementById('btn_admin_barrios').addEventListener('click', () => navTo('./adminBarrios.html'));
document.getElementById('btn_metricas').addEventListener('click', () => navTo('./metricasCC.html'));
