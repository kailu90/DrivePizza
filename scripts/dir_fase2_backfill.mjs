/**
 * dir_fase2_backfill.mjs
 * Rellena direccion_normalizada para todas las filas históricas de
 * direcciones_cliente donde la columna esté NULL.
 *
 * Reutiliza normDirKey() de Shared/normalizarDir.js — no hay segunda implementación.
 *
 * ── Uso ──────────────────────────────────────────────────────────────────────
 *   node scripts/dir_fase2_backfill.mjs                → DRY RUN (muestra 10 filas)
 *   node scripts/dir_fase2_backfill.mjs --execute       → Backfill completo
 *   node scripts/dir_fase2_backfill.mjs --validate      → Validación post-backfill
 *
 * ── Variables de entorno requeridas ─────────────────────────────────────────
 *   SUPABASE_URL          (default: https://supabase.everest-central.com)
 *   SUPABASE_SERVICE_KEY  (service role key — bypasa RLS para acceso de escritura total)
 *
 * ── Garantías ────────────────────────────────────────────────────────────────
 *   - Solo lee filas WHERE direccion_normalizada IS NULL
 *   - Solo actualiza direccion_normalizada, nada más
 *   - No modifica `direccion`
 *   - No elimina nada
 *   - No fusiona duplicados
 *   - No cambia `predeterminada`
 *   - Procesa en lotes de BATCH_SIZE sin cargar todo en memoria
 */

import { createClient } from '@supabase/supabase-js';
import { normDirKey }   from '../public/Shared/normalizarDir.js';
import ws               from 'ws';

// ── Configuración ─────────────────────────────────────────────────────────────
const SUPABASE_URL        = process.env.SUPABASE_URL || 'https://supabase.everest-central.com';
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY;

const BATCH_SIZE  = 200;  // filas por lote de lectura
const CONCURRENCY = 20;   // updates en paralelo dentro de cada lote

// ── Modo ──────────────────────────────────────────────────────────────────────
const args     = process.argv.slice(2);
const EXECUTE  = args.includes('--execute');
const VALIDATE = args.includes('--validate');
const DRY_RUN  = !EXECUTE && !VALIDATE;

// ── Validar credenciales ──────────────────────────────────────────────────────
if (!SUPABASE_SERVICE_KEY) {
  console.error('\nERROR: SUPABASE_SERVICE_KEY no definida.\n');
  console.error('Exporta la variable antes de ejecutar:');
  console.error('  set SUPABASE_SERVICE_KEY=<service-role-key>   (Windows CMD)');
  console.error('  $env:SUPABASE_SERVICE_KEY="..."              (PowerShell)');
  console.error('  export SUPABASE_SERVICE_KEY="..."            (bash/Linux)\n');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, {
  realtime: { transport: ws },
});

// ── Entry point ───────────────────────────────────────────────────────────────
if (VALIDATE) {
  await runValidation();
} else if (DRY_RUN) {
  await runDryRun();
} else {
  await runBackfill();
}

// ─────────────────────────────────────────────────────────────────────────────
//  DRY RUN — muestra 10 filas con su key calculada sin modificar nada
// ─────────────────────────────────────────────────────────────────────────────
async function runDryRun() {
  console.log('\n══════════════════════════════════════════════════');
  console.log(' DRY RUN — primeras 10 filas con NULL');
  console.log('══════════════════════════════════════════════════\n');

  const { data, error, count } = await supabase
    .from('direcciones_cliente')
    .select('id, cliente_id, direccion', { count: 'exact' })
    .is('direccion_normalizada', null)
    .limit(10);

  if (error) {
    console.error('Error al leer:', error.message);
    process.exit(1);
  }

  // Contar total con una query separada (head:true)
  const { count: totalNull } = await supabase
    .from('direcciones_cliente')
    .select('id', { count: 'exact', head: true })
    .is('direccion_normalizada', null);

  console.log(`Total filas con direccion_normalizada IS NULL: ${totalNull ?? '?'}`);
  console.log(`Mostrando muestra de ${data?.length ?? 0} filas:\n`);

  if (!data?.length) {
    console.log('No hay filas con direccion_normalizada IS NULL. Backfill ya completado.\n');
    return;
  }

  let cntEmpty = 0;
  for (const row of data) {
    const key = normDirKey(row.direccion ?? '');
    if (!key) cntEmpty++;
    const tag = !key ? ' ← VACÍA' : '';
    console.log(`  id=${row.id}  cliente_id=${row.cliente_id}`);
    console.log(`    direccion            : "${row.direccion ?? ''}"`);
    console.log(`    direccion_normalizada: "${key}"${tag}`);
    console.log('');
  }

  if (cntEmpty > 0) {
    console.log(`ATENCIÓN: ${cntEmpty} de ${data.length} filas producirían key vacía (dirección vacía o null).`);
    console.log('Se guardarán con "" — no impide el backfill.\n');
  }

  console.log('──────────────────────────────────────────────────');
  console.log('Para ejecutar el backfill completo:');
  console.log('  node scripts/dir_fase2_backfill.mjs --execute');
  console.log('──────────────────────────────────────────────────\n');
}

