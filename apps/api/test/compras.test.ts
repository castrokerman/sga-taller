/**
 * Pruebas de las solicitudes de compra (Fase 4): quién pide, quién aprueba,
 * la pre-recepción que se crea al pedir y el paso a «Recibida» cuando llega.
 * Datos ficticios sobre un PostgreSQL real.
 */
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import pg from 'pg';
import { PNG } from 'pngjs';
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
let usuario: Cookie;
let consulta: Cookie;
let almacen: Cookie;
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

const call = (method: 'GET' | 'POST', path: string, cookies: Cookie, payload?: unknown) =>
  app.inject({
    method, url: path, cookies, payload: payload as never,
    headers: { 'x-sga-client': 'web', ...(method !== 'GET' ? { 'idempotency-key': randomUUID() } : {}) },
  });

function png(w: number, h: number): string {
  const img = new PNG({ width: w, height: h });
  img.data.fill(120);
  return PNG.sync.write(img).toString('base64');
}

const unread = async (userId: string) =>
  (await pool.query(`SELECT message FROM notification WHERE user_id = $1 AND purchase_id IS NOT NULL ORDER BY created_at`, [userId])).rows.map((r) => r.message as string);

beforeAll(async () => {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  await c.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await c.end();
  await runMigrations(url);
  pool = new pg.Pool({ connectionString: url, max: 8 });
  app = await buildApp({ pool, config });
  await ensureFirstAdmin(pool, config);
  await seedDemoUsers(pool);
  const u = await pool.query(
    `INSERT INTO app_user (username, full_name, password_hash) VALUES ('demo.compras', 'FICTICIO Responsable de Compra', $1) RETURNING id`,
    [await hashPassword(DEMO_PASSWORD)],
  );
  comprasId = u.rows[0].id;
  await pool.query(`INSERT INTO user_role (user_id, role_id) SELECT $1, id FROM role WHERE code = 'RESP_COMPRA'`, [comprasId]);
  await pool.query(`UPDATE app_user SET must_change_password = false`);
  usuarioId = (await pool.query(`SELECT id FROM app_user WHERE username = 'demo.usuario'`)).rows[0].id;
  [usuario, consulta, almacen, compras] = await Promise.all([
    sessionOf('demo.usuario'), sessionOf('demo.consulta'), sessionOf('demo.almacen'), sessionOf('demo.compras'),
  ]);
});

afterAll(async () => {
  await app.close();
  await pool.end();
});

const nueva = (who: Cookie, extra: Record<string, unknown> = {}) =>
  call('POST', '/api/purchases', who, { description: 'FICTICIO Pipetas de 10 ml', quantity: 50, area: 'LABORATORIO', estimatedPrice: 35.5, ...extra });

