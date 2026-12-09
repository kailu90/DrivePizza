import { supabase } from '../Api/supabaseConfig.js'
import { MostrarBotonSelector } from '../DrivePizza/Shared/components.js'

const LOGIN_URL = '../index.html'

/**
 * Verifica acceso al módulo Financiero.
 *
 * Roles permitidos:
 *   'admin'        → sedeActiva = null  (acceso total, usa selector de sede)
 *   'admin-{sede}' → sedeActiva = sede  (fijo, solo ve su sede)
 *   'planta-admin' → sedeActiva = null  (acceso a cuadre de planta)
 *
 * @param {Function} onSuccess  Recibe { uid, username, sede, rol, sedeActiva }
 */
export function verificarAccesoFinanciero(onSuccess) {
    supabase.auth.getUser().then(async ({ data: { user }, error }) => {
        if (error || !user) { window.top.location.href = LOGIN_URL; return }

        try {
            const { data: perfil, error: perfilError } = await supabase
                .from('usuarios')
                .select('username, sede, rol')
                .eq('id', user.id)
                .single()

            if (perfilError || !perfil) { window.top.location.href = LOGIN_URL; return }

            const esAdmin       = perfil.rol === 'admin'
            const esAdminSede   = perfil.rol.startsWith('admin-')
            const esPlantaAdmin = perfil.rol === 'planta-admin'

            if (!esAdmin && !esAdminSede && !esPlantaAdmin) { window.top.location.href = LOGIN_URL; return }

            const sedeActiva = esAdminSede ? perfil.rol.replace('admin-', '') : null

            if (esAdmin) MostrarBotonSelector()

            onSuccess({
                uid:         user.id,
                username:    perfil.username,
                sede:        perfil.sede,
                rol:         perfil.rol,
                sedeActiva,
            })
        } catch (err) {
            console.error('financieroAuth — error verificando acceso:', err)
            window.top.location.href = LOGIN_URL
        }
    })
}
