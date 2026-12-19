
//******DEFINICIÓN DE PRECIOS POR CLASES**//
const preciosPizzas = {
    superEstofada: { "Porción": 18500, "Pequeña": 58000, "Mediana": 69000, "Grande": 102000, "Jumbo": 140000 },
    estofada:      { "Porción": 17000, "Pequeña": 51000, "Mediana": 64000, "Grande": 92000, "Jumbo": 115000 },
    especial:      { "Porción": 18500, "Pequeña": 58000, "Mediana": 69000, "Grande": 102000, "Jumbo": 140000 },
    especialSinPorcion: { "Pequeña": 58000, "Mediana": 69000, "Grande": 102000, "Jumbo": 140000 },
    clasica:       { "Porción": 15000, "Pequeña": 37000, "Mediana": 49000, "Grande": 72000, "Jumbo": 93000 },
    tipica:        { "Porción": 17000, "Pequeña": 51000, "Mediana": 64000, "Grande": 92000, "Jumbo": 115000 },
    majestuosaPequeña: { "Pequeña": 58000 },
    premium:       { "Pizzeta": 24000 },
    majestuosaPizzeta:    { "Pizzeta": 26000 },
    pecatriz:             { "Pizzeta": 26000, "Pequeña": 58000 }
};
const preciosPastas = {
    spaguettiSencillo:     { "pollo": 32000 , "carne": 32000 , "champiñones": 32000},
    spaguettiMixto:        { "pollo/champiñon": 32000 , "pollo/carne": 32000 , "carne/champiñones": 32000 },
    spaguettiRemix:        { "Unidad": 32000 },
    macaroniSencillo:      { "pollo": 32000 , "carne": 32000 , "champiñones": 32000},
    macaroniMixto:         { "pollo/champiñon": 32000 , "pollo/carne": 32000 , "carne/champiñones": 32000 },
    macaroniRemix:         { "Unidad": 32000 },
    fetuccine:     { "Unidad": 32000 },
    fetuccineSencillo:     { "pollo": 32000 , "carne": 32000 , "champiñones": 32000},
    fetuccineMixto:        { "pollo/champiñon": 32000 , "pollo/carne": 32000 , "carne/champiñones": 32000 },
    fetuccineRemix:        { "Unidad": 32000 },
    carbonara:     { "Unidad": 33000 },
    alfredo:       { "Unidad": 32000 },
    pestoCamaron:  { "Unidad": 34000 },
    matriziana:    { "Unidad": 31000 },
    marinera:      { "Unidad": 41000 },
};
const preciosLasañas = {
    lasañaSencilla:        { "pollo": 29000 , "carne": 29000 , "champiñones": 29000},
    lasañaMixta:        { "pollo/champiñon": 29000 , "pollo/carne": 29000 , "carne/champiñones": 29000 },
    lasañaRemix:        { "Unidad": 29000 },
    lasañaVegetariana:  { "Unidad": 29000 },
    lasañaDrive:   { "Unidad": 34000 },
};
const preciosCalzones = {
    calzoneClasico: { "pequeño": 33000, "Grande": 54000 },
    calzoneEspecial: { "pequeño": 37000, "Grande": 59000 }
};
const preciosStromboli = {
    stromboliClasico:   { "unidad": 23000 },
    stromboliEspecial: { "unidad": 26000 }
};
const preciosHamburguesas = {
    hamburguesaClasica: { "Unidad": 28000 },
    hamburguesaPollo: { "Unidad": 28000 },
    hamburguesaMixta: { "Unidad": 32000 },
    hamburguesaDobleCarne: { "Unidad": 39000 },
    hamburguesaEstofada: { "Res": 32000, "Pollo": 32000, "Mixta": 41000, "Doble Carne": 40000 },
    hamburguesaCartago:  { "Unidad": 32000 },
    hamburguesaLaPropia: { "Unidad": 32000 }
};
const preciosEnsaladas = {
    ensaladaDrive:      { "Unidad": 33000 },
    ensaladaMiCuate:    { "Unidad": 33000 },
    ensaladaPremium:    { "Unidad": 33000 },
    ensaladaCesar:      { "Unidad": 33000 },
    ensaladaBalsámica:  { "Unidad": 33000 }
};
const preciosSandwiches = {
    sandwicheJamon:     { "Unidad": 23000 },
    sandwichePollo:     { "Unidad": 28000 },
    sandwicheAtun:      { "Unidad": 30000 }
};
const preciosMaicitos = {
    maicitosGratinados: { "Unidad": 24000 },
};
const preciosAdiciones = {
    // "Plato" = tamanoRaw para Pastas, Lasañas y Ensaladas (separado de "Porción" de pizzas)
    basicas:    { "Porción": 3000, "Plato": 3000, "Pequeña": 10000, "Mediana": 12000, "Grande": 14000, "Jumbo": 16000, "Unidad": 3000, "Pizzeta": 3000, "Hamburguesa": 3000 },
    intermedia: { "Porción": 4000, "Plato": 4000, "Pequeña": 13000, "Mediana": 15000, "Grande": 18000, "Jumbo": 20000, "Unidad": 4000, "Pizzeta": 4000, "Hamburguesa": 4000 },
    superior:   { "Porción": 5000, "Plato": 5000, "Pequeña": 15000, "Mediana": 17000, "Grande": 20000, "Jumbo": 22000, "Unidad": 5000, "Pizzeta": 5000, "Hamburguesa": 5000 },
    gourmet:    { "Porción": 10000, "Plato": 10000, "Pequeña": 20000, "Mediana": 24000, "Grande": 32000, "Jumbo": 40000, "Unidad": 10000, "Pizzeta": 10000, "Hamburguesa": 10000 },
    salsas:     { "Salsa Drive": 4000, "Salsa Cuate": 4000, "Salsa Napolitana": 4000, "Salsa de la casa": 4000 },
    hamburguesa: { "Hamburguesa": 8000 },
    salsaPiña:  { "unidad": 2000 }
};
const preciosBebidas = {

    // Refrescos   
    gaseosa250ml:       { "Pepsi": 4000, "Colombiana": 4000, "Manzana": 4000, "Piña": 4000, "Kola": 4000, "Uva": 4000, "7 up": 4000, "naranja": 4000 },
    gaseosa400ml:       { "Pepsi": 7000, "Colombiana": 7000, "Manzana": 7000, "Piña": 7000, "Kola": 7000, "Uva": 7000 , "7 up": 7000 , "naranja": 7000 },
    gaseosa1500ml:      { "Pepsi": 12000, "Colombiana": 12000, "Manzana": 12000, "Piña": 12000, "Kola": 12000, "Uva": 12000 , "7 up": 12000 , "naranja": 12000 },
    jugoHit500ml:       { "Tropical": 7000, "Mora": 7000, "Naranja/Piña": 7000, "Mango": 7000 },
    agua:               { "Sin gas": 6000 , "Con gas": 6000 },
    bretaña:            { "300 ml": 4000 , "1.5 lts": 9000 },

    // Jugos Naturales
    jugoEnAgua:         { "Mango": 10000 , "Fresa": 10000 , "Mora": 10000 , "Mandarina": 10000 , "naranja": 10000 , "lulo": 10000 , "Guanabana": 10000 , "Maracuyá": 10000 },
    jugoEnLeche:        { "Mango": 12000 , "Fresa": 12000 , "Mora": 12000  , "Mandarina": 12000 , "naranja": 12000 , "lulo": 12000 , "Guanabana": 12000 , "Maracuyá": 12000 },
    granizada:          { "Limon": 10000 , "Naranja": 10000  , "Mora": 10000 , "lulo": 10000 , "Guanabana": 10000 , "mandarina": 10000 },
    granizadaEspecial:  { "MaracuMango": 12000 , "Maracuyá": 12000 , "Frutos Rojos": 12000 , "Fresa": 12000  , "Frutos Blancos": 12000 , "Frutos Amarillos": 12000 },

    // Limonadas
    limonada:    { "Natural": 10000 , "Cerezada": 12000 , "Coco": 14000 , "Hierbabuena": 11000 , "frutos Rojos": 14000 },   

    // Sodas
    sodas:    { "Frutos Rojos": 14000 , "Frutos Amarillos": 14000 , "Lychee": 14000 , "Tamarindo": 14000 },   
    
    // Cervezas
    cervezaNacional:    { "Club Colombia": 10000 , "Heineken": 10000 , "Sol": 10000 },
    cerveza3Cordilleras:{ "unidad": 12000 },
    vasoMichelado:      { "Unidad": 2200 },   

    // Otros
    MrTea:      { "Limon": 7000, "Durazno": 7000  },
    H2OH:       { "Limon": 7000, "Maracuyá": 7000 , "Limonata": 7000  },
    HatsuSoda:  { "Rojo": 9000, "Blanco": 9000, "Negro": 9000 , "Rosado": 9000 , "Verde": 9000 },
    Hatsu:      { "Rojo": 12000, "Blanco": 12000, "Negro": 12000 , "Rosado": 12000 , "Verde": 12000 , "lila": 12000 , "Amarillo": 12000 , "Fucsia": 12000 , "Azul": 12000}
};
const preciosEntradas = {
    panDeAjo:    { "Unidad": 3500 },
    panDulces:   { "Unidad": 3500 },
    papasFrancesa:   { "Unidad": 9000 },
    salsaTartara:   { "Unidad": 1000 },
    piñaCalada:   { "Unidad": 2000 },
    salsaDrive:     { "Unidad": 4000 },
    salsaMiCuate:   { "Unidad": 4000 },
    salsaNapolitana:{ "Unidad": 4000 }
};
const preciosAdicionesCartago = {
    basicas:        { ...preciosAdiciones.basicas,    "Pizzeta": 4000, "Plato": 5000 },
    intermediaBaja: { ...preciosAdiciones.intermedia, "Pizzeta": 5000, "Plato": 6000 },  // Jamón, Maíz, Champiñón
    intermediaAlta: { ...preciosAdiciones.intermedia, "Pizzeta": 5000, "Plato": 8000 },  // Ranchera, Piña, Salami
    superior:       { ...preciosAdiciones.superior,   "Pizzeta": 6000, "Plato": 8000 },  // Tocineta, Queso, Pollo, Carne, Chorizo
    superiorPlato5: { ...preciosAdiciones.superior,   "Pizzeta": 6000, "Plato": 5000 },  // Aguacate, Pepperoni
    gourmet:        { ...preciosAdiciones.gourmet,    "Pizzeta": 7000, "Plato": 12000 },
};
// ── Precios Cartago — iguales a BGA desde 2026-12-17 (estructura mantenida por diferenciadores de ciudad) ──
const preciosPizzasCartago = {
    superEstofada:      { "Porción": 18500, "Pequeña": 58000, "Mediana": 69000, "Grande": 102000, "Jumbo": 140000 },
    estofada:           { "Porción": 17000, "Pequeña": 51000, "Mediana": 64000, "Grande": 92000,  "Jumbo": 115000 },
    especial:           { "Porción": 18500, "Pequeña": 58000, "Mediana": 69000, "Grande": 102000, "Jumbo": 140000 },
    especialSinPorcion: { "Pequeña": 58000, "Mediana": 69000, "Grande": 102000, "Jumbo": 140000 },
    clasica:            { "Porción": 15000, "Pequeña": 37000, "Mediana": 49000, "Grande": 72000,  "Jumbo": 93000  },
    tipica:             { "Porción": 17000, "Pequeña": 51000, "Mediana": 64000, "Grande": 92000,  "Jumbo": 115000 },
    premium:            { "Pizzeta": 24000 },
    majestuosaPizzeta:  { "Pizzeta": 26000 },
};
const preciosPastasCartago = {
    spaguettiSencillo:  { "pollo": 32000, "carne": 32000, "champiñones": 32000 },
    spaguettiMixto:     { "pollo/champiñon": 32000, "pollo/carne": 32000, "carne/champiñones": 32000 },
    spaguettiRemix:     { "Unidad": 32000 },
    macaroniSencillo:   { "pollo": 32000, "carne": 32000, "champiñones": 32000 },
    macaroniMixto:      { "pollo/champiñon": 32000, "pollo/carne": 32000, "carne/champiñones": 32000 },
    macaroniRemix:      { "Unidad": 32000 },
    fetuccineSencillo:  { "pollo": 32000, "carne": 32000, "champiñones": 32000 },
    fetuccineMixto:     { "pollo/champiñon": 32000, "pollo/carne": 32000, "carne/champiñones": 32000 },
    fetuccineRemix:     { "Unidad": 32000 },
    carbonara:          { "Unidad": 33000 },
    alfredo:            { "Unidad": 32000 },
    pestoCamaron:       { "Unidad": 34000 },
    matriziana:         { "Unidad": 31000 },
    marinera:           { "Unidad": 41000 },
};
const preciosLasañasCartago = {
    lasañaSencilla:    { "pollo": 29000, "carne": 29000, "champiñones": 29000 },
    lasañaMixta:       { "pollo/champiñon": 29000, "pollo/carne": 29000, "carne/champiñones": 29000 },
    lasañaRemix:       { "Unidad": 29000 },
    lasañaVegetariana: { "Unidad": 29000 },
    lasañaDrive:       { "Unidad": 34000 },
};
const preciosCalzonesCartago = {
    calzoneClasico:  { "pequeño": 33000, "Grande": 54000 },
    calzoneEspecial: { "pequeño": 37000, "Grande": 59000 },
};
const preciosStrombolicartago = {
    stromboliClasico:  { "unidad": 23000 },
    stromboliEspecial: { "unidad": 26000 },
};
const preciosHamburguesasCartago = {
    hamburguesaClasica:    { "Unidad": 28000 },
    hamburguesaPollo:      { "Unidad": 28000 },
    hamburguesaDobleCarne: { "Unidad": 39000 },
    hamburguesaEstofada:   { "Res": 32000, "Pollo": 32000, "Mixta": 41000, "Doble Carne": 44000 },
};
const preciosSandwichesCartago = {
    sandwicheJamon: { "Unidad": 23000 },
    sandwichePollo: { "Unidad": 28000 },
    sandwicheAtun:  { "Unidad": 30000 },
};
const preciosEnsaladasCartago = { "Unidad": 33000 };
const preciosMaicitosCartago   = { "Unidad": 24000 };

