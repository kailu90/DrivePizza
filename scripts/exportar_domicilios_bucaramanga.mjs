/**
 * exportar_domicilios_bucaramanga.mjs
 * Exporta los valores de domicilio de las 6 sedes de Bucaramanga a CSV.
 *
 * Uso:
 *   node scripts/exportar_domicilios_bucaramanga.mjs
 *
 * Genera: scripts/domicilios_bucaramanga.csv
 */

import { domicilios } from '../public/CallCenter/domicilios.js';
import { writeFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const SEDES = ['cañaveral', 'megamall', 'acropolis', 'piedecuesta', 'cabecera', 'unico'];

const csvLines = ['sede,barrio,valor'];
const totales = {};

for (const sede of SEDES) {
    const barrios = domicilios[sede];
    if (!barrios) {
        console.warn(`Sede no encontrada en domicilios.js: ${sede}`);
        continue;
    }
    let count = 0;
    for (const [barrio, valor] of Object.entries(barrios)) {
        const barrioEsc = barrio.includes(',') ? `"${barrio}"` : barrio;
        csvLines.push(`${sede},${barrioEsc},${valor}`);
        count++;
    }
    totales[sede] = count;
}

const csv = csvLines.join('\n');
const __dirname = dirname(fileURLToPath(import.meta.url));
const outPath = resolve(__dirname, 'domicilios_bucaramanga.csv');
writeFileSync(outPath, csv, 'utf-8');

console.log('\nResumen:');
for (const [sede, count] of Object.entries(totales)) {
    console.log(`  ${sede}: ${count} barrios`);
}
console.log(`\nTotal: ${csvLines.length - 1} registros`);
console.log(`Exportado en: ${outPath}`);