describe('solicitudes de compra', () => {
  it('el rol Responsable de compra existe y solo él tramita', async () => {
    const roles = (await pool.query(`SELECT code FROM role WHERE code = 'RESP_COMPRA'`)).rowCount;
    expect(roles).toBe(1);
    const perms = (await pool.query(
      `SELECT r.code FROM role r JOIN role_permission rp ON rp.role_id = r.id JOIN permission p ON p.id = rp.permission_id
        WHERE p.code = 'purchase.manage' ORDER BY r.code`,
    )).rows.map((x) => x.code);
    expect(perms).toEqual(['RESP_COMPRA']);
  });

  it('cualquiera salvo consulta pide; a compras le llega el aviso', async () => {
    expect((await nueva(consulta)).statusCode).toBe(403);
    const r = await nueva(usuario, { reason: 'Para los ensayos de la semana que viene', neededBy: '2099-01-15' });
    expect(r.statusCode, r.body).toBe(201);
    const item = r.json().item;
    expect(item).toMatchObject({ code: 'SOL-000001', status: 'PENDING', area: 'LABORATORIO', quantity: 50, unit: 'ud', estimatedPrice: 35.5 });
    expect((await unread(comprasId)).at(-1)).toContain('Nueva solicitud de compra SOL-000001');
  });

  it('cada uno ve las suyas; compras y almacén ven todas', async () => {
    await nueva(almacen, { description: 'FICTICIO Brocas HSS 6 mm', area: 'TALLER' });
    expect((await call('GET', '/api/purchases', usuario)).json().items).toHaveLength(1);
    expect((await call('GET', '/api/purchases?scope=all', usuario)).json().items).toHaveLength(1);
    expect((await call('GET', '/api/purchases?scope=all', compras)).json().items).toHaveLength(2);
    expect((await call('GET', '/api/purchases?scope=all', almacen)).json().items).toHaveLength(2);
    const otra = (await call('GET', '/api/purchases?scope=all', compras)).json().items.find((x: { area: string }) => x.area === 'TALLER');
    expect((await call('GET', `/api/purchases/${otra.id}`, usuario)).statusCode).toBe(403);
    expect((await call('GET', '/api/purchases/count', compras)).json()).toMatchObject({ toProcess: 2 });
  });

  it('solo compras aprueba; rechazar exige motivo', async () => {
    const id = (await call('GET', '/api/purchases', usuario)).json().items[0].id;
    expect((await call('POST', `/api/purchases/${id}/decide`, almacen, { approve: true })).statusCode).toBe(403);
    expect((await call('POST', `/api/purchases/${id}/decide`, compras, { approve: false })).statusCode).toBe(400);
    const r = await call('POST', `/api/purchases/${id}/decide`, compras, { approve: true });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().item).toMatchObject({ status: 'APPROVED', decidedBy: 'FICTICIO Responsable de Compra' });
    expect((await unread(usuarioId)).at(-1)).toContain('está aprobada');
  });

  it('al pedirla se crea la pre-recepción a nombre de quien la pidió, y al llegar pasa a recibida', async () => {
    const id = (await call('GET', '/api/purchases', usuario)).json().items[0].id;
    const r = await call('POST', `/api/purchases/${id}/order`, compras, { supplier: 'FICTICIO Proveedor', orderRef: 'PO-123', expectedDate: '2099-01-10' });
    expect(r.statusCode, r.body).toBe(200);
    const item = r.json().item;
    expect(item).toMatchObject({ status: 'ORDERED', supplier: 'FICTICIO Proveedor', orderRef: 'PO-123', preReceiptCode: 'PRE-000001' });
    const pre = (await pool.query(`SELECT created_by, status, description, order_ref FROM pre_receipt WHERE id = $1`, [item.preReceiptId])).rows[0];
    expect(pre).toMatchObject({ created_by: usuarioId, status: 'OPEN', order_ref: 'PO-123' });
    expect(pre.description).toContain('Pipetas');
    // Quien la pidió ya no puede cancelarla: está pedida.
    expect((await call('POST', `/api/purchases/${id}/cancel`, usuario, {})).statusCode).toBe(409);

    // El almacén la recibe eligiendo la pre-recepción, como cualquier paquete esperado.
    const loc = await call('POST', '/api/locations', almacen, { code: 'RECEP', name: 'FICTICIO Recepción', typeCode: 'ZONA' });
    expect(loc.statusCode, loc.body).toBe(201);
    const rec = await call('POST', '/api/inbound', almacen, {
      preReceiptId: item.preReceiptId, locationId: loc.json().location.id,
      photos: [{ image: png(40, 30), thumbnail: png(10, 8), width: 40, height: 30 }],
    });
    expect(rec.statusCode, rec.body).toBe(201);
    const after = (await call('GET', `/api/purchases/${id}`, usuario)).json();
    expect(after.item.status).toBe('RECEIVED');
    expect((await unread(comprasId)).at(-1)).toContain('Ha llegado la compra SOL-000001');
  });

  it('quien la pidió cancela mientras no está pedida; compras cancela con motivo y anula lo esperado', async () => {
    const mine = (await nueva(usuario, { description: 'FICTICIO Guantes nitrilo' })).json().item;
    expect((await call('POST', `/api/purchases/${mine.id}/cancel`, usuario, {})).json().item.status).toBe('CANCELLED');

    const other = (await nueva(usuario, { description: 'FICTICIO Cinta kapton' })).json().item;
    await call('POST', `/api/purchases/${other.id}/order`, compras, { supplier: 'FICTICIO RS' });
    expect((await call('POST', `/api/purchases/${other.id}/cancel`, compras, {})).statusCode).toBe(400);
    const c = await call('POST', `/api/purchases/${other.id}/cancel`, compras, { reason: 'Sin stock en el proveedor' });
    expect(c.json().item).toMatchObject({ status: 'CANCELLED', cancelReason: 'Sin stock en el proveedor' });
    const pre = (await pool.query(`SELECT status FROM pre_receipt WHERE id = $1`, [c.json().item.preReceiptId])).rows[0];
    expect(pre.status).toBe('CANCELLED');
    expect((await unread(usuarioId)).at(-1)).toContain('se ha cancelado: Sin stock en el proveedor');

    const audit = await pool.query(`SELECT action FROM audit_log WHERE entity_type = 'purchase_request' ORDER BY id`);
    expect(audit.rows.map((x) => x.action)).toEqual(expect.arrayContaining(['compra.solicitud', 'compra.aprobada', 'compra.pedida', 'compra.cancelada']));
  });

  it('los avisos de compra salen en la campana con su código', async () => {
    const n = (await call('GET', '/api/notifications', compras)).json().notifications;
    const p = n.find((x: { kind: string }) => x.kind === 'purchase');
    expect(p).toMatchObject({ entityType: 'purchase', entityCode: expect.stringMatching(/^SOL-/) });
  });
});
