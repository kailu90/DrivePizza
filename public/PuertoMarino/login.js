import { supabase }               from '../Api/supabaseConfig.js'  // public schema: auth + accesos + usuarios
import { supabase as supabasePM } from './supabaseConfig.js'           // puertomarino schema: sedes
import { mostrarSkeleton, ocultarSkeleton } from '../Shared/skeleton.js'
import { mostrarOverlay, ocultarOverlay, setOverlayLogo } from '../Shared/overlay.js'

setOverlayLogo(new URL('./Imagenes/favicon.jpeg', import.meta.url).href)

mostrarSkeleton('login')

const loginForm    = document.getElementById('login_form')
const errorMessage = document.getElementById('login_error')

// ── Login ─────────────────────────────────────────────────────────────────────
loginForm.addEventListener('submit', async (e) => {
    e.preventDefault()
    const usernameValue = document.getElementById('login_user').value.trim().toLowerCase().replace(/\s+/g, '')
    const password      = document.getElementById('login_password').value
    if (!usernameValue || !password) { displayError('El usuario y la contraseña no pueden estar vacíos.'); return }

    mostrarOverlay('Iniciando sesión...')
    try {
        let emailForAuth = usernameValue
        if (!usernameValue.includes('@')) {
            const { data: rows, error } = await supabase
                .from('usuarios').select('email').eq('username', usernameValue).limit(1)
            if (error || !rows?.length) { ocultarOverlay(); displayError('El nombre de usuario no existe.'); return }
            emailForAuth = rows[0].email
        }

        const { data: authData, error: authError } = await supabase.auth.signInWithPassword({ email: emailForAuth, password })
        if (authError) throw authError

        const { data: acceso } = await supabase.from('accesos')
            .select('rol, active').eq('user_id', authData.user.id).eq('cliente', 'puertomarino').single()

        if (!acceso)        { await supabase.auth.signOut(); ocultarOverlay(); displayError('No tienes acceso a Puerto Marino.'); return }
        if (!acceso.active) { await supabase.auth.signOut(); ocultarOverlay(); displayError('Tu cuenta está pendiente de aprobación.'); return }

        const REDIRECT_ROL = {
            'pm-cc':           'shell.html',
            'pm-cc-admin':     'shell.html',
            'pm-admin':        'shell.html',
            'admin':           'shell.html',
            'callcenter-admin':'shell.html',
            'pm-restaurante':  'pedidosCallCenter.html',
        }
        window.location.href = REDIRECT_ROL[acceso.rol] ?? 'shell.html'
    } catch (err) {
        ocultarOverlay()
        const msg = err.message?.includes('Invalid')   ? 'Usuario o contraseña incorrectos.'
            :       err.message?.includes('many')      ? 'Acceso bloqueado temporalmente. Intenta en unos minutos.'
            :       err.message?.includes('confirmed') ? 'Cuenta pendiente de activación, contacta al administrador.'
            :       'Usuario o contraseña incorrectos.'
        displayError(msg)
    }
})

// Toggle contraseña
document.getElementById('btn-toggle-pass')?.addEventListener('click', () => {
    const input   = document.getElementById('login_password')
    const iconOn  = document.getElementById('icon-eye')
    const iconOff = document.getElementById('icon-eye-off')
    const visible = input.type === 'text'
    input.type            = visible ? 'password' : 'text'
    iconOn.style.display  = visible ? '' : 'none'
    iconOff.style.display = visible ? 'none' : ''
})

// ── Registro ──────────────────────────────────────────────────────────────────
const btnCreateAccount     = document.getElementById('btn_create_account')
const registrationModal    = document.getElementById('registration_modal')
const closeRegistrationBtn = document.querySelector('.close_registration_modal_btn')
const confirmationModal    = document.getElementById('confirmation_modal')

if (btnCreateAccount)     btnCreateAccount.addEventListener('click', () => registrationModal.classList.add('active'))
if (closeRegistrationBtn) closeRegistrationBtn.addEventListener('click', () => registrationModal.classList.remove('active'))

// Cargar sedes de Puerto Marino al abrir el modal
let _sedesLoaded = false
if (btnCreateAccount) btnCreateAccount.addEventListener('click', async () => {
    if (_sedesLoaded) return
    _sedesLoaded = true
    const { data: sedes } = await supabasePM.from('sedes').select('id, name').order('name')
    const sel = document.getElementById('reg_sede')
    if (!sel || !sedes?.length) return
    sedes.forEach(s => {
        const o = document.createElement('option')
        o.value       = s.name.toLowerCase()
        o.textContent = s.name
        sel.appendChild(o)
    })
})

