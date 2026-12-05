export const ROLES_FIDELIZACION_ADMIN = ['admin', 'callcenter-admin'];

export function puedeAccederFidelizacion(perfil) {
    return perfil?.active === true && perfil.rol === 'admin';
}
