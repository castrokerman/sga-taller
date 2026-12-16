/**
 * Pruebas de la vista frontal (rama labo-organizador): ver la estantería con
 * sus baldas y contenedores, y que solo los perfiles de administración puedan
 * cambiar medidas y estructura. Datos ficticios sobre un PostgreSQL real.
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
let admin: Cookie;

async function sessionOf(username: string, password = DEMO_PASSWORD): Promise<Cookie> {
  const res = await app.inject({
    method: 'POST', url: '/api/auth/login', headers: { 'x-sga-client': 'web' }, payload: { username, password },
  });
  expect(res.statusCode).toBe(200);
  return { sga_session: res.cookies.find((c) => c.name === 'sga_session')!.value };
}

const call = (method: 'GET' | 'POST' | 'PUT' | 'PATCH', path: string, cookies: Cookie, payload?: unknown) =>
  app.inject({
    method, url: path, cookies, payload: payload as never,
    headers: { 'x-sga-client': 'web', ...(method !== 'GET' ? { 'idempotency-key': randomUUID() } : {}) },
  });

async function newLocation(code: string, typeCode: string, parentId?: string) {
  const res = await call('POST', '/api/locations', almacen, { code, name: `FICTICIO ${code}`, typeCode, parentId });
  expect(res.statusCode, res.body).toBe(201);
  return res.json().location as { id: string; code: string };
}

let est: { id: string };
let n01: { id: string };
let n02: { id: string };
let palet: { id: string; code: string };
let caja: { id: string; code: string };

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
  await pool.query(`UPDATE app_user SET must_change_password = false`);
  [almacen, usuario, proyecto, consulta, admin] = await Promise.all([
    sessionOf('demo.almacen'), sessionOf('demo.usuario'), sessionOf('demo.proyecto'), sessionOf('demo.consulta'),
    sessionOf('admin', 'ficticio-admin-0001'),
  ]);
  const zona = await newLocation('VF', 'ZONA');
  est = await newLocation('VF-E01', 'ESTANTERIA', zona.id);
  n01 = await newLocation('VF-E01-N01', 'NIVEL', est.id);
  n02 = await newLocation('VF-E01-N02', 'NIVEL', est.id);
  const p = await call('POST', '/api/containers', almacen, { typeCode: 'PALET', quantity: 1, locationId: n01.id });
  expect(p.statusCode, p.body).toBe(201);
  palet = p.json().containers[0];
  const k = await call('POST', '/api/containers', almacen, { typeCode: 'CAJA', quantity: 1, locationId: n02.id });
  expect(k.statusCode, k.body).toBe(201);
  caja = k.json().containers[0];
});

afterAll(async () => {
  await app.close();
  await pool.end();
});

describe('vista frontal', () => {
  it('cada tipo trae su plantilla y cada contenedor las medidas de su tipo', async () => {
    const v = (await call('GET', `/api/locations/${est.id}/front-view`, consulta)).json();
    expect(v.location).toMatchObject({ frontView: 'RACK', uprights: [] });
    expect(v.children.map((x: { id: string }) => x.id)).toEqual([n01.id, n02.id]);
    const pal = v.containers.find((x: { id: string }) => x.id === palet.id);
    expect(pal).toMatchObject({ locationId: n01.id, widthCm: 120, heightCm: 100, frameX: null, ownSize: false });
    expect(v.containers.find((x: { id: string }) => x.id === caja.id)).toMatchObject({ widthCm: 40, heightCm: 30 });
    expect(v.canEdit).toBe(false);
  });

  it('el usuario estándar, el responsable de proyecto y el de consulta solo pueden verla', async () => {
    for (const who of [usuario, proyecto, consulta]) {
      expect((await call('GET', `/api/locations/${est.id}/front-view`, who)).json().canEdit).toBe(false);
      const r = await call('PUT', `/api/locations/${est.id}/front-view`, who, { widthCm: 270 });
      expect(r.statusCode).toBe(403);
      expect((await call('PUT', '/api/container-types/PALET/size', who, { widthCm: 80, heightCm: 100 })).statusCode).toBe(403);
      expect((await call('PUT', '/api/location-types/ARMARIO/front-view', who, { frontView: 'RACK' })).statusCode).toBe(403);
    }
  });

  it('administración cambia medidas, puntales, baldas y contenedores, y queda en auditoría', async () => {
    expect((await call('GET', `/api/locations/${est.id}/front-view`, admin)).json().canEdit).toBe(true);
    const r = await call('PUT', `/api/locations/${est.id}/front-view`, almacen, {
      widthCm: 270, heightCm: 250, depthCm: 110, uprights: [135],
      children: [{ id: n01.id, frameY: 0 }, { id: n02.id, frameY: 150, frameX: 0, widthCm: 135 }],
      containers: [{ id: palet.id, frameX: 5, frameY: 0 }, { id: caja.id, widthCm: 60, heightCm: 40 }],
    });
    expect(r.statusCode, r.body).toBe(200);
    const v = r.json();
    expect(v.location).toMatchObject({ widthCm: 270, heightCm: 250, depthCm: 110, uprights: [135] });
    expect(v.children.find((x: { id: string }) => x.id === n02.id)).toMatchObject({ frameY: 150, frameX: 0, widthCm: 135 });
    expect(v.containers.find((x: { id: string }) => x.id === caja.id)).toMatchObject({ widthCm: 60, heightCm: 40, ownSize: true });

    const audit = await pool.query(`SELECT after_data FROM audit_log WHERE action = 'ubicacion.vista_frontal' AND entity_id = $1`, [est.id]);
    expect(audit.rowCount).toBe(1);
    expect(audit.rows[0].after_data.uprights).toEqual([135]);

    // null quita la medida y vuelve a la automática; 0 es una posición válida.
    const r2 = await call('PUT', `/api/locations/${est.id}/front-view`, admin, { children: [{ id: n02.id, frameX: null, widthCm: null }] });
    expect(r2.json().children.find((x: { id: string }) => x.id === n02.id)).toMatchObject({ frameX: null, widthCm: null, frameY: 150 });
  });

  it('rechaza puntales fuera de la estantería y elementos que no son de dentro', async () => {
    expect((await call('PUT', `/api/locations/${est.id}/front-view`, admin, { uprights: [300] })).statusCode).toBe(400);
    expect((await call('PUT', `/api/locations/${n01.id}/front-view`, admin, { children: [{ id: n02.id, frameY: 10 }] })).statusCode).toBe(400);
    const otra = await newLocation('VF-E02', 'ESTANTERIA');
    expect((await call('PUT', `/api/locations/${otra.id}/front-view`, admin, { containers: [{ id: palet.id, frameX: 0 }] })).statusCode).toBe(400);
  });

  it('al mover un contenedor a otra ubicación pierde su sitio en el dibujo', async () => {
    const before = (await call('GET', `/api/locations/${est.id}/front-view`, consulta)).json();
    expect(before.containers.find((x: { id: string }) => x.id === palet.id).frameX).toBe(5);
    await pool.query(`UPDATE container SET location_id = $2 WHERE id = $1`, [palet.id, n02.id]);
    const after = (await call('GET', `/api/locations/${est.id}/front-view`, consulta)).json();
    expect(after.containers.find((x: { id: string }) => x.id === palet.id)).toMatchObject({ locationId: n02.id, frameX: null, frameY: null });
  });

  it('administración cambia la plantilla de un tipo y las medidas por defecto de un contenedor', async () => {
    expect((await call('PUT', '/api/location-types/AREA/front-view', admin, { frontView: 'SHELF' })).statusCode).toBe(200);
    expect((await call('PUT', '/api/container-types/BANDEJA/size', almacen, { widthCm: 65, heightCm: 12 })).json().type)
      .toMatchObject({ widthCm: 65, heightCm: 12 });
    const t = (await call('GET', '/api/front-view/types', consulta)).json();
    expect(t.locationTypes.find((x: { code: string }) => x.code === 'AREA').frontView).toBe('SHELF');
  });
});
