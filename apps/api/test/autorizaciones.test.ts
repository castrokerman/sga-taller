/**
 * Pruebas de las autorizaciones para usar lo reservado (Fase 4): pedir,
 * decidir quién puede, usar lo autorizado, caducar, cancelar, y que la reserva
 * viaje con el contenido al trasladarlo. Datos ficticios sobre PostgreSQL real.
 */
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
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
let almacen: Cookie;
let usuario: Cookie;
let proyecto: Cookie;
let consulta: Cookie;
const ids: Record<string, string> = {};

async function sessionOf(username: string): Promise<Cookie> {
  const res = await app.inject({
    method: 'POST', url: '/api/auth/login', headers: { 'x-sga-client': 'web' }, payload: { username, password: DEMO_PASSWORD },
  });
  expect(res.statusCode, res.body).toBe(200);
  return { sga_session: res.cookies.find((c) => c.name === 'sga_session')!.value };
}

const call = (method: 'GET' | 'POST' | 'PUT' | 'PATCH', path: string, cookies: Cookie, payload?: unknown) =>
  app.inject({
    method, url: path, cookies, payload: payload as never,
    headers: { 'x-sga-client': 'web', ...(method !== 'GET' ? { 'idempotency-key': randomUUID() } : {}) },
  });

let location: string;
let cajaProyecto: string; // contenedor del proyecto
let cajaPersona: string; // material reservado para demo.proyecto (persona)
let cajaDestino: string;
let material: string;
let prj: string;

const balance = async (containerId: string) =>
  (await pool.query(`SELECT id, quantity::float AS q FROM stock_balance WHERE container_id = $1 AND material_id = $2`, [containerId, material])).rows[0];
const reservedIn = async (containerId: string) =>
  (await pool.query(
    `SELECT coalesce(sum(a.quantity), 0)::float AS q FROM stock_allocation a JOIN stock_balance b ON b.id = a.stock_balance_id
      WHERE b.container_id = $1 AND b.material_id = $2 AND a.availability = 'RESTRICTED'`, [containerId, material],
  )).rows[0].q as number;
const lastNotice = async (username: string) =>
  (await pool.query(
    `SELECT message FROM notification WHERE user_id = $1 AND withdrawal_request_id IS NOT NULL ORDER BY created_at DESC LIMIT 1`, [ids[username]],
  )).rows[0]?.message as string | undefined;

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
  await pool.query(`UPDATE app_user SET must_change_password = false`);
  [almacen, usuario, proyecto, consulta] = (await Promise.all(
    ['demo.almacen', 'demo.usuario', 'demo.proyecto', 'demo.consulta'].map(sessionOf),
  )) as [Cookie, Cookie, Cookie, Cookie];
  for (const u of (await pool.query(`SELECT id, username FROM app_user`)).rows) ids[u.username] = u.id;

  location = (await call('POST', '/api/locations', almacen, { code: 'AUT', name: 'FICTICIO Zona', typeCode: 'ZONA' })).json().location.id;
  const mk = async () => (await call('POST', '/api/containers', almacen, { typeCode: 'CAJA', locationId: location })).json().containers[0].id as string;
  [cajaProyecto, cajaPersona, cajaDestino] = [await mk(), await mk(), await mk()];
  const family = (await call('GET', '/api/material-families', almacen)).json().families[0].id;
  material = (await call('POST', '/api/materials', almacen, { description: 'FICTICIO Conector M8', familyId: family, unitCode: 'ud' })).json().material.id;
  prj = (await call('POST', '/api/projects', almacen, { code: 'PRJ-AUT', name: 'FICTICIO Banco', responsibleIds: [ids['demo.proyecto']] })).json().id;

  expect((await call('PUT', `/api/containers/${cajaProyecto}/project`, almacen, { projectId: prj })).statusCode).toBe(200);
  expect((await call('POST', '/api/stock/receipt', almacen, { materialId: material, containerId: cajaProyecto, quantity: 10 })).statusCode).toBe(201);
  // 6 reservadas para demo.proyecto como persona, 4 libres.
  expect((await call('POST', '/api/stock/receipt', almacen, { materialId: material, containerId: cajaPersona, quantity: 6, responsibleUserId: ids['demo.proyecto'] })).statusCode).toBe(201);
  expect((await call('POST', '/api/stock/receipt', almacen, { materialId: material, containerId: cajaPersona, quantity: 4 })).statusCode).toBe(201);
});

