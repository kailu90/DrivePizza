/**
 * authPM.js — Verificación de acceso para Puerto Marino
 *
 * Uso en páginas hijas:
 *   import { checkAuthPM, signOutPM, ROLES_ADMIN } from './authPM.js'
 *   const usuario = await checkAuthPM()
 *   if (!usuario) { window.top.location.href = './index.html'; return }
 *
 * Retorna: { uid, email, username, sede, rol } o null si no tiene acceso.
 * Lee de public.accesos (cliente='puertomarino') + public.usuarios (username).
 */

import { supabase } from '../Api/supabaseConfig.js'

export const CLIENTE       = 'puertomarino'
export const ROLES_VALIDOS = ['pm-cc', 'pm-cc-admin', 'pm-admin', 'pm-restaurante', 'admin', 'callcenter-admin']
export const ROLES_ADMIN   = ['pm-cc-admin', 'pm-admin', 'admin', 'callcenter-admin']

export async function checkAuthPM() {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return null

    const [{ data: perfil }, { data: acceso }] = await Promise.all([
        supabase.from('usuarios').select('username').eq('id', user.id).single(),
        supabase.from('accesos').select('rol, sede, active')
            .eq('user_id', user.id).eq('cliente', CLIENTE).single()
    ])

    if (!acceso || !acceso.active || !ROLES_VALIDOS.includes(acceso.rol)) return null

    return {
        uid:      user.id,
        email:    user.email,
        username: perfil?.username || user.email,
        sede:     acceso.sede || '',
        rol:      acceso.rol,
    }
}

export async function signOutPM() {
    await supabase.auth.signOut()
}