// ─────────────────────────────────────────────────────────────────────────────
//  BACKFILL — procesa todas las filas NULL en lotes
// ─────────────────────────────────────────────────────────────────────────────
async function runBackfill() {
  console.log('\n══════════════════════════════════════════════════');
  console.log(' BACKFILL COMPLETO');
  console.log('══════════════════════════════════════════════════\n');

  // Contar total a procesar
  const { count: totalNull } = await supabase
    .from('direcciones_cliente')
    .select('id', { count: 'exact', head: true })
    .is('direccion_normalizada', null);

  console.log(`Filas a procesar: ${totalNull ?? '?'}`);
  console.log(`Lote: ${BATCH_SIZE} filas | Concurrencia: ${CONCURRENCY} updates en paralelo\n`);

  let totalRead    = 0;
  let totalUpdated = 0;
  let totalErrors  = 0;
  let totalEmpty   = 0;

  // Siempre lee desde el "tope" de los NULL: las filas actualizadas desaparecen
  // del filtro IS NULL, por lo que no se necesita offset.
  while (true) {
    const { data, error } = await supabase
      .from('direcciones_cliente')
      .select('id, direccion')
      .is('direccion_normalizada', null)
      .limit(BATCH_SIZE);

    if (error) {
      console.error(`\nError al leer lote: ${error.message}`);
      break;
    }
    if (!data?.length) break;

    totalRead += data.length;

    // Procesar el lote en bloques de CONCURRENCY
    for (let i = 0; i < data.length; i += CONCURRENCY) {
      const chunk = data.slice(i, i + CONCURRENCY);

      const results = await Promise.allSettled(
        chunk.map(row => {
          const key = normDirKey(row.direccion ?? '');
          if (!key) totalEmpty++;
          return supabase
            .from('direcciones_cliente')
            .update({ direccion_normalizada: key })
            .eq('id', row.id);
        })
      );

      for (const r of results) {
        if (r.status === 'fulfilled' && !r.value.error) {
          totalUpdated++;
        } else {
          totalErrors++;
          const msg = r.status === 'rejected'
            ? r.reason?.message
            : r.value.error?.message;
          console.error(`  Error update: ${msg}`);
        }
      }
    }

    process.stdout.write(`\r  Procesadas: ${totalRead} filas...`);

    // Si vino un lote parcial, terminamos
    if (data.length < BATCH_SIZE) break;
  }

  // Salto de línea tras el carriage return
  process.stdout.write('\n\n');

  console.log('══════════════════════════════════════════════════');
  console.log(' RESULTADO');
  console.log('══════════════════════════════════════════════════');
  console.log(`  Leídas       : ${totalRead}`);
  console.log(`  Actualizadas : ${totalUpdated}`);
  console.log(`  Errores      : ${totalErrors}`);
  console.log(`  Keys vacías  : ${totalEmpty}  (direcciones vacías/null en BD)`);

  if (totalErrors === 0) {
    console.log('\nBackfill completado sin errores.');
    console.log('\nSiguiente paso — validar resultados:');
    console.log('  node scripts/dir_fase2_backfill.mjs --validate\n');
  } else {
    console.log(`\nATENCIÓN: ${totalErrors} errores. Revisar log y re-ejecutar —`);
    console.log('el script es idempotente: solo procesa filas que siguen en NULL.\n');
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  VALIDACIÓN — consultas post-backfill
// ─────────────────────────────────────────────────────────────────────────────
async function runValidation() {
  console.log('\n══════════════════════════════════════════════════');
  console.log(' VALIDACIÓN POST-BACKFILL');
  console.log('══════════════════════════════════════════════════\n');

  const [
    { count: total },
    { count: nullCount },
    { count: emptyCount },
  ] = await Promise.all([
    supabase.from('direcciones_cliente').select('id', { count: 'exact', head: true }),
    supabase.from('direcciones_cliente').select('id', { count: 'exact', head: true }).is('direccion_normalizada', null),
    supabase.from('direcciones_cliente').select('id', { count: 'exact', head: true }).eq('direccion_normalizada', ''),
  ]);

  console.log(`  Total filas                 : ${total}`);
  console.log(`  direccion_normalizada NULL  : ${nullCount}${nullCount > 0 ? '  ← PENDIENTES (re-ejecutar --execute)' : '  ✓'}`);
  console.log(`  direccion_normalizada vacía : ${emptyCount}${emptyCount > 0 ? '  ← direcciones vacías/null en BD' : '  ✓'}`);

  // Keys distintas y duplicados requieren funciones de agregación
  // que no expone el cliente JS directamente — se imprime SQL para el editor
  console.log('\n──────────────────────────────────────────────────');
  console.log('Ejecutar en Supabase SQL Editor para las métricas restantes:');
  console.log('──────────────────────────────────────────────────\n');

  console.log('-- 1. Keys distintas');
  console.log('SELECT COUNT(DISTINCT direccion_normalizada) AS keys_distintas');
  console.log('  FROM direcciones_cliente;\n');

  console.log('-- 2. Clientes con keys duplicadas (esperado — NO limpiar todavía)');
  console.log('SELECT cliente_id, direccion_normalizada, COUNT(*) AS n');
  console.log('  FROM direcciones_cliente');
  console.log(' WHERE direccion_normalizada IS NOT NULL');
  console.log(' GROUP BY cliente_id, direccion_normalizada');
  console.log('HAVING COUNT(*) > 1');
  console.log(' ORDER BY n DESC');
  console.log(' LIMIT 20;\n');

  console.log('-- 3. Distribución de keys por largo (sanity check)');
  console.log('SELECT LENGTH(direccion_normalizada) AS len, COUNT(*) AS n');
  console.log('  FROM direcciones_cliente');
  console.log(' WHERE direccion_normalizada IS NOT NULL');
  console.log(' GROUP BY len');
  console.log(' ORDER BY len;\n');

  if (nullCount === 0) {
    console.log('══════════════════════════════════════════════════');
    console.log('Todas las filas tienen direccion_normalizada. ✓');
    console.log('Listo para activar el nuevo upsertCliente().');
    console.log('Siguiente paso: hacer push a main para deployar el frontend.');
    console.log('══════════════════════════════════════════════════\n');
  } else {
    console.log(`Quedan ${nullCount} filas sin procesar. Re-ejecutar:`);
    console.log('  node scripts/dir_fase2_backfill.mjs --execute\n');
  }
}
