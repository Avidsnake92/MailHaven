/**
 * Ripulisce i "nomi visualizzati" delle caselle che coincidono con la password IMAP.
 *
 * Succedeva perche' il form copiava nel nome il primo valore scritto nel campo email:
 * una password finita li' per errore restava come nome, visibile a chi vede la casella,
 * e finiva anche nel log attivita' (body.display_name).
 *
 * Uso, dentro il container backend:
 *   node src/scripts/fix-display-names.js          -> solo elenco, NON modifica nulla
 *   node src/scripts/fix-display-names.js --apply  -> toglie il nome dalle caselle e oscura il log
 *
 * Non stampa mai le password: solo id e indirizzo delle caselle coinvolte.
 * Dopo l'--apply, la password IMAP di quelle caselle va comunque cambiata sul server di posta:
 * e' stata leggibile.
 */
require('dotenv').config();
const { Pool } = require('pg');
const { decrypt } = require('../services/crypto');

const apply = process.argv.includes('--apply');
const pool = new Pool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT || 5432,
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
});

(async () => {
  const boxes = (await pool.query(
    `SELECT id, email, display_name, imap_password_encrypted FROM mailboxes
     WHERE display_name IS NOT NULL AND imap_password_encrypted IS NOT NULL`
  )).rows;

  const hits = [];
  const secrets = new Set();
  for (const m of boxes) {
    let pwd = null;
    try { pwd = decrypt(m.imap_password_encrypted); } catch { continue; }
    if (pwd && m.display_name.trim() === pwd) { hits.push(m); secrets.add(pwd); }
  }

  console.log(`Caselle controllate: ${boxes.length}`);
  console.log(`Con il nome uguale alla password IMAP: ${hits.length}`);
  hits.forEach(m => console.log(`  - id ${m.id}  ${m.email}`));

  // Righe del log attivita' che contengono quella password in body.display_name
  let logRows = [];
  if (secrets.size) {
    const cand = (await pool.query(
      `SELECT id, details->'body'->>'display_name' AS dn FROM activity_log
       WHERE details->'body'->>'display_name' IS NOT NULL`
    )).rows;
    logRows = cand.filter(r => secrets.has((r.dn || '').trim()));
  }
  console.log(`Righe del log attivita' con la password in chiaro: ${logRows.length}`);

  if (!apply) {
    console.log(hits.length || logRows.length
      ? '\nNessuna modifica fatta. Rilancia con --apply per ripulire.'
      : '\nNiente da ripulire.');
    return pool.end();
  }

  for (const m of hits) await pool.query('UPDATE mailboxes SET display_name = NULL WHERE id = $1', [m.id]);
  for (const r of logRows) {
    await pool.query(
      `UPDATE activity_log SET details = jsonb_set(details, '{body,display_name}', '"***"') WHERE id = $1`, [r.id]);
  }
  console.log(`\nFatto: nome tolto da ${hits.length} caselle, ${logRows.length} righe di log oscurate.`);
  if (hits.length) console.log('Ricorda: cambia la password IMAP di quelle caselle sul server di posta.');
  await pool.end();
})().catch(e => { console.error('Errore:', e.message); process.exit(1); });
