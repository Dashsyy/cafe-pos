import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { buildApp } from './app.js';
import { openDb, type Db } from './db.js';
import { MemoryMessageSender } from './messages.js';
import { FakeKhqrProvider } from './khqr/fake.js';
import { REGISTER_COOKIE } from './auth.js';

export interface TestApp {
  app: FastifyInstance;
  db: Db;
  messages: MemoryMessageSender;
  /** Moves the test clock forward. */
  advance(ms: number): void;
  khqr: FakeKhqrProvider;
}

export async function startTestApp(): Promise<TestApp> {
  const db = await openDb();
  const messages = new MemoryMessageSender();
  let offset = 0;
  const khqr = new FakeKhqrProvider();
  const app = await buildApp({ db, messages, now: () => new Date(Date.now() + offset), khqr });
  return { app, db, messages, advance: (ms) => (offset += ms), khqr };
}

export function cookieOf(response: LightMyRequestResponse): string {
  const c = response.cookies.find((x) => x.name === REGISTER_COOKIE);
  if (!c) throw new Error(`No register cookie in response: ${response.statusCode} ${response.body}`);
  return `${REGISTER_COOKIE}=${c.value}`;
}

export interface TestShop {
  cookie: string;
  shopId: string;
  ownerId: string;
  email: string;
}

let counter = 0;

/** Signs up and verifies a shop. The register is left with the owner signed in. */
export async function createShop(t: TestApp, name = 'Shop', pin = '1111'): Promise<TestShop> {
  const email = `owner${++counter}@example.com`;
  const signup = await t.app.inject({
    method: 'POST',
    url: '/api/signup',
    payload: { email, password: 'password123', shopName: name, ownerName: `${name} Owner`, pin },
  });
  if (signup.statusCode !== 201) throw new Error(`signup failed: ${signup.body}`);
  const verify = await t.app.inject({
    method: 'POST',
    url: '/api/signup/verify',
    payload: { email, code: t.messages.lastCode(email, 'verify_email') },
  });
  const state = verify.json();
  return { cookie: cookieOf(verify), shopId: state.shop.id, ownerId: state.currentStaff.id, email };
}

export async function addStaff(t: TestApp, shop: TestShop, name: string, role: 'owner' | 'cashier', pin: string) {
  const res = await t.app.inject({
    method: 'POST',
    url: '/api/staff',
    headers: { cookie: shop.cookie },
    payload: { name, role, pin },
  });
  if (res.statusCode !== 201) throw new Error(`add staff failed: ${res.body}`);
  return res.json() as { id: string; name: string; role: string; active: boolean };
}

export function switchTo(t: TestApp, shop: TestShop, staffId: string, pin: string) {
  return t.app.inject({
    method: 'POST',
    url: '/api/register/switch',
    headers: { cookie: shop.cookie },
    payload: { staffId, pin },
  });
}
