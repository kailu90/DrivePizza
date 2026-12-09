/**
 * exportar_domicilios_cartago.mjs
 * Exporta barrios_domicilio de las sedes de Cartago (nuestro, prado) a CSV.
 *
 * Uso:
 *   node scripts/exportar_domicilios_cartago.mjs
 *
 * Genera: scripts/domicilios_cartago.csv
 */

import { createClient } from '@supabase/supabase-js';
import ws from 'ws';
import { writeFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const SUPABASE_URL = 'http://65.109.225.149:8000';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiIsImlzcyI6InN1cGFiYXNlIiwiaWF0IjoxNjQxNzY5MjAwLCJleHAiOjE3OTk1MzU2MDB9.QaBczoJojpVAXG--Xtg0mE-3yu0dg-AvIIWLq7WvvgU';

const SEDES = ['nuestro', 'prado'];

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    realtime: { transport: ws },
});

async function main() {
    console.log('Consultando barrios_domicilio para sedes:', SEDES.join(', '));

    const { data, error } = await supabase
        .from('barrios_domicilio')
        .select('sede, barrio, valor')
        .in('sede', SEDES)
        .order('sede')
        .order('barrio');

    if (error) {
        console.error('Error al consultar Supabase:', error.message);
        process.exit(1);
    }

    if (!data || data.length === 0) {
        console.warn('No se encontraron registros para las sedes:', SEDES.join(', '));
        process.exit(0);
    }

    // Generar CSV
    const csvLines = ['sede,barrio,valor'];
    for (const { sede, barrio, valor } of data) {
        // Escapar comas en el nombre del barrio
        const barrioEsc = barrio.includes(',') ? `"${barrio}"` : barrio;
        csvLines.push(`${sede},${barrioEsc},${valor}`);
    }
    const csv = csvLines.join('\n');

    const __dirname = dirname(fileURLToPath(import.meta.url));
    const outPath = resolve(__dirname, 'domicilios_cartago.csv');
    writeFileSync(outPath, csv, 'utf-8');

    // Resumen por sede
    const totales = {};
    for (const { sede } of data) {
        totales[sede] = (totales[sede] ?? 0) + 1;
    }
    console.log('\nResumen:');
    for (const [sede, count] of Object.entries(totales)) {
        console.log(`  ${sede}: ${count} barrios`);
    }
    console.log(`\nTotal: ${data.length} registros`);
    console.log(`Exportado en: ${outPath}`);
}

main();
