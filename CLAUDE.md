# EverestCentral — Instrucciones de Proyecto

## Traspaso del 5 de diciembre de 2026 — Cancelación de pedidos y reservas

### Flujo vigente en producción

| Rol activo | Operación |
|---|---|
| `callcenter` | Cancela pedidos en preparación y reservas pendientes o confirmadas (`recibido`) desde el Historial. |
| `admin` | Cancela pedidos en preparación desde el Historial de CallCenter. |
| `pizzeria` | Cancela pedidos en preparación de su propia sede. El módulo de reservas de Pizzerías sigue siendo de consulta. |

- En CallCenter, el botón despliega un formulario al pie del modal de detalle. La observación es obligatoria en CallCenter y Pizzerías. Se rechazan los valores vacíos o compuestos solo por espacios.
- Al confirmar desde el Historial, el detalle queda abierto y renderiza el paso **Cancelado** con una X roja. Reutiliza el formato de la hora y el estilo del paso activo. Conserva los pasos anteriores con fecha registrada. El usuario y el motivo aparecen en **Observaciones**. Los registros históricos sin fecha muestran **Hora sin registro**.
- El trigger `trg_autor_cancelacion_pedido` de `public.pedidos_callcenter` ejecuta `public.validar_y_registrar_cancelacion_pedido()`. Valida el perfil activo, el rol, la sede y el estado previo según el flujo. Escribe `cancelado_por` desde `auth.uid()`, copia `cancelado_por_nombre` del perfil y toma `ts_cancelado` del reloj de PostgreSQL. Conserva el motivo y la auditoría y evita que una confirmación tardía de impresión o preparación revierta la cancelación.
- Las migraciones `scripts/usuarios_perfiles_permisos_ddl.sql` y `scripts/pedidos_callcenter_cancelacion_ddl.sql` están aplicadas en Supabase de Drive Pizza. El registro web crea perfiles pendientes e inactivos. La aprobación y los cambios de rol, sede y estado activo se hacen directamente en Supabase. La función anterior `registrar_autor_cancelacion_pedido()`, propiedad de `supabase_admin`, quedó desvinculada del trigger. La función activa pertenece a `postgres`.

### Commits y verificación

- `f12d5d3` habilitó la cancelación en CallCenter y agregó la auditoría. `e365eca` exigió la observación. `0f92087` desplegó el stepper y el control de roles, sedes y perfiles. `620e0f1` habilitó la cancelación de pedidos para `admin` en el frontend y en el trigger.
- Se confirmó que `main` está publicado y que producción sirve `historialPedidos.js?v=cancelacion-admin`. Se verificó en Supabase que el trigger activo contiene el permiso de `admin`. Los pushes del frontend sincronizan `public/`. Las migraciones se aplican por separado.
- La prueba real fue la reserva autorizada **#43973 de Cañaveral**. Se reabrió temporalmente como confirmada y se volvió a cancelar desde CallCenter. Supabase registró el usuario autenticado, la observación y la hora del 5 de diciembre a las 12:27:36 p. m. de Colombia. La reserva quedó cancelada. Las matrices de roles, estados y sedes se probaron con datos simulados en PostgreSQL local.
- Queda por verificar una cancelación real con `pizzeria` y otra con `admin` en registros de prueba autorizados. La política general `pedidos_callcenter_all` sigue dando acceso amplio al rol PostgreSQL `authenticated`. Su reemplazo requiere verificar por separado los permisos de la tienda web, las impresoras y los demás consumidores.

## Traspaso del 4 de diciembre de 2026 — WhatsApp en producción

