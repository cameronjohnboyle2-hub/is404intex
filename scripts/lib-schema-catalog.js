// Reads the structure of schema srca_demo (tables, columns, constraints, indexes, views, functions, policies,
// row-level security and the runtime login's privileges) into plain objects so two databases can be compared.
const PRIVS = ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'];

async function catalog(db, role = 'srca_app') {
  const q = async (sql, args) => (await db.query(sql, args)).rows;
  const out = {};
  out.tables = Object.fromEntries((await q(`SELECT c.relname, c.relrowsecurity AS rls FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='srca_demo' AND c.relkind='r' ORDER BY 1`)).map((r) => [r.relname, { rls: r.rls }]));
  out.columns = Object.fromEntries((await q(`SELECT c.relname||'.'||a.attname AS k,
      format_type(a.atttypid,a.atttypmod)||CASE WHEN a.attnotnull THEN ' NOT NULL' ELSE '' END||COALESCE(' DEFAULT '||pg_get_expr(d.adbin,d.adrelid),'') AS v
    FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
    WHERE n.nspname='srca_demo' AND c.relkind IN ('r','v') AND a.attnum>0 AND NOT a.attisdropped ORDER BY 1`)).map((r) => [r.k, r.v]));
  out.constraints = Object.fromEntries((await q(`SELECT c.relname||'.'||k.conname AS k, pg_get_constraintdef(k.oid) AS v
    FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='srca_demo' ORDER BY 1`)).map((r) => [r.k, r.v]));
  out.indexes = Object.fromEntries((await q(`SELECT indexname AS k, indexdef AS v FROM pg_indexes WHERE schemaname='srca_demo' ORDER BY 1`)).map((r) => [r.k, r.v.replace(/\s+/g, ' ')]));
  out.views = Object.fromEntries((await q(`SELECT viewname AS k, regexp_replace(definition,'\\s+',' ','g') AS v FROM pg_views WHERE schemaname='srca_demo' ORDER BY 1`)).map((r) => [r.k, r.v]));
  out.functions = Object.fromEntries((await q(`SELECT p.proname||'('||pg_get_function_identity_arguments(p.oid)||')' AS k, regexp_replace(pg_get_functiondef(p.oid),'\\s+',' ','g') AS v
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='srca_demo' ORDER BY 1`)).map((r) => [r.k, r.v]));
  out.policies = Object.fromEntries((await q(`SELECT tablename||'.'||policyname AS k, cmd||' '||roles::text||' using='||COALESCE(qual,'-')||' check='||COALESCE(with_check,'-') AS v
    FROM pg_policies WHERE schemaname='srca_demo' ORDER BY 1`)).map((r) => [r.k, r.v]));
  const names = Object.keys(out.tables);
  out.grants = {};
  for (const t of names) {
    const have = [];
    for (const p of PRIVS) if ((await q('SELECT has_table_privilege($1,$2,$3) AS ok', [role, `srca_demo.${t}`, p]))[0].ok) have.push(p);
    out.grants[t] = have.join(',') || '(none)';
  }
  out.sequences = Object.fromEntries((await q(`SELECT c.relname AS k, has_sequence_privilege($1, c.oid, 'USAGE')::text AS v FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='srca_demo' AND c.relkind='S' ORDER BY 1`, [role])).map((r) => [r.k, 'usage=' + r.v]));
  return out;
}

// What changed between two catalogs: only in A, only in B, or defined differently.
function diff(a, b) {
  const result = {};
  for (const section of Object.keys(a)) {
    const onlyA = []; const onlyB = []; const changed = [];
    for (const k of new Set([...Object.keys(a[section]), ...Object.keys(b[section])])) {
      if (!(k in b[section])) onlyA.push(k);
      else if (!(k in a[section])) onlyB.push(k);
      else if (JSON.stringify(a[section][k]) !== JSON.stringify(b[section][k])) changed.push({ key: k, a: a[section][k], b: b[section][k] });
    }
    if (onlyA.length || onlyB.length || changed.length) result[section] = { onlyA, onlyB, changed };
  }
  return result;
}
module.exports = { catalog, diff };
