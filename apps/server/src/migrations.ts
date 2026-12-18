import type { Db } from './db.js';

/**
 * Database changes, applied in order, each one only once.
 * Never edit a migration that has shipped: add a new one.
 */
const migrations: { id: string; sql: string }[] = [
  {
    id: '001_accounts_shops_staff',
    sql: `
      -- The limited role that shop data is read through (see withShop in db.ts).
      do $$ begin
        if not exists (select from pg_roles where rolname = 'cafe_app') then
          create role cafe_app nologin;
        end if;
      end $$;
      grant cafe_app to current_user;
      grant usage on schema public to cafe_app;

      -- Owner logins (FR-01). Not shop data: only server code reads these.
      create table accounts (
        id uuid primary key default gen_random_uuid(),
        email text not null unique,
        password_hash text not null,
        verified_at timestamptz,
        created_at timestamptz not null default now()
      );

      -- One-time codes for email checks and password resets. Stored hashed.
      create table verification_codes (
        id uuid primary key default gen_random_uuid(),
        account_id uuid not null references accounts(id) on delete cascade,
        purpose text not null check (purpose in ('verify_email', 'reset_password')),
        code_hash text not null,
        attempts int not null default 0,
        expires_at timestamptz not null,
        used_at timestamptz,
        created_at timestamptz not null default now()
      );
      create index verification_codes_account on verification_codes(account_id, purpose);

      -- One shop per owner (FR-01).
      create table shops (
        id uuid primary key default gen_random_uuid(),
        owner_account_id uuid not null unique references accounts(id) on delete cascade,
        name text not null,
        created_at timestamptz not null default now()
      );

      -- Staff (FR-02). Never deleted, only turned off, so past sales keep their name.
      create table staff (
        id uuid primary key default gen_random_uuid(),
        shop_id uuid not null references shops(id) on delete cascade,
        name text not null,
        role text not null check (role in ('owner', 'cashier')),
        pin_hash text not null,
        active boolean not null default true,
        failed_pin_attempts int not null default 0,
        locked_until timestamptz,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now()
      );
      create index staff_shop on staff(shop_id);

      -- A device logged in as a register, and who is using it now (FR-03).
      create table register_sessions (
        id uuid primary key default gen_random_uuid(),
        shop_id uuid not null references shops(id) on delete cascade,
        token_hash text not null unique,
        current_staff_id uuid references staff(id),
        created_at timestamptz not null default now(),
        last_seen_at timestamptz not null default now(),
        revoked_at timestamptz
      );

      -- Row-level security: through cafe_app, a shop sees only its own rows (NFR-10).
      alter table shops enable row level security;
      create policy shop_isolation on shops
        using (id = nullif(current_setting('app.shop_id', true), '')::uuid);
      grant select, update on shops to cafe_app;

      alter table staff enable row level security;
      create policy shop_isolation on staff
        using (shop_id = nullif(current_setting('app.shop_id', true), '')::uuid)
        with check (shop_id = nullif(current_setting('app.shop_id', true), '')::uuid);
      -- No delete: staff are turned off, never removed.
      grant select, insert, update on staff to cafe_app;
    `,
  },
];

export async function migrate(db: Db): Promise<void> {
  await db.query(`create table if not exists schema_migrations (
    id text primary key,
    applied_at timestamptz not null default now()
  )`);
  const done = new Set((await db.query<{ id: string }>('select id from schema_migrations')).map((r) => r.id));
  for (const m of migrations) {
    if (done.has(m.id)) continue;
    await db.transaction(async (tx) => {
      await tx.exec(m.sql);
      await tx.query('insert into schema_migrations (id) values ($1)', [m.id]);
    });
  }
}