- El backend de Drive Pizza y Las Delicias pasó de `@whiskeysockets/baileys@7.0.0-rc14` a `baileys@7.0.1`. Producción usa Node `20.20.2`. Se actualizaron la dependencia, el lockfile y los imports de ambas marcas. Se verificó un respaldo privado de las sesiones y se conservaron los archivos y dependencias de RC14 para una eventual reversión.
- El repositorio del backend es `kailu90/EverestCentral-Backend`. El commit `d165cf0` registra la actualización de Baileys y `d2e4c4e` concilia `main` con los archivos de WhatsApp, Instagram y PBX que estaban activos en producción. Se comprobó que todos los archivos versionados del servidor coincidían con `main` y que la API respondía HTTP 200. El commit de conciliación usó `[skip ci]` porque el servidor ya ejecutaba esos archivos. La sincronización de Git no provocó otro reinicio ni notificó una recarga al frontend. Los pushes ordinarios al `main` del backend activan el workflow de producción.
- Tras actualizar, la mayoría de las líneas superó los controles de envío y recepción. Las líneas de Drive Pizza terminadas en `6057` y `1215` enviaban pero no recibían. Recrear sus sockets por separado conservó las sesiones y restableció la recepción según los registros. En la `1215` se confirmó además el envío y la recepción de texto y audio en el panel. La verificación completa de multimedia sigue pendiente.
- Baileys 7.0.1 confirma los nodos `<status>` asociados a bloqueos de recepción y cierres `Stream Errored (ack)`. La recurrencia se debe verificar por línea.
- En la prueba de las 08:21 (hora de Colombia), Acrópolis `1803`, CC Nuestro `0209` y Prado `1215` estaban en recuperación automática por la regla de 45 minutos sin tráfico. El monitor había cerrado los sockets y programado 634–643 s de espera. Reabrieron entre 08:25 y 08:28 y se confirmó una entrada por línea a las 08:39. No se corroboró el destino de los mensajes de las 08:21.
- La referencia del 20 de noviembre registró 61 primeros reintentos por cierres `428` y `503` con 2,43–3,55 s de espera programada. Entre 77 reaperturas con duración registrada, la mediana de caída fue 5,30 s. El silencio de una línea es normal y no dispara recuperación.
- El commit `1960e4b` se desplegó a producción por el workflow de `main` del backend. En Drive Pizza se retiraron el reinicio tras 45 minutos sin tráfico, la espera adicional ante `428`/`503` sin tráfico y todas las rotaciones preventivas, incluida Megamall `6057`. Esos cierres vuelven al primer reintento de unos 3 s. Se mantuvieron Baileys `7.0.1`, Node `20.20.2`, las protecciones ante fallos consecutivos y la recreación manual del socket.
- Después del despliegue, `/ping` respondió HTTP 200 y las ocho líneas de Drive Pizza reabrieron sesión entre 09:07:26 y 09:07:58. El usuario confirmó que los envíos llegaban a las sedes antes del despliegue. Tras el despliegue, el usuario probó WhatsApp y confirmó que las líneas de Drive Pizza quedaron operativas. Las Delicias `2049` estaba desconectada intencionalmente y quedó fuera del ajuste.

`AGENTS.md` reúne la arquitectura y las reglas de desarrollo actuales. Las secciones de Firestore y del impresor Firebase en este documento se conservan como referencia histórica. El flujo operativo usa Supabase y Hetzner.

## Stack
- **Frontend**: JS modular (ES modules), sin frameworks — deploy: rsync → Hetzner/Caddy → `app.everest-central.com`
- **Backend**: Node.js + Fastify + Redis en Hetzner (`api.everest-central.com`)
- **Base de datos**: Supabase self-hosted en Hetzner (`supabase.everest-central.com`)
- **Firebase**: SOLO aviso de migración en `everest-central.web.app` — no aloja frontend ni datos
- Rama activa: `main` (push dispara deploy automático vía GitHub Actions)

## Estructura de carpetas (`public/`)
```
public/
├── Api/          → firebaseConfig.js, config.js
├── Auth/         → login.js, authCheck.js, plantaAuth.js
├── CallCenter/   → callcenter-shell.html (entrada), callcenter.html/js, pedidosCallCenter.html,
│                   app.js, products.js, domicilios.js, historialPedidos.html/js
├── Estilos/      → styles.css, skeleton.css, login.css, historialPedidos.css,
│                   pedidosPizzeria.css, movimientos.css, adminProductos.css
├── Imagenes/     → assets
├── Pizzerias/    → pizzerias.html/js, pedidosPizzeria.html/js
├── Planta/       → dashboard.html/js, Inventory.html/js, inventoryService.js,
│                   products.html/js, adminProductos.html/js, movimientos.html/js,
│                   planta.config.js, sidebar.html
├── Shared/       → components.js, skeleton.js
└── index.html    → Login
scripts/          → scripts de importación (NO se despliegan)
```