afterAll(async () => {
  await app.close();
  await pool.end();
});

describe('autorizaciones para usar lo reservado', () => {
  it('lo de un contenedor de proyecto: se bloquea, se pide, decide su responsable y se usa lo autorizado', async () => {
    const bal = await balance(cajaProyecto);
    const blocked = await call('POST', '/api/stock/withdraw', usuario, { balanceId: bal.id, quantity: 2 });
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().error).toMatchObject({ code: 'MATERIAL_RESERVADO' });
    expect(blocked.json().error.message).toContain('pedirles autorización');

    expect((await call('POST', '/api/authorizations', consulta, { balanceId: bal.id, quantity: 2, reason: 'x' })).statusCode).toBe(403);
    const r = await call('POST', '/api/authorizations', usuario, { balanceId: bal.id, quantity: 5, reason: 'Montaje del útil de pruebas' });
    expect(r.statusCode, r.body).toBe(201);
    const id = r.json().id;
    expect(await lastNotice('demo.proyecto')).toContain('pide autorización para usar 5 ud de FICTICIO Conector M8');

    // No decide quien no es responsable del proyecto, ni quien la pidió.
    expect((await call('POST', `/api/authorizations/${id}/decide`, almacen, { approve: true })).statusCode).toBe(403);
    expect((await call('POST', `/api/authorizations/${id}/decide`, usuario, { approve: true })).statusCode).toBe(403);
    expect((await call('GET', '/api/authorizations?scope=todo', proyecto)).json().toDecide).toBe(1);

    const d = await call('POST', `/api/authorizations/${id}/decide`, proyecto, { approve: true, quantity: 3, comment: 'Solo 3, el resto lo necesitamos' });
    expect(d.statusCode, d.body).toBe(200);
    expect(d.json().item).toMatchObject({ status: 'PARTIALLY_APPROVED', quantityAuthorized: 3, decidedBy: 'FICTICIO Responsable de Proyecto' });
    expect(await lastNotice('demo.usuario')).toContain('Autorizado en parte: puedes usar 3 ud');

    // Usa 2; luego no puede usar 2 más (solo queda 1 autorizada).
    expect((await call('POST', '/api/stock/withdraw', usuario, { balanceId: bal.id, quantity: 2 })).statusCode).toBe(200);
    const more = await call('POST', '/api/stock/withdraw', usuario, { balanceId: bal.id, quantity: 2 });
    expect(more.statusCode).toBe(403);
    expect((await call('POST', '/api/stock/withdraw', usuario, { balanceId: bal.id, quantity: 1 })).statusCode).toBe(200);
    const done = (await call('GET', `/api/authorizations/${id}`, usuario)).json().item;
    expect(done).toMatchObject({ status: 'FULFILLED', quantityUsed: 3 });
    expect((await balance(cajaProyecto)).q).toBe(7);
  });

  it('lo reservado para una persona: decide esa persona (o almacén); al usarlo deja de estar reservado', async () => {
    const bal = await balance(cajaPersona);
    expect(await reservedIn(cajaPersona)).toBe(6);
    // Lo libre (4) se puede sacar sin pedir nada; más no.
    const r = await call('POST', '/api/stock/withdraw', usuario, { balanceId: bal.id, quantity: 6 });
    expect(r.statusCode).toBe(409);
    expect(r.json().error).toMatchObject({ code: 'MATERIAL_RESTRINGIDO' });
    expect(r.json().error.message).toContain('Solo 4 ud están libres');

    const id = (await call('POST', '/api/authorizations', usuario, { balanceId: bal.id, quantity: 2, reason: 'Reparación urgente' })).json().id;
    expect((await call('POST', `/api/authorizations/${id}/decide`, consulta, { approve: true })).statusCode).toBe(403);
    expect((await call('GET', '/api/authorizations?scope=todo', almacen)).json().toDecide).toBe(1);
    expect((await call('POST', `/api/authorizations/${id}/decide`, proyecto, { approve: false })).statusCode).toBe(400);
    expect((await call('POST', `/api/authorizations/${id}/decide`, proyecto, { approve: true })).json().item.status).toBe('APPROVED');

    // 4 libres + 2 autorizadas = 6.
    expect((await call('POST', '/api/stock/withdraw', usuario, { balanceId: bal.id, quantity: 6 })).statusCode).toBe(200);
    expect((await balance(cajaPersona)).q).toBe(4);
    expect(await reservedIn(cajaPersona)).toBe(4);
  });

  it('al trasladar, lo reservado viaja con el contenido', async () => {
    const bal = await balance(cajaPersona);
    // La persona para la que está reservado se lo lleva a otra caja.
    const t = await call('POST', '/api/stock/transfer', proyecto, { balanceId: bal.id, quantity: 3, toContainerId: cajaDestino });
    expect(t.statusCode, t.body).toBe(200);
    expect(await reservedIn(cajaPersona)).toBe(1);
    expect(await reservedIn(cajaDestino)).toBe(3);
    const dest = await pool.query(
      `SELECT a.responsible_user_id FROM stock_allocation a JOIN stock_balance b ON b.id = a.stock_balance_id WHERE b.container_id = $1`, [cajaDestino],
    );
    expect(dest.rows[0].responsible_user_id).toBe(ids['demo.proyecto']);
    // En el destino sigue reservado para esa persona: otro no lo saca.
    expect((await call('POST', '/api/stock/withdraw', usuario, { balanceId: (await balance(cajaDestino)).id, quantity: 1 })).statusCode).toBe(409);
  });

  it('rechazar exige motivo y avisa; cancelar y caducar cierran la autorización', async () => {
    const bal = await balance(cajaDestino);
    const a = (await call('POST', '/api/authorizations', usuario, { balanceId: bal.id, quantity: 1, reason: 'Prueba' })).json().id;
    expect((await call('POST', `/api/authorizations/${a}/decide`, proyecto, { approve: false, comment: 'Lo usamos mañana' })).json().item.status).toBe('REJECTED');
    expect(await lastNotice('demo.usuario')).toContain('No se ha autorizado');

    const b = (await call('POST', '/api/authorizations', usuario, { balanceId: bal.id, quantity: 1, reason: 'Prueba 2' })).json().id;
    expect((await call('POST', `/api/authorizations/${b}/cancel`, proyecto)).statusCode).toBe(403);
    expect((await call('POST', `/api/authorizations/${b}/cancel`, usuario)).json().item.status).toBe('CANCELLED');

    const c = (await call('POST', '/api/authorizations', usuario, { balanceId: bal.id, quantity: 1, reason: 'Prueba 3' })).json().id;
    await call('POST', `/api/authorizations/${c}/decide`, proyecto, { approve: true });
    await pool.query(`UPDATE withdrawal_request SET expires_at = now() - interval '1 minute' WHERE id = $1`, [c]);
    expect((await call('POST', '/api/stock/withdraw', usuario, { balanceId: bal.id, quantity: 1 })).statusCode).toBe(409);
    expect((await call('GET', `/api/authorizations/${c}`, usuario)).json().item.status).toBe('EXPIRED');
  });

  it('no se pide lo que no está reservado; todo queda en auditoría y en la campana', async () => {
    const libre = (await call('POST', '/api/containers', almacen, { typeCode: 'CAJA', locationId: location })).json().containers[0].id;
    await call('POST', '/api/stock/receipt', almacen, { materialId: material, containerId: libre, quantity: 2 });
    const r = await call('POST', '/api/authorizations', usuario, { balanceId: (await balance(libre)).id, quantity: 1, reason: 'x' });
    expect(r.json().error.code).toBe('NO_HACE_FALTA');

    const actions = (await pool.query(`SELECT DISTINCT action FROM audit_log WHERE entity_type = 'withdrawal_request'`)).rows.map((x) => x.action);
    expect(actions).toEqual(expect.arrayContaining(['autorizacion.solicitud', 'autorizacion.aprobada', 'autorizacion.rechazada', 'autorizacion.cancelada']));
    const n = (await call('GET', '/api/notifications?all=true', proyecto)).json().notifications.find((x: { kind: string }) => x.kind === 'authorization');
    expect(n).toMatchObject({ entityType: 'authorization', entityCode: expect.stringMatching(/^AUT-/) });
  });
});
