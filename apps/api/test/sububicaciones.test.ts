/**
 * Sububicaciones: niveles y cajones numerados solo con -01, -02…, creados solos
 * al dar de alta una estantería, un armario o una cajonera.
 * Datos ficticios sobre un PostgreSQL real.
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
let admin: Cookie;

async function sessionOf(username: string, password = DEMO_PASSWORD): Promise<Cookie> {
  const res = await app.inject({
    method: 'POST', url: '/api/auth/login', headers: { 'x-sga-client': 'web' }, payload: { username, password },
  });
  return { sga_session: res.cookies.find((c) => c.name === 'sga_session')!.value };
}

const call = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, cookies: Cookie, payload?: unknown) =>
  app.inject({
    method, url: path, cookies, payload: payload as never,
    headers: { 'x-sga-client': 'web', ...(method === 'POST' ? { 'idempotency-key': randomUUID() } : {}) },
  });

async function loc(segment: string, typeCode: string, parentId?: string) {
  const res = await call('POST', '/api/locations', almacen, { segment, name: `FICTICIO ${segment}`, typeCode, parentId });
  expect(res.statusCode, res.body).toBe(201);
  return res.json().location as { id: string; code: string; segment: string; parentCode: string | null };
}

const codesIn = async (parentId: string) =>
  (await pool.query(`SELECT code, name FROM storage_location WHERE parent_id = $1 ORDER BY code`, [parentId])).rows as Array<{ code: string; name: string }>;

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
  [almacen, usuario, admin] = await Promise.all([sessionOf('demo.almacen'), sessionOf('demo.usuario'), sessionOf('admin', 'ficticio-admin-0001')]);
});

afterAll(async () => {
  await app.close();
  await pool.end();
});

describe('sububicaciones', () => {
  it('cada tipo dice qué se crea dentro y cuántas por defecto', async () => {
    const types = (await call('GET', '/api/location-types', almacen)).json().types as Array<Record<string, unknown>>;
    const by = (code: string) => types.find((t) => t.code === code)!;
    expect(by('ESTANTERIA')).toMatchObject({ childTypeCode: 'NIVEL', defaultChildren: 4, numberOnly: false, segmentPrefix: 'EST' });
    expect(by('ARMARIO')).toMatchObject({ childTypeCode: 'NIVEL', defaultChildren: 4 });
    expect(by('CAJONERA')).toMatchObject({ childTypeCode: 'CAJON', defaultChildren: 5 });
    expect(by('NIVEL')).toMatchObject({ numberOnly: true, segmentPrefix: '', codePrefix: 'NIV' });
    expect(by('CAJON')).toMatchObject({ numberOnly: true, segmentPrefix: '' });
  });

  it('al crear una estantería se crean sus niveles: -01, -02…', async () => {
    const zona = await loc('ALM1', 'ZONA');
    const res = await call('POST', '/api/locations', almacen, { name: 'FICTICIO Estantería', typeCode: 'ESTANTERIA', parentId: zona.id, children: 4 });
    expect(res.statusCode, res.body).toBe(201);
    const est = res.json().location;
    expect(est.code).toBe('ALM1-EST01');
    expect(est.childCodes).toEqual(['ALM1-EST01-01', 'ALM1-EST01-02', 'ALM1-EST01-03', 'ALM1-EST01-04']);
    expect((await codesIn(est.id)).map((x) => x.name)).toEqual(['Nivel 1', 'Nivel 2', 'Nivel 3', 'Nivel 4']);

    // Un nivel más a mano: el siguiente número, sin prefijo.
    const next = (await call('GET', `/api/locations/next-code?parentId=${est.id}&typeCode=NIVEL`, almacen)).json();
    expect(next).toMatchObject({ typePrefix: '', seq: 5, code: 'ALM1-EST01-05' });

    // Las posiciones siguen con su prefijo, dentro del nivel.
    const nivel2 = (await pool.query(`SELECT id FROM storage_location WHERE code = 'ALM1-EST01-02'`)).rows[0].id;
    expect((await loc('POS01', 'POSICION', nivel2)).code).toBe('ALM1-EST01-02-POS01');

    // Sin indicar cuántas, no se crea ninguna.
    const sola = (await call('POST', '/api/locations', almacen, { name: 'FICTICIO Otra', typeCode: 'ESTANTERIA', parentId: zona.id })).json().location;
    expect(sola.code).toBe('ALM1-EST02');
    expect(await codesIn(sola.id)).toEqual([]);
  });

  it('cajonera con cajones, y armario con niveles y un cajón que no choca', async () => {
    const zona = await loc('ALM2', 'ZONA');
    const cjn = (await call('POST', '/api/locations', almacen, { name: 'FICTICIO Cajonera', typeCode: 'CAJONERA', parentId: zona.id, children: 3 })).json().location;
    expect(cjn.childCodes).toEqual(['ALM2-CJN01-01', 'ALM2-CJN01-02', 'ALM2-CJN01-03']);
    expect((await codesIn(cjn.id)).map((x) => x.name)).toEqual(['Cajón 1', 'Cajón 2', 'Cajón 3']);

    const arm = (await call('POST', '/api/locations', almacen, { name: 'FICTICIO Armario', typeCode: 'ARMARIO', parentId: zona.id, children: 2 })).json().location;
    expect(arm.childCodes).toEqual(['ALM2-ARM01-01', 'ALM2-ARM01-02']);
    const cajon = (await call('POST', '/api/locations', almacen, { name: 'FICTICIO Cajón', typeCode: 'CAJON', parentId: arm.id })).json().location;
    expect(cajon.code).toBe('ALM2-ARM01-03');
  });

  it('un tipo sin sububicaciones no las crea, y el usuario estándar no crea ubicaciones', async () => {
    const zona = await loc('ALM3', 'ZONA');
    const r = await call('POST', '/api/locations', almacen, { name: 'FICTICIO Pasillo', typeCode: 'PASILLO', parentId: zona.id, children: 2 });
    expect(r.statusCode).toBe(400);
    expect(r.json().error.code).toBe('SIN_SUBUBICACIONES');
    expect((await call('POST', '/api/locations', usuario, { name: 'x', typeCode: 'ESTANTERIA', parentId: zona.id, children: 2 })).statusCode).toBe(403);
  });

  it('solo el administrador cambia qué sububicaciones lleva un tipo', async () => {
    expect((await call('PATCH', '/api/location-types/PASILLO', almacen, { childTypeCode: 'ESTANTERIA', defaultChildren: 3 })).statusCode).toBe(403);
    expect((await call('PATCH', '/api/location-types/PASILLO', admin, { childTypeCode: 'ESTANTERIA', defaultChildren: 3 })).statusCode).toBe(200);
    const zona = await loc('ALM4', 'ZONA');
    const pas = (await call('POST', '/api/locations', almacen, { name: 'FICTICIO Pasillo', typeCode: 'PASILLO', parentId: zona.id, children: 2 })).json().location;
    expect(pas.childCodes).toEqual(['ALM4-PAS01-EST01', 'ALM4-PAS01-EST02']);
    expect((await call('PATCH', '/api/location-types/PASILLO', admin, { childTypeCode: null })).statusCode).toBe(200);
  });

  it('pasar un tipo a «solo número» recodifica y no deja dos -01 en la misma ubicación', async () => {
    const zona = await loc('ALM5', 'ZONA');
    const arm = (await call('POST', '/api/locations', almacen, { name: 'FICTICIO Armario', typeCode: 'ARMARIO', parentId: zona.id, children: 2 })).json().location;
    // Un cajón con prefijo (como los antiguos) y otro tipo que también acaba en 01.
    await call('PATCH', '/api/location-types/POSICION', admin, { numberOnly: false });
    const pos = (await call('POST', '/api/locations', almacen, { name: 'FICTICIO Posición', typeCode: 'POSICION', parentId: arm.id, seq: 1 })).json().location;
    expect(pos.code).toBe('ALM5-ARM01-POS01');
    const r = await call('PATCH', '/api/location-types/POSICION', admin, { numberOnly: true });
    expect(r.statusCode, r.body).toBe(200);
    expect((await codesIn(arm.id)).map((x) => x.code)).toEqual(['ALM5-ARM01-01', 'ALM5-ARM01-02', 'ALM5-ARM01-03']);
    // Y vuelta atrás.
    expect((await call('PATCH', '/api/location-types/POSICION', admin, { numberOnly: false })).statusCode).toBe(200);
    expect((await codesIn(arm.id)).map((x) => x.code)).toEqual(['ALM5-ARM01-01', 'ALM5-ARM01-02', 'ALM5-ARM01-POS03']);
  });
});