const preciosBordes= {
    "Pequeña": 14000, 
    "Mediana": 18000, 
    "Grande": 21000, 
    "Jumbo": 24000 
};




//*CATALOGO DE VARIEDADES VINCULADO A SU CLASE****//
const menuData = {
//*******Variedades entradas***********/
    "Entradas/Adición" : [
        { nombre: "Entrada de 7 Panes de Ajo", opciones: preciosEntradas.panDeAjo , descripcion: "7 deliciosos panes de ajo."},
        { nombre: "Entrada de 7 Panes Dulces", opciones: preciosEntradas.panDulces , descripcion: "7 deliciosos panes dulces."},
        { nombre: "Papas a la francesa", opciones: preciosEntradas.papasFrancesa , descripcion: "Porción de papas a la francesa.", noNuestro: true },
        { nombre: "Salsa tártara", opciones: preciosEntradas.salsaTartara , descripcion: "Sobre de salsa tártara adicional."},
        { nombre: "Salsa Drive", opciones: preciosEntradas.salsaDrive, descripcion: "Copa de 1.5 Oz de salsa Drive." },
        { nombre: "Salsa Mi Cuate", opciones: preciosEntradas.salsaMiCuate, descripcion: "Copa de 1.5 Oz de salsa Mi Cuate." },
        { nombre: "Salsa Napolitana", opciones: preciosEntradas.salsaNapolitana, descripcion: "Copa de 1.5 Oz de salsa Napolitana." },
        { nombre: "Piña Calada", opciones: preciosEntradas.piñaCalada , descripcion: "Copa de 1.5 Onzas de piña calada."},
    ],
//*******Variedades Pastas***********/    
    "Pastas": [
        { nombre: "Pasta Carbonara", opciones: preciosPastas.carbonara, opcionesCiudad: { cartago: preciosPastasCartago.carbonara }, descripcion: "Spaguetti en salsa carbonara con tocineta."},
        { nombre: "Pasta Alfredo", opciones: preciosPastas.alfredo , opcionesCiudad: { cartago: preciosPastasCartago.alfredo }, descripcion: "Salsa alfredo y pollo." },
        { nombre: "Pasta Pesto Camaron", opciones: preciosPastas.pestoCamaron , opcionesCiudad: { cartago: preciosPastasCartago.pestoCamaron }, descripcion: "Salsa pesto, camarones, tomates cherry y queso parmesano."  },
        { nombre: "Pasta Matriziana", opciones: preciosPastas.matriziana, opcionesCiudad: { cartago: preciosPastasCartago.matriziana }, descripcion: "Salsa napolitana, tocineta, tomate en julianas, pimienta roja y queso parmesano." },
        { nombre: "Pasta Marinera", opciones: preciosPastas.marinera, opcionesCiudad: { cartago: preciosPastasCartago.marinera }, descripcion: "Pulpo, anillos de calamar y camarones en salsa aurora o salsa blanca y queso parmesano.", noNuestro: true, variantes: ["Salsa Blanca", "Salsa Napolitana"] },
        { nombre: "Pasta Spaguetti Sencillo", opciones: preciosPastas.spaguettiSencillo , opcionesCiudad: { cartago: preciosPastasCartago.spaguettiSencillo }, descripcion: "1 proteina (Carne,Pollo o champiñones) preparado con salsa napolitana y queso gratinado." },
        { nombre: "Pasta Spaguetti Mixto", opciones: preciosPastas.spaguettiMixto , opcionesCiudad: { cartago: preciosPastasCartago.spaguettiMixto }, descripcion: "2 proteina (Carne,Pollo o champiñones) preparado con salsa napolitana y queso gratinado."  },
        { nombre: "Pasta Spaguetti Remix", opciones: preciosPastas.spaguettiRemix , opcionesCiudad: { cartago: preciosPastasCartago.spaguettiRemix }, descripcion: "3 proteina (Carne,Pollo o champiñones) preparado con salsa napolitana y queso gratinado."  },
        { nombre: "Macaroni Sencillo", opciones: preciosPastas.macaroniSencillo , opcionesCiudad: { cartago: preciosPastasCartago.macaroniSencillo }, descripcion: "1 proteina (Carne,Pollo o champiñones) preparado con salsa napolitana y queso gratinado." },
        { nombre: "Macaroni Mixto", opciones: preciosPastas.macaroniMixto , opcionesCiudad: { cartago: preciosPastasCartago.macaroniMixto }, descripcion: "2 proteina (Carne,Pollo o champiñones) preparado con salsa napolitana y queso gratinado."  },
        { nombre: "Macaroni Remix", opciones: preciosPastas.macaroniRemix , opcionesCiudad: { cartago: preciosPastasCartago.macaroniRemix }, descripcion: "3 proteina (Carne,Pollo o champiñones) preparado con salsa napolitana y queso gratinado."  },
        { nombre: "Fetuccine sencillo", opciones: preciosPastas.fetuccineSencillo,  opcionesCiudad: { cartago: preciosPastasCartago.fetuccineSencillo }, descripcion: "1 proteina (Carne,Pollo o champiñones) preparado con salsa napolitana y queso gratinado." },
        { nombre: "Fetuccine mixto", opciones: preciosPastas.fetuccineMixto,  opcionesCiudad: { cartago: preciosPastasCartago.fetuccineMixto }, descripcion: "2 proteina (Carne,Pollo o champiñones) preparado con salsa napolitana y queso gratinado."  },
        { nombre: "Fetuccine remix", opciones: preciosPastas.fetuccineRemix,  opcionesCiudad: { cartago: preciosPastasCartago.fetuccineRemix }, descripcion: "3 proteina (Carne,Pollo o champiñones) preparado con salsa napolitana y queso gratinado."  },
    ],
//*******Variedades Lasañas**********/  
    "Lasañas": [
        { nombre: "Lasaña Sencilla", opciones: preciosLasañas.lasañaSencilla , opcionesCiudad: { cartago: preciosLasañasCartago.lasañaSencilla }, descripcion: "1 proteina (Carne,Pollo o champiñones) preparado con salsa napolitana y queso gratinado." },
        { nombre: "Lasaña Mixta", opciones: preciosLasañas.lasañaMixta , opcionesCiudad: { cartago: preciosLasañasCartago.lasañaMixta }, descripcion: "2 proteina (Carne,Pollo o champiñones) preparado con salsa napolitana y queso gratinado."  },
        { nombre: "Lasaña Remix", opciones: preciosLasañas.lasañaRemix , opcionesCiudad: { cartago: preciosLasañasCartago.lasañaRemix }, descripcion: "3 proteina (Carne,Pollo o champiñones) preparado con salsa napolitana y queso gratinado."  },
        { nombre: "Lasaña Vegetariana", opciones: preciosLasañas.lasañaVegetariana , opcionesCiudad: { cartago: preciosLasañasCartago.lasañaVegetariana }, descripcion: "Cebolla, tomate, pimentón asado, aceitunas, champiñones y salsa napolitana."  },
        { nombre: "Lasaña Drive", opciones: preciosLasañas.lasañaDrive , opcionesCiudad: { cartago: preciosLasañasCartago.lasañaDrive }, descripcion: "Pollo, maíz, tocineta,  y salsa de la casa."  }
    ],
//*****Variedades de los sabores de las pizzas********/
    "Pizzas Super Estofadas": [
        { nombre: "Super Estofada de Carnes", opciones: preciosPizzas.superEstofada, opcionesCiudad: { cartago: preciosPizzasCartago.superEstofada }, esEstofada: true, descripcion: "Doble porción de queso mozarella, queso crema, jamón, cabano, salami y pollo.", descripcionCiudad: { cartago: "Doble porción de queso mozarella, queso crema, jamón, ranchera, salami y pollo." } },
        { nombre: "Super Estofada Hawaiana", opciones: preciosPizzas.superEstofada, opcionesCiudad: { cartago: preciosPizzasCartago.superEstofada }, esEstofada: true, descripcion: "Doble porción de queso mozarella, queso crema, jamón y piña." },
    ],
    "Pizzas Estofadas": [
        { nombre: "Estofada de Carnes", opciones: preciosPizzas.estofada, opcionesCiudad: { cartago: preciosPizzasCartago.estofada }, esEstofada: true, descripcion: "Queso mozarella, jamón, cabano, salami, pollo, champiñon y salsa napolitana." },
        { nombre: "Estofada Hawaiana", opciones: preciosPizzas.estofada, opcionesCiudad: { cartago: preciosPizzasCartago.estofada }, esEstofada: true, descripcion: "Queso mozarella. jamón, piña y salsa napolitana." },
        { nombre: "Estofada Suprema", opciones: preciosPizzas.estofada, opcionesCiudad: { cartago: preciosPizzasCartago.estofada }, esEstofada: true, descripcion: "Queso mozarella, jamón, cabano, salami, cebolla, pimentón asado, queso y salsa napolitana." },
        { nombre: "Estofada Triple Queso", opciones: preciosPizzas.estofada, opcionesCiudad: { cartago: preciosPizzasCartago.estofada }, esEstofada: true, descripcion: "Triple porción de queso mozarella." }
    ],
    "Pizzas Especiales": [
        { nombre: "Drive", opciones: preciosPizzas.especial , opcionesCiudad: { cartago: preciosPizzasCartago.especial }, descripcion: "Queso mozzarella, pollo, champiñones, maíz tierno y maduro."},
        { nombre: "Criolla", opciones: preciosPizzas.especial , opcionesCiudad: { cartago: preciosPizzasCartago.especial }, descripcion: "Carne deshilachada, tocineta y maiz tierno."},
        { nombre: "Mexicana", opciones: preciosPizzas.especial , opcionesCiudad: { cartago: preciosPizzasCartago.especial }, descripcion: "Carne a la bolognesa, jamón, tomate, cilantro, jalapeño y tostacos." },
        { nombre: "Hawaiana Chic", opciones: preciosPizzas.especial , opcionesCiudad: { cartago: preciosPizzasCartago.especial }, descripcion: "Queso mozarella, piña, tocineta, jamón y salsa BBQ."},
        { nombre: "Suprema Pepperoni", opciones: preciosPizzas.especial , opcionesCiudad: { cartago: preciosPizzasCartago.especial }, descripcion: "Queso mozzarella, jamón, ranchera, pepperoni, pimentón, cebolla y oregano"},
        { nombre: "Especial de carnes", opciones: preciosPizzas.especial , opcionesCiudad: { cartago: preciosPizzasCartago.especial }, descripcion: "Queso mozzarella, jamón, cabano, salami, pollo y champiñones.", descripcionCiudad: { cartago: "Queso mozzarella, jamón, ranchera, salami, pollo y champiñones." } },
        { nombre: "Carnivora", opciones: preciosPizzas.especial , opcionesCiudad: { cartago: preciosPizzasCartago.especial }, descripcion: "Jamón, salchicha, salami, chorizo de ternera y tocineta." },
        { nombre: "Teriyaki", opciones: preciosPizzas.especial , opcionesCiudad: { cartago: preciosPizzasCartago.especial }, descripcion: "Carne a la bolognesa o pollo desmechado, vegetales al wok (cebolla, zuquini y pimentón asado) eb salsa teriyaki."},
        { nombre: "Paisa", opciones: preciosPizzas.especial , opcionesCiudad: { cartago: preciosPizzasCartago.especial }, descripcion: "Tocineta, chorizo de ternera, jamón y maiz tierno."},
        { nombre: "Bolognesa", opciones: preciosPizzas.especial , opcionesCiudad: { cartago: preciosPizzasCartago.especial }, descripcion: "Carne a la bolognesa y tocineta."},
        { nombre: "Camaron a la criolla", opciones: preciosPizzas.especial , opcionesCiudad: { cartago: preciosPizzasCartago.especial }, descripcion: "Queso mozzarella, cebolla, perejil y camarón.", calzoneOpcionesCiudad: { cartago: { "pequeño": 42000, "Grande": 65000 } }, calzoneTamanoRaw: "Plato" },
        { nombre: "Carbonara", opciones: preciosPizzas.especialSinPorcion , opcionesCiudad: { cartago: preciosPizzasCartago.especialSinPorcion }, descripcion: "Queso mozzarella, tocineta, pollo, champiñones, rúgula, parmesano y salsa carbonara.", calzoneOpcionesCiudad: { cartago: { "pequeño": 42000, "Grande": 65000 } }, calzoneTamanoRaw: "Plato" },
        { nombre: "La Majestuosa", opciones: preciosPizzas.majestuosaPequeña , opcionesCiudad: { cartago: { "Pequeña": 58000 } }, descripcion: "Queso mozzarella, stroganoff lomo de res, champiñones salteados, tomates cherry, queso brie, vinagre balsámico al brandy, cebolla crocante y albahaca.", noNuestro: true, noCalzone: true, noMitad: true },
        { nombre: "Peccatrice", opciones: { "Pequeña": 58000 }, opcionesCiudad: { cartago: { "Pequeña": 58000 } }, descripcion: "Queso mozzarella, salsa napolitana, striacettela, carnes maduradas, aderezo de tomate.", noMitad: true },
        { nombre: "Topetunas", opciones: preciosPizzas.especial , opcionesCiudad: { cartago: preciosPizzasCartago.especial }, descripcion: "Queso mozzarella, tomate, pepperoni y aceitunas."}
    ],
    "Pizzas Clásicas": [
        { nombre: "Pollo", opciones: preciosPizzas.clasica , opcionesCiudad: { cartago: preciosPizzasCartago.clasica }, descripcion: "Queso mozzarella y pollo." },
        { nombre: "Hawaiana", opciones: preciosPizzas.clasica , opcionesCiudad: { cartago: preciosPizzasCartago.clasica }, descripcion: "Queso mozzarella, jamón y piña."},
        { nombre: "Tres Carnes", opciones: preciosPizzas.clasica , opcionesCiudad: { cartago: preciosPizzasCartago.clasica }, descripcion: "Queso Mozzarella, jamón, cabano y salami.", descripcionCiudad: { cartago: "Queso Mozzarella, jamón, ranchera y salami." } },
        { nombre: "Jamon", opciones: preciosPizzas.clasica , opcionesCiudad: { cartago: preciosPizzasCartago.clasica }, descripcion: "Queso mozzarella y jamón." },
        { nombre: "Margarita", opciones: preciosPizzas.clasica , opcionesCiudad: { cartago: preciosPizzasCartago.clasica }, descripcion: "Queso mozzarella y orégano." },
        { nombre: "Napolitana", opciones: preciosPizzas.clasica , opcionesCiudad: { cartago: preciosPizzasCartago.clasica }, descripcion: "Queso mozzarella, tomate y orégano."},
        { nombre: "Doble Queso", opciones: preciosPizzas.clasica , opcionesCiudad: { cartago: preciosPizzasCartago.clasica }, descripcion: "Doble porción de queso mozzarella."},
        { nombre: "Champiñones", opciones: preciosPizzas.clasica , opcionesCiudad: { cartago: preciosPizzasCartago.clasica },  descripcion: "Queso mozzarella y champiñones."},
        { nombre: "Bocadillo", opciones: preciosPizzas.clasica , opcionesCiudad: { cartago: preciosPizzasCartago.clasica }, descripcion: "Queso mozzarella y bocadillo."}
    ],
    "Pizzas Típicas": [
        { nombre: "Pollo Champiñones", opciones: preciosPizzas.tipica , opcionesCiudad: { cartago: preciosPizzasCartago.tipica }, descripcion: "Queso mozzarella, pollo y champiñones."},
        { nombre: "Pepperoni", opciones: preciosPizzas.tipica , opcionesCiudad: { cartago: preciosPizzasCartago.tipica }, descripcion: "Queso mozzarella y pepperoni."},
        { nombre: "Maduro tocineta", opciones: preciosPizzas.tipica , opcionesCiudad: { cartago: preciosPizzasCartago.tipica }, descripcion: "Queso mozzarella, maduro y tocineta."},
        { nombre: "Toc", opciones: preciosPizzas.tipica , opcionesCiudad: { cartago: preciosPizzasCartago.tipica }, descripcion: "Queso mozzarella, tocineta, maíz tierno y queso cheddar."},
        { nombre: "Suprema", opciones: preciosPizzas.tipica , opcionesCiudad: { cartago: preciosPizzasCartago.tipica }, descripcion: "Queso mozzarella, jamón, cabano, salami, pimentón, cebolla y orégano."},
        { nombre: "Suprema de Pollo", opciones: preciosPizzas.tipica , opcionesCiudad: { cartago: preciosPizzasCartago.tipica }, descripcion: "Queso mozzarella, pollo, pimentón, cebolla y orégano."},
        { nombre: "Pollo Bbq", opciones: preciosPizzas.tipica , opcionesCiudad: { cartago: preciosPizzasCartago.tipica }, descripcion: "Queso mozzarella, pollo aderezado con salsa BBQ."},
        { nombre: "Pollo Miel - Mostaza", opciones: preciosPizzas.tipica , opcionesCiudad: { cartago: preciosPizzasCartago.tipica }, descripcion: "Pollo y salsa miel mostaza." },
        { nombre: "Vegetariana", opciones: preciosPizzas.tipica , opcionesCiudad: { cartago: preciosPizzasCartago.tipica }, descripcion: "Queso mozarella, pimentón, tomate, cebolla, champiñones y orégano."},
        { nombre: "Ciruelas y Tocineta", opciones: preciosPizzas.tipica , opcionesCiudad: { cartago: preciosPizzasCartago.tipica }, descripcion: "Ciruelas pasas y tocineta."},
        { nombre: "Bocadillo Tocineta", opciones: preciosPizzas.tipica , opcionesCiudad: { cartago: preciosPizzasCartago.tipica }, descripcion: "Queso mozzarella, tocineta y bocadillo."}
    ],
    "Pizzetas Premium": [
        { nombre: "Pizzeta carbonara", opciones: { "Pizzeta": 26000 } , opcionesCiudad: { cartago: preciosPizzasCartago.premium }, descripcion: "Queso mozzarella, tocineta, pollo, champiñones, rúgula, parmesano y salsa carbonara."},
        { nombre: "Pizzeta Milan", opciones: preciosPizzas.premium  , opcionesCiudad: { cartago: preciosPizzasCartago.premium }, descripcion: "Queso mozzarella, tocineta, BBQ sailor y queso filadelfia."},
        { nombre: "Pizzeta Iberica", opciones: preciosPizzas.premium  , opcionesCiudad: { cartago: preciosPizzasCartago.premium }, descripcion: "Queso mozzarella, pepperoni, chorizo español, jamón serrano, salami y queso parmesano."},
        { nombre: "Pizzeta California", opciones: preciosPizzas.premium   , opcionesCiudad: { cartago: preciosPizzasCartago.premium }, descripcion: "Queso mozzarella, tomate cherry, champiñones, cebolla caramelizada, tocineta y queso parmesano."},
        { nombre: "Pizzeta Cuatro Quesos", opciones:preciosPizzas.premium  , opcionesCiudad: { cartago: preciosPizzasCartago.premium }, descripcion: "Queso mozzarella, queso azul, qeuso filadelfia, queso parmesano, tomates secos y ralladura de limón."},
        { nombre: "Pizzeta del Huerto", opciones: preciosPizzas.premium   , opcionesCiudad: { cartago: preciosPizzasCartago.premium }, descripcion: "Queso mozzarella, cahmpiñones, jamón, tomate cherry, aderezo césar y rúgula."},
        { nombre: "Pizzeta Florencia", opciones: preciosPizzas.premium  , opcionesCiudad: { cartago: preciosPizzasCartago.premium }, descripcion: "Pesto, qeuso mozzarella, balsámico, jamón serrano, rúgula y queso filadelfia."},
        { nombre: "Pizzeta Livorno", opciones: preciosPizzas.premium  , opcionesCiudad: { cartago: preciosPizzasCartago.premium }, descripcion: "Pesto, queso mozzarella, camarones, tomate cherry y queso parmesano." },
        { nombre: "Pizzeta Venecia", opciones: preciosPizzas.premium   , opcionesCiudad: { cartago: preciosPizzasCartago.premium }, descripcion: "Pesto, queso mozzarella, tomates confitados y queso filadelfia.", noNuestro: true },
        { nombre: "Pizzeta Salami", opciones: preciosPizzas.premium  , opcionesCiudad: { cartago: preciosPizzasCartago.premium }, descripcion: "Pesto, queso mozzarella, salami madurado y queso filadelfia."},
        { nombre: "Pizzeta Genova", opciones: preciosPizzas.premium   , opcionesCiudad: { cartago: preciosPizzasCartago.premium }, descripcion: "Pesto, queso mozzarella, queso de búfala, tomate cherry, albahaca y queso parmesano."},
        { nombre: "Pizzeta Peccatrice",      opciones: { "Pizzeta": 26000 },              opcionesCiudad: { cartago: { "Pizzeta": 26000 } }, descripcion: "Queso mozzarella, salsa napolitana, striacettela, carnes maduradas, aderezo de tomate.", noMitad: true },
        { nombre: "Pizzeta la Majestuosa", opciones: preciosPizzas.majestuosaPizzeta  , opcionesCiudad: { cartago: preciosPizzasCartago.majestuosaPizzeta }, descripcion: "Queso mozzarella, stroganoff lomo de res, champiñones salteados, tomates cherry, queso brie, vinagre balsámico al brandy, cebolla crocante y albahaca.", noNuestro: true }
    ],
    //*****Variedades de los sabores de las Adiciones********/
     "Adiciones": [
        { nombre: "Adición Tomate", opciones: preciosAdiciones.basicas, opcionesCiudad: { cartago: preciosAdicionesCartago.basicas } },
        { nombre: "Adición Cebolla", opciones: preciosAdiciones.basicas, opcionesCiudad: { cartago: preciosAdicionesCartago.basicas } },
        { nombre: "Adición Pimentón", opciones: preciosAdiciones.basicas, opcionesCiudad: { cartago: preciosAdicionesCartago.basicas } },
        { nombre: "Adición Maduro", opciones: preciosAdiciones.basicas, opcionesCiudad: { cartago: preciosAdicionesCartago.basicas } },
        { nombre: "Adición Jalapeños", opciones: preciosAdiciones.basicas, opcionesCiudad: { cartago: preciosAdicionesCartago.basicas } },
        { nombre: "Adición Pimienta Roja / Pepperonchino", opciones: preciosAdiciones.basicas, opcionesCiudad: { cartago: preciosAdicionesCartago.basicas } },
        { nombre: "Adición Bocadillo", opciones: preciosAdiciones.basicas, opcionesCiudad: { cartago: preciosAdicionesCartago.basicas } },
        { nombre: "Adición Jamón", opciones: preciosAdiciones.intermedia, opcionesCiudad: { cartago: preciosAdicionesCartago.intermediaBaja } },
        { nombre: "Adición Ranchera", opciones: preciosAdiciones.intermedia, opcionesCiudad: { cartago: preciosAdicionesCartago.intermediaAlta } },
        { nombre: "Adición Maiz", opciones: preciosAdiciones.intermedia, opcionesCiudad: { cartago: preciosAdicionesCartago.intermediaBaja } },
        { nombre: "Adición Piña", opciones: preciosAdiciones.intermedia, opcionesCiudad: { cartago: preciosAdicionesCartago.intermediaAlta } },
        { nombre: "Adición Champiñon", opciones: preciosAdiciones.intermedia, opcionesCiudad: { cartago: preciosAdicionesCartago.intermediaBaja } },
        { nombre: "Adición Salami", opciones: preciosAdiciones.intermedia, opcionesCiudad: { cartago: preciosAdicionesCartago.intermediaAlta } },
        { nombre: "Adición Tocineta", opciones: preciosAdiciones.superior, opcionesCiudad: { cartago: preciosAdicionesCartago.superior } },
        { nombre: "Adición Queso", opciones: preciosAdiciones.superior, opcionesCiudad: { cartago: preciosAdicionesCartago.superior } },
        { nombre: "Adición Pollo", opciones: preciosAdiciones.superior, opcionesCiudad: { cartago: preciosAdicionesCartago.superior } },
        { nombre: "Adición Pepperoni", opciones: preciosAdiciones.superior, opcionesCiudad: { cartago: preciosAdicionesCartago.superiorPlato5 } },
        { nombre: "Adición Carne", opciones: preciosAdiciones.superior, opcionesCiudad: { cartago: preciosAdicionesCartago.superior } },
        { nombre: "Adición Chorizo", opciones: preciosAdiciones.superior, opcionesCiudad: { cartago: preciosAdicionesCartago.superior } },
        { nombre: "Adición Aguacate", opciones: preciosAdiciones.superior, opcionesCiudad: { cartago: preciosAdicionesCartago.superiorPlato5 } },
        { nombre: "Adición Camarón", opciones: preciosAdiciones.gourmet, opcionesCiudad: { cartago: preciosAdicionesCartago.gourmet } },
        { nombre: "Adición Salsas (1 cup)", opciones: preciosAdiciones.salsas},
        { nombre: "Adición Filete de Pollo", opciones: preciosAdiciones.hamburguesa},
        { nombre: "Adición Carne de Res", opciones: preciosAdiciones.hamburguesa}
    ],
    //*****Variedades de los Bordes********/
    "Bordes": [
        { nombre: "Borde solo queso", opciones: preciosBordes , descripcion: "No disponible para porción o pizzeta, ni para Estofada ni super estofada" },
        { nombre: "Borde solo arequipe", opciones: preciosBordes , descripcion: "No disponible para porción o pizzeta, ni para Estofada ni super estofada" },
        { nombre: "Borde solo bocadillo", opciones: preciosBordes , descripcion: "No disponible para porción o pizzeta, ni para Estofada ni super estofada" },
        { nombre: "Borde arequipe/Queso", opciones: preciosBordes , descripcion: "No disponible para porción o pizzeta, ni para Estofada ni super estofada" },
        { nombre: "Borde bocadillo/Queso", opciones: preciosBordes , descripcion: "No disponible para porción o pizzeta, ni para Estofada ni super estofada" }
    ],
    //*****Variedades de los sabores de las Calzones*******/
    "Calzones": [
        { nombre: "Clásico", opciones: preciosCalzones.calzoneClasico, opcionesCiudad: { cartago: preciosCalzonesCartago.calzoneClasico } },
        { nombre: "Especial", opciones: preciosCalzones.calzoneEspecial, opcionesCiudad: { cartago: preciosCalzonesCartago.calzoneEspecial } },
    ],
    //*****Variedades de los sabores de las Stromboli*******/
    "Stromboli": [
        { nombre: "Clásico", opciones: preciosStromboli.stromboliClasico, opcionesCiudad: { cartago: preciosStrombolicartago.stromboliClasico } },
        { nombre: "Especial", opciones: preciosStromboli.stromboliEspecial, opcionesCiudad: { cartago: preciosStrombolicartago.stromboliEspecial } },
        { nombre: "Carbonara", opciones: {}, opcionesCiudad: { cartago: { "unidad": 31000 } }, descripcion: "Especialidad preparada con masa de pizza enrollada y horneada, rellena de queso mozzarella e ingredientes especiales seleccionados." },
        { nombre: "Camarón a la Criolla", opciones: {}, opcionesCiudad: { cartago: { "unidad": 31000 } }, descripcion: "Especialidad preparada con masa de pizza enrollada y horneada, rellena de queso mozzarella e ingredientes especiales seleccionados." },
    ],
    //*****Variedades de los sabores de los Maicitos*******/
    "Maicitos": [
        { nombre: "Maicitos Gratinados", opciones: preciosMaicitos.maicitosGratinados , opcionesCiudad: { cartago: preciosMaicitosCartago }, descripcion: "Queso mozzarella, queso cheddar, maíz, tocineta y queso parmesano."},
    ],
    //**Variedades de Hamburguesas**/
      "Hamburguesas": [
        { nombre: "hamburguesa Clasica", opciones: preciosHamburguesas.hamburguesaClasica , opcionesCiudad: { cartago: preciosHamburguesasCartago.hamburguesaClasica }, descripcion: "Carne de res, queso mozarella, tocineta, melao de piña, vegetales, salsa de la casa. Acompañada con papas.", descripcionCiudad: { cartago: "Carne de res, queso mozarella, tocineta, melao de piña, vegetales, salsa de la casa." }, tieneCombo: true },
        { nombre: "Hamburguesa Pollo", opciones: preciosHamburguesas.hamburguesaPollo , opcionesCiudad: { cartago: preciosHamburguesasCartago.hamburguesaPollo }, descripcion: "Filete de pollo, queso mozarella, tocineta, melao de piña, vegetales, salsa de la casa. Acompañada con papas.", descripcionCiudad: { cartago: "Filete de pollo, queso mozarella, tocineta, melao de piña, vegetales, salsa de la casa." }, tieneCombo: true },
        { nombre: "Hamburguesa Mixta", opciones: { "Filete de pollo": 39000 }, opcionesCiudad: { cartago: { "Filete de pollo": 41000, "Pollo desmechado": 42000 } }, descripcion: "Carne de res 140 gr y filete de pollo/pollo desmechado, queso mozarella, tocineta, melao de piña, vegetales, salsa de la casa. Acompañada con papas.", descripcionCiudad: { cartago: "Carne de res 140 gr y filete de pollo/pollo desmechado, queso mozarella, tocineta, melao de piña, vegetales, salsa de la casa." }, tieneCombo: true },
        { nombre: "Hamburguesa Doble Carne", opciones: preciosHamburguesas.hamburguesaDobleCarne, opcionesCiudad: { cartago: preciosHamburguesasCartago.hamburguesaDobleCarne }, descripcion: "Doble Carne de res, queso mozarella, tocineta, melao de piña, vegetales, salsa de la casa. Acompañada con papas.", descripcionCiudad: { cartago: "Doble Carne de res, queso mozarella, tocineta, melao de piña, vegetales, salsa de la casa." }, tieneCombo: true },
        { nombre: "Hamburguesa Estofada", opciones: preciosHamburguesas.hamburguesaEstofada, opcionesCiudad: { cartago: preciosHamburguesasCartago.hamburguesaEstofada }, subOpciones: { "Pollo": ["Filete pechuga", "Pollo desmechado"], "Mixta": ["Mixta con Filete", "Mixta con Pollo desmechado"] }, descripcion: "Pan con masa de pizza, carne de res o pollo, doble porción de queso mozarella, jamón, vegetales, salsa de la casa. Acompañada con papas.", descripcionCiudad: { cartago: "Pan con masa de pizza, carne de res o pollo, doble porción de queso mozarella, jamón, vegetales, salsa de la casa." }, tieneCombo: true },
        // ── Solo Cartago ──────────────────────────────────────────────────────
        { nombre: "Hamburguesa La Propia", opciones: preciosHamburguesas.hamburguesaLaPropia, comboPrecioFijo: 38000, descripcion: "Pan brioche, salsa tártara de la casa, tomate, lechuga, mermelada de frutos amarillos, tocineta, queso philadelphia, carne artesanal 100% res y mix de quesos.", tieneCombo: true, soloSedePrado: true, noNuestro: true },
        { nombre: "Hamburguesa La Golosa", opciones: preciosHamburguesas.hamburguesaCartago , descripcion: "Pan brioche sellado, tocineta a la parrilla, dip umani, cogollo europeo, tomate confitado en vino tinto con notas de ron sailor, 150g de carne Angus, croqueta de mix de queso, queso ricotta, queso cheddar y mayonesa trufada.", tieneCombo: true, soloSedePrado: true, noNuestro: true },
        { nombre: "Hamburguesa La Gladiadora", opciones: preciosHamburguesas.hamburguesaCartago , descripcion: "Pan brioche, tártara de la casa, queso gouda ahumado, queso filadelfia, maduro caldao en melado de whisky Jack Daniel's, suero costeño, 150g de carne Angus, cogollo europeo, pepperoni crunch y salsa ahumada a base de ajonjolí.", tieneCombo: true, soloSedePrado: true, noNuestro: true },
    ],    
    //**Variedades de Sanduches***/
    "Sandwiches": [
        { nombre: "Sandwiche Jamon", opciones: preciosSandwiches.sandwicheJamon, opcionesCiudad: { cartago: preciosSandwichesCartago.sandwicheJamon }, descripcion: "Pan italiano, jamón, queso fundido, tocineta, lechuga, tomate, cebolla y salsas, con papas chips."},
        { nombre: "Sandwiche Pollo", opciones: preciosSandwiches.sandwichePollo, opcionesCiudad: { cartago: preciosSandwichesCartago.sandwichePollo }, descripcion: "Pan italiano, pollo, queso fundido, tocineta, lechuga, tomate, cebolla y salsas, con papas chips."},
        { nombre: "Sandwiche Atun", opciones: preciosSandwiches.sandwicheAtun , opcionesCiudad: { cartago: preciosSandwichesCartago.sandwicheAtun }, descripcion: "Pan italiano, atún, queso fundido, tocineta, lechuga, tomate, cebolla y salsas, con papas chips."}
    ],
    //**Variedades de Ensaladas***/
    "Ensaladas": [
        { nombre: "Ensalada Drive", opciones: preciosEnsaladas.ensaladaDrive, opcionesCiudad: { cartago: preciosEnsaladasCartago }, descripcion: "Lechuga, jamón, pollo, queso, mozarrella, maíz, piña, tomate y salsa de la casa."},
        { nombre: "Ensalada Mi Cuate", opciones: preciosEnsaladas.ensaladaMiCuate, opcionesCiudad: { cartago: preciosEnsaladasCartago }, descripcion: "3 tipos de lechuga, pollo, aguacate, pica de gallo, tocineta, queso, maíz tierno, nachos, salsa miel-mostaza y salsa picante."},
        { nombre: "Ensalada Premium", opciones: preciosEnsaladas.ensaladaPremium , opcionesCiudad: { cartago: preciosEnsaladasCartago }, descripcion: "3 tipos de lechugas, pollo, queso, tomate, ajonjolí, tocineta en salsa miel-mostaza."},
        { nombre: "Ensalada Cesar", opciones: preciosEnsaladas.ensaladaCesar , opcionesCiudad: { cartago: preciosEnsaladasCartago }, descripcion: "3 tipos de lechuga, pollo, crutones de pan, queso parmesano, queso mozarrella con salsa cesar a base de anchoas."},
        { nombre: "Ensalada Balsámica", opciones: preciosEnsaladas.ensaladaBalsámica , opcionesCiudad: { cartago: preciosEnsaladasCartago }, descripcion: "3 tipos de lechuga, pollo, queso, tomate, maíz tierno, queso mozarrella, crutones de pan, vinagre balsámico y pimienta."}
    ],
    //**Variedades de Bebidas***/
     "Refrescos": [
        { nombre: "Jugo Hit 500 ml", opciones: preciosBebidas.jugoHit500ml, opcionesSede: { nuestro: { "Tropical": 7000, "Mora": 7000, "Naranja/Piña": 7000, "Mango": 7000, "Lulo": 7000 } }, descripcion: "Jugo hit 500 ml plástica."},
        { nombre: "Gaseosa 250 ml", opciones: preciosBebidas.gaseosa250ml, opcionesCiudad: { cartago: { "Pepsi": 4000, "Manzana": 4000, "Uva": 4000, "Colombiana": 4000, "Naranja": 4000 } }, opcionesSede: { nuestro: { "Pepsi": 4000, "Manzana": 4000, "Uva": 4000, "Canada Dry": 4000, "Colombiana": 4000, "Naranja": 4000 } }, noSedes: ['cabecera', 'cañaveral', 'piedecuesta', 'prado'], descripcion: "Sabores postobón." },
        { nombre: "Gaseosa 400 ml", opciones: preciosBebidas.gaseosa400ml, opcionesCiudad: { cartago: { "Pepsi": 7000, "Manzana": 7000, "Uva": 7000, "Colombiana": 7000, "Naranja": 7000 } }, opcionesSede: { nuestro: { "Pepsi": 7000, "Manzana": 7000, "Uva": 7000, "Canada Dry": 7000, "Colombiana": 7000, "Naranja": 7000, "Tamarindo": 7000 } }, descripcion: "Sabores postobón."},
        { nombre: "Gaseosa 1.5 lts", opciones: preciosBebidas.gaseosa1500ml, opcionesCiudad: { cartago: { "Pepsi": 12000, "Manzana": 12000, "Uva": 12000, "Colombiana": 12000, "Naranja": 12000 } }, opcionesSede: { nuestro: { "Pepsi": 12000, "Manzana": 12000, "Uva": 12000, "Canada Dry": 12000, "Colombiana": 12000, "Naranja": 12000, "Tamarindo": 12000 } }, descripcion: "Sabores postobón."},
        { nombre: "Agua", opciones: preciosBebidas.agua },
        { nombre: "Bretaña", opciones: preciosBebidas.bretaña, noNuestro: true },
        { nombre: "Mr Tea", opciones: preciosBebidas.MrTea },
        { nombre: "H2OH", opciones: preciosBebidas.H2OH, opcionesCiudad: { cartago: { "Limon": 7000, "Maracuyá": 7000, "Limonata": 7000 } }, opcionesSede: { nuestro: { "Limon": 7000, "Maracuyá": 7000, "Limonata": 7000, "Manzana": 7000 } } },
        { nombre: "Tea Hatsu", opciones: preciosBebidas.Hatsu, opcionesCiudad: { cartago: { "Rojo": 12000, "Blanco": 12000, "Negro": 12000, "Rosado": 12000, "Verde": 12000 } } },
    ],
    "Jugos Naturales": [
        { nombre: "Jugo en Agua", opciones: preciosBebidas.jugoEnAgua, opcionesCiudad: { cartago: { "Mango": 10000, "Mora": 10000, "Lulo": 10000, "Maracuyá": 10000, "Guanábana": 10000 , "Mandarina": 10000  } } },
        { nombre: "Jugo en Leche", opciones: preciosBebidas.jugoEnLeche, opcionesCiudad: { cartago: { "Mango": 12000, "Mora": 12000, "Lulo": 12000, "Maracuyá": 12000, "Guanábana": 12000 } } },
        { nombre: "Granizada", opciones: preciosBebidas.granizada, noNuestro: true },
        { nombre: "Granizada Especial", opciones: preciosBebidas.granizadaEspecial, noNuestro: true },
    ],
     "Limonadas": [
        { nombre: "Limonada", opciones: preciosBebidas.limonada, opcionesCiudad: { cartago: { "Natural": 10000, "Cerezada": 12000, "Coco": 14000, "Hierbabuena": 11000 } } },
    ],
     "Sodas": [
        { nombre: "Sodas", opciones: preciosBebidas.sodas, opcionesCiudad: { cartago: { "Frutos Rojos": 14000, "Frutos Amarillos": 14000, "Lychee": 14000, "Tamarindo": 14000, "Frutos Verdes": 14000 } } },
        { nombre: "Hatsu Soda", opciones: preciosBebidas.HatsuSoda, opcionesCiudad: { cartago: { "Frambuesa": 9000, "Sandía": 9000 } }, noNuestro: true },
        { nombre: "Soda Bretaña 300 ml(vidrio)", opciones: preciosBebidas.bretaña300ml, noNuestro: true },
    ],
    "Cervezas": [
        { nombre: "Cerveza Nacional", opciones: preciosBebidas.cervezaNacional, opcionesCiudad: { cartago: { "Club Colombia": 10000, "Aguila Light": 10000 } }, noNuestro: true },
        { nombre: "Cerveza 3 Cordilleras", opciones: preciosBebidas.cerveza3Cordilleras, noNuestro: true },
        { nombre: "Vaso Michelado", opciones: preciosBebidas.vasoMichelado, noNuestro: true }
    ],
    "Otros": [
        { nombre: "Porta pizzas", opciones: { "Unidad": 400 }, descripcion: "Caja porta pizzas." },
    ],
    };

// ── Configuración de menú por ciudad ──────────────────────────────────────────
// Agrega categorías o productos exactos a excluir por ciudad.
// Las promos son exclusivas de Bucaramanga (sedes BGA), por eso se ocultan en Cartago.
const MENU_EXCLUIR = {
    bucaramanga: {
        categorias: ['Otros'],
        productos:  ['Hamburguesa La Propia', 'Hamburguesa La Golosa', 'Hamburguesa La Gladiadora']
    },
    cartago: {
        categorias: [],
        productos:  ['Entrada de 7 Panes de Ajo', 'Entrada de 7 Panes Dulces', 'Salsa tártara', 'Granizada', 'Granizada Especial', 'Pizzeta Venecia', 'Cerveza 3 Cordilleras']
    }
};