document.getElementById('register_form')?.addEventListener('submit', async (e) => {
    e.preventDefault()
    const username = document.getElementById('reg_user').value.trim().toLowerCase().replace(/\s+/g, '')
    const email    = document.getElementById('reg_email').value.trim().toLowerCase()
    const sede     = document.getElementById('reg_sede').value
    const pass     = document.getElementById('reg_pass').value
    const confirm  = document.getElementById('reg_confirm_pass').value
    const errEl    = document.getElementById('reg_error')

    if (pass !== confirm) { errEl.textContent = 'Las contraseñas no coinciden.'; errEl.style.display = 'block'; return }
    if (pass.length < 6)  { errEl.textContent = 'La contraseña debe tener al menos 6 caracteres.'; errEl.style.display = 'block'; return }

    mostrarOverlay('Creando cuenta...')
    try {
        const { data: authData, error: authError } = await supabase.auth.signUp({ email, password: pass })
        if (authError) throw authError

        // Crear perfil en public.usuarios si no existe (puede ser usuario de DrivePizza)
        await supabase.from('usuarios').upsert(
            { id: authData.user.id, username, email, sede: null, rol: 'pm-cc', active: false, status: 'pending' },
            { onConflict: 'id', ignoreDuplicates: true }
        )

        // Crear acceso a Puerto Marino
        const { error: accesoError } = await supabase.from('accesos').insert({
            user_id: authData.user.id,
            cliente: 'puertomarino',
            rol:     'pm-cc',
            sede:    sede || null,
            active:  false,
        })
        if (accesoError) throw accesoError

        await supabase.auth.signOut()
        ocultarOverlay()
        registrationModal.classList.remove('active')
        confirmationModal.classList.add('active')
    } catch (err) {
        ocultarOverlay()
        const msg = err.message?.includes('already')  ? 'Ese correo ya está registrado.'
            :       err.message?.includes('valid')    ? 'Ingresa un correo válido.'
            :       'No se pudo crear la cuenta. Intenta de nuevo.'
        errEl.textContent   = msg
        errEl.style.display = 'block'
    }
})

document.getElementById('btn_close_confirmation')?.addEventListener('click', () => {
    confirmationModal.classList.remove('active')
})

// ── Olvidé contraseña ─────────────────────────────────────────────────────────
const btnForgotPass           = document.getElementById('btn_forgot_pass')
const forgotModal             = document.getElementById('forgot_modal')
const closeForgotBtn          = document.querySelector('.close_forgot_modal_btn')
const confirmationForgotModal = document.getElementById('confirmation_forgot_modal')

if (btnForgotPass)  btnForgotPass.addEventListener('click', () => forgotModal.classList.add('active'))
if (closeForgotBtn) closeForgotBtn.addEventListener('click', () => forgotModal.classList.remove('active'))

document.getElementById('forgot_form')?.addEventListener('submit', async (e) => {
    e.preventDefault()
    const email = document.getElementById('forgot_email').value.trim().toLowerCase()
    const errEl = document.getElementById('forgot_error')
    mostrarOverlay('Enviando enlace...')
    try {
        const redirectTo = location.origin + location.pathname.replace(/[^/]*$/, 'index.html')
        await supabase.auth.resetPasswordForEmail(email, { redirectTo })
        ocultarOverlay()
        forgotModal.classList.remove('active')
        confirmationForgotModal.classList.add('active')
    } catch {
        ocultarOverlay()
        errEl.textContent   = 'No se pudo enviar el enlace. Intenta de nuevo.'
        errEl.style.display = 'block'
    }
})

document.getElementById('btn_close_confirmation_forgot')?.addEventListener('click', () => {
    confirmationForgotModal.classList.remove('active')
})

// ── Reset de contraseña (desde enlace de correo) ──────────────────────────────
supabase.auth.onAuthStateChange(async (event) => {
    if (event === 'PASSWORD_RECOVERY') {
        document.getElementById('reset_modal')?.classList.add('active')
    }
})

document.getElementById('reset_form')?.addEventListener('submit', async (e) => {
    e.preventDefault()
    const pass    = document.getElementById('reset_pass').value
    const confirm = document.getElementById('reset_confirm_pass').value
    const errEl   = document.getElementById('reset_error')
    if (pass !== confirm) { errEl.textContent = 'Las contraseñas no coinciden.'; errEl.style.display = 'block'; return }
    mostrarOverlay('Guardando contraseña...')
    const { error } = await supabase.auth.updateUser({ password: pass })
    ocultarOverlay()
    if (error) { errEl.textContent = 'No se pudo actualizar la contraseña.'; errEl.style.display = 'block'; return }
    document.getElementById('reset_modal')?.classList.remove('active')
    document.getElementById('confirmation_reset_modal')?.classList.add('active')
})

document.getElementById('btn_cancel_reset')?.addEventListener('click', () => {
    document.getElementById('reset_modal')?.classList.remove('active')
})
document.getElementById('btn_close_confirmation_reset')?.addEventListener('click', async () => {
    await supabase.auth.signOut()
    document.getElementById('confirmation_reset_modal')?.classList.remove('active')
})

function displayError(msg) {
    errorMessage.textContent = msg
}

window.addEventListener('load', () => {
    document.body.classList.add('loaded')
    ocultarSkeleton('contenido-principal')
})
