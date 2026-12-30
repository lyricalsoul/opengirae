import type { ClientBase } from "pg";

const MAX_CONNECTIONS = 10;

// makes the database user of the live service, or sets it up again with another password. needs a user that can create others
export async function setUpLiveRole(client: ClientBase, name: string, password: string): Promise<void> {
  const role = client.escapeIdentifier(name);
  const { rows: [{ database }] } = await client.query('SELECT current_database() AS database');
  const { rows: existing } = await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [name]);
  await client.query('BEGIN');
  try {
    if (!existing.length) await client.query(`CREATE ROLE ${role}`);
    // a new one has no powers, and saying so takes having them. whatLiveRoleReaches looks
    await client.query(`ALTER ROLE ${role} LOGIN NOINHERIT CONNECTION LIMIT ${MAX_CONNECTIONS} PASSWORD ${client.escapeLiteral(password)}`);
    for (const limit of [`statement_timeout = '5s'`, `lock_timeout = '3s'`, `idle_in_transaction_session_timeout = '10s'`]) await client.query(`ALTER ROLE ${role} SET ${limit}`);
    await client.query(`GRANT CONNECT ON DATABASE ${client.escapeIdentifier(database)} TO ${role}`);
    await client.query(`GRANT USAGE ON SCHEMA live TO ${role}`);
    await client.query(`GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA live TO ${role}`);
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  }
}

// what it can reach that it shouldn't. an old GRANT to everyone is enough to undo the rest, and nobody remembers those
export async function whatLiveRoleReaches(client: ClientBase, name: string): Promise<string[]> {
  const { rows } = await client.query<{ what: string }>(`
    WITH role AS (SELECT oid, rolsuper, rolbypassrls, rolreplication, rolcreaterole, rolcreatedb FROM pg_roles WHERE rolname = $1)
    SELECT 'table ' || c.oid::regclass AS what FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace, role
      WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f') AND n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname !~ '^pg_'
      AND (has_table_privilege(role.oid, c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') OR has_any_column_privilege(role.oid, c.oid, 'SELECT, INSERT, UPDATE, REFERENCES'))
    UNION ALL
    SELECT 'sequence ' || c.oid::regclass FROM pg_class c, role WHERE c.relkind = 'S' AND has_sequence_privilege(role.oid, c.oid, 'USAGE, SELECT, UPDATE')
    UNION ALL
    SELECT 'a function that runs as someone else: ' || p.oid::regprocedure FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace, role
      WHERE p.prosecdef AND n.nspname <> 'live' AND has_schema_privilege(role.oid, n.oid, 'USAGE') AND has_function_privilege(role.oid, p.oid, 'EXECUTE')
    UNION ALL
    SELECT 'creating things in ' || n.nspname FROM pg_namespace n, role WHERE n.nspname !~ '^pg_' AND has_schema_privilege(role.oid, n.oid, 'CREATE')
    UNION ALL
    SELECT 'the powers of ' || g.rolname FROM pg_auth_members m JOIN pg_roles g ON g.oid = m.roleid JOIN role ON role.oid = m.member
    UNION ALL
    SELECT 'everything, it has powers over the whole server' FROM role WHERE rolsuper OR rolbypassrls OR rolreplication OR rolcreaterole OR rolcreatedb
    ORDER BY 1`, [name]);
  return rows.map(r => r.what);
}