## firebaseConfig.js
- Exporta `plantaDB = { db, auth }` — un solo proyecto Firebase
- Todos los JS hacen: `import { plantaDB } from '../Api/firebaseConfig.js'` y luego `const db = plantaDB.db`

## Estructura Firestore

### Globales
- `/Usuarios/{uid}` — lectura pública (login por username), escritura propia
- `/Sedes/{sedeId}` — todos leen, solo planta escribe

### Planta (doc fijo "principal")
- `/Planta/principal/Productos/{productoId}`
- `/Planta/principal/Proveedores/{provId}`
- `/Planta/principal/Movimientos/{movId}`
- `/Planta/principal/Categorias/{catId}`
- `/Planta/principal/Contadores/idPedidos`
- `/Planta/principal/PedidosPlanta/{pedidoId}`

### CallCenter (doc fijo "principal")
- `/CallCenter/principal/PedidosCallCenter/{pedidoId}`
- `/CallCenter/principal/Contadores/ultimoIdPedidos` → campo `ultimoId`
- `/CallCenter/principal/Clientes/{clienteId}` ← proyección futura

### Pizzerías
- Lee PedidosCallCenter y PedidosPlanta, crea PedidosPlanta

## Roles de usuario
| Rol | Redirección |
|---|---|
| `planta` | Planta/dashboard.html |
| `callcenter` | CallCenter/callcenter-shell.html |
| `pizzeria` | Pizzerias/pizzerias.html |
| `admin` | Planta/dashboard.html |
| `pending` / `active: false` | Bloqueado hasta aprobación |

## Documento Usuarios — campos
`uid, username, email, sede, rol, active, status, createdAt`
- No hay campo `name`, el nombre visible es `username`
- `/Usuarios/{uid}` en raíz (global, no anidado) — decisión confirmada

## Flujo de estados PedidosCallCenter
`pendiente → recibido → en preparación → despachado → entregado | cancelado`
- CallCenter: crea (pendiente)
- printer.mjs: imprime → recibido
- Pizzería: en preparación → despachado → entregado (o cancelado)
- Nadie elimina

## Datos en Firestore
- 166 productos en `/Planta/principal/Productos/`
- 7 Sedes en `/Sedes/`
- 27 Proveedores (IDs 21,23,27,28,31,32,35 con nombres genéricos pendientes)
- 12 Categorías
- Contadores inicializados

## Reglas Firestore
- Archivo: `firestore.rules` en raíz
- `firebase.json` configurado para desplegarlas
- Roles verificados con `get()` desde `/Usuarios/{uid}.rol`

## Clientes CallCenter (futuro)
- Clave única: teléfono
- Direcciones: array `{ alias, direccion, barrio, ciudad, sedeId, predeterminada }`
- `sedeId` del pedido viene de la dirección elegida

## PedidosCallCenter — campos actuales
`nPedido, nombre, telefono, direccion, sede, pago, obs, productos, total, impreso, asesor, fecha, estado, canal, domicilio`
- `asesor` = username del agente
- `productos[].obs`: observación por producto (string, opcional)
- `domicilio`: `{ barrio, valor }` o `{ tipo: 'recoger', valor: 0 }`
- `canal`: 'whatsapp' | 'ivr'
- `motivoCancelacion`: campo opcional cuando estado = 'cancelado'
- Contador: campo `ultimoIdPedidos` en `/CallCenter/principal/Contadores/ultimoIdPedidos`

## Script impresión local
- `scripts/printer.mjs` — Node.js con firebase-admin + puppeteer + pdf-to-printer
- Listener en tiempo real por sede, imprime 2 copias, actualiza estado en Firestore
- Configurar `MI_SEDE` y `NOMBRE_IMPRESORA` al inicio del archivo

## Historial de Pedidos
- `public/CallCenter/historialPedidos.html` + `historialPedidos.js`
- `public/Estilos/historialPedidos.css`
- Filtros: fecha, sede, estado — Exportar CSV — Modal de detalle
- Pendiente: mejorar diseño en próxima sesión

## Pendientes
1. Mejorar historial de pedidos (diseño y funcionalidades)
2. Actualizar nombres reales de proveedores 21, 23, 27, 28, 31, 32, 35
3. Agregar campo `idUser` en Sedes al crear usuarios de pizzerías
4. Implementar App Check con reCAPTCHA v3
