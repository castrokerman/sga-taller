/**
 * Pruebas de activar y desactivar módulos: solo el administrador técnico
 * bloquea y desbloquea compras y el rol «Responsable de compra», y al
 * desbloquear todo sigue como estaba. Datos ficticios sobre PostgreSQL real.
 */
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { hashPassword } from '../src/auth/password.js';
import { DEMO_PASSWORD, ensureFirstAdmin, seedDemoUsers } from '../src/bootstrap.js';
import type { Config } from '../src/config.js';
import { runMigrations } from '../src/db/migrate.js';

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error('Falta TEST_DATABASE_URL');

const config: Config = {
  databaseUrl: url, port: 0, host: '127.0.0.1', cookieSecure: true, cookieName: 'sga_session',
  adminUsername: 'admin', adminPassword: 'ficticio-admin-0001', seedDemo: true, logLevel: 'silent',
  loginRateLimit: 1000,
};

let pool: pg.Pool;
let app: FastifyInstance;
type Cookie = Record<string, string>;
let admin: Cookie;
let almacen: Cookie;
let usuario: Cookie;
let compras: Cookie;
let comprasId: string;
let usuarioId: string;

async function sessionOf(username: string, password = DEMO_PASSWORD): Promise<Cookie> {
  const res = await app.inject({
    method: 'POST', url: '/api/auth/login', headers: { 'x-sga-client': 'web' }, payload: { username, password },
  });
  expect(res.statusCode, res.body).toBe(200);
  return { sga_session: res.cookies.find((c) => c.name === 'sga_session')!.value };
}

const call = (method: 'GET' | 'POST' | 'PUT' | 'PATCH', path: string, cookies: Cookie, payload?: unknown) =>
  app.inject({
    method, url: path, cookies, payload: payload as never,
    headers: { 'x-sga-client': 'web', ...(method !== 'GET' ? { 'idempotency-key': randomUUID() } : {}) },
  });

const me = async (who: Cookie) => (await call('GET', '/api/auth/me', who)).json().user as { roles: string[]; permissions: string[] };

beforeAll(async () => {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  await c.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await c.end();
  await runMigrations(url);
  pool = new pg.Pool({ connectionString: url, max: 6 });
  app = await buildApp({ pool, config });
  await ensureFirstAdmin(pool, config);
  await seedDemoUsers(pool);
  const u = await pool.query(
    `INSERT INTO app_user (username, full_name, password_hash) VALUES ('demo.compras', 'FICTICIO Compras', $1) RETURNING id`,
    [await hashPassword(DEMO_PASSWORD)],
  );
  comprasId = u.rows[0].id;
  await pool.query(`INSERT INTO user_role (user_id, role_id) SELECT $1, id FROM role WHERE code IN ('RESP_COMPRA', 'USUARIO')`, [comprasId]);
  await pool.query(`UPDATE app_user SET must_change_password = false`);
  usuarioId = (await pool.query(`SELECT id FROM app_user WHERE username = 'demo.usuario'`)).rows[0].id;
  [admin, almacen, usuario, compras] = await Promise.all([
    sessionOf('admin', 'ficticio-admin-0001'), sessionOf('demo.almacen'), sessionOf('demo.usuario'), sessionOf('demo.compras'),
  ]);
});

afterAll(async () => {
  await app.close();
  await pool.end();
});

describe('módulo de compras', () => {
  it('empieza activo y solo el administrador técnico lo ve y lo cambia', async () => {
    const m = (await call('GET', '/api/admin/modules', admin)).json().modules;
    expect(m).toEqual([expect.objectContaining({ key: 'purchases', enabled: true, roleHolders: ['FICTICIO Compras'] })]);
    for (const who of [almacen, usuario, compras]) {
      expect((await call('GET', '/api/admin/modules', who)).statusCode).toBe(403);
      expect((await call('PUT', '/api/admin/modules/purchases', who, { enabled: false })).statusCode).toBe(403);
    }
  });

  it('al bloquearlo desaparecen sus permisos y su rol, y su API no responde', async () => {
    const before = (await call('POST', '/api/purchases', usuario, { description: 'FICTICIO Tornillos', quantity: 10 })).json().item;
    expect((await call('PUT', '/api/admin/modules/purchases', admin, { enabled: false })).json()).toEqual({ key: 'purchases', enabled: false });

    expect((await me(compras)).roles).not.toContain('RESP_COMPRA');
    expect((await me(compras)).permissions.some((p) => p.startsWith('purchase.'))).toBe(false);
    expect((await me(usuario)).permissions).not.toContain('purchase.request');

    const r = await call('GET', '/api/purchases', usuario);
    expect(r.statusCode).toBe(403);
    expect(r.json().error).toMatchObject({ code: 'MODULO_DESACTIVADO', message: 'Compras está desactivado por el administrador' });
    expect((await call('POST', '/api/purchases', usuario, { description: 'x', quantity: 1 })).statusCode).toBe(403);
    expect((await call('POST', `/api/purchases/${before.id}/decide`, compras, { approve: true })).statusCode).toBe(403);

    // El rol no se ofrece ni se puede dar, pero quien lo tenía lo conserva.
    const roles = (await call('GET', '/api/admin/roles', admin)).json();
    expect(roles.roles.map((x: { code: string }) => x.code)).not.toContain('RESP_COMPRA');
    expect((await call('PATCH', `/api/admin/users/${usuarioId}`, admin, { roles: ['USUARIO', 'RESP_COMPRA'] })).json().error.code).toBe('MODULO_DESACTIVADO');
    expect((await call('PATCH', `/api/admin/users/${comprasId}`, admin, { roles: ['USUARIO'], fullName: 'FICTICIO Compras (editado)' })).statusCode).toBe(200);
    const kept = (await pool.query(`SELECT r.code FROM user_role ur JOIN role r ON r.id = ur.role_id WHERE ur.user_id = $1 ORDER BY r.code`, [comprasId])).rows.map((x) => x.code);
    expect(kept).toEqual(['RESP_COMPRA', 'USUARIO']);
  });

  it('al desbloquearlo todo sigue como estaba y queda en auditoría', async () => {
    expect((await call('PUT', '/api/admin/modules/purchases', admin, { enabled: true })).statusCode).toBe(200);
    expect((await me(compras)).roles).toContain('RESP_COMPRA');
    const list = (await call('GET', '/api/purchases?scope=all', compras)).json().items;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ status: 'PENDING', description: 'FICTICIO Tornillos' });
    const audit = (await pool.query(`SELECT action FROM audit_log WHERE entity_type = 'module' ORDER BY id`)).rows.map((x) => x.action);
    expect(audit).toEqual(['modulo.desactivado', 'modulo.activado']);
  });
});
