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
  {
    id: '002_products_options_audit',
    sql: `
      -- KH-01: each shop has one main currency, and a riel-per-dollar rate the owner sets.
      alter table shops add column currency text not null default 'USD' check (currency in ('USD', 'KHR'));
      alter table shops add column khr_per_usd int not null default 4100 check (khr_per_usd between 1 and 100000);

      -- Product photos, stored in the database (small, resized before upload).
      create table photos (
        id uuid primary key default gen_random_uuid(),
        shop_id uuid not null references shops(id) on delete cascade,
        content_type text not null check (content_type in ('image/jpeg', 'image/png', 'image/webp')),
        data bytea not null,
        created_at timestamptz not null default now()
      );
      create index photos_shop on photos(shop_id);

      -- FR-05: products. Price is a whole number in the shop's currency (cents or riel).
      create table products (
        id uuid primary key default gen_random_uuid(),
        shop_id uuid not null references shops(id) on delete cascade,
        name_km text not null default '',
        name_en text not null default '',
        category text not null check (category in ('coffee', 'tea', 'fruit', 'food')),
        price integer not null check (price between 0 and 1000000000),
        photo_id uuid references photos(id) on delete set null,
        archived_at timestamptz,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now(),
        check (name_km <> '' or name_en <> '')
      );
      create index products_shop on products(shop_id);

      -- FR-07: option groups ("Size": pick one; "Extras": pick any) and their choices.
      create table option_groups (
        id uuid primary key default gen_random_uuid(),
        shop_id uuid not null references shops(id) on delete cascade,
        product_id uuid not null references products(id) on delete cascade,
        name_km text not null default '',
        name_en text not null default '',
        kind text not null check (kind in ('one', 'many')),
        position int not null,
        check (name_km <> '' or name_en <> '')
      );
      create index option_groups_product on option_groups(product_id);

      create table product_options (
        id uuid primary key default gen_random_uuid(),
        shop_id uuid not null references shops(id) on delete cascade,
        group_id uuid not null references option_groups(id) on delete cascade,
        name_km text not null default '',
        name_en text not null default '',
        -- Added to the product price. Can be negative, such as a smaller size.
        price_delta integer not null default 0 check (price_delta between -1000000000 and 1000000000),
        position int not null,
        check (name_km <> '' or name_en <> '')
      );
      create index product_options_group on product_options(group_id);

      -- NFR-13: who changed what, when. Rows can be added and read, never changed or deleted.
      create table audit_log (
        id uuid primary key default gen_random_uuid(),
        shop_id uuid not null references shops(id) on delete cascade,
        staff_id uuid references staff(id),
        staff_name text not null,
        action text not null,
        entity_id uuid,
        details jsonb not null default '{}',
        reason text,
        created_at timestamptz not null default now()
      );
      create index audit_log_shop on audit_log(shop_id, created_at);

      alter table photos enable row level security;
      alter table products enable row level security;
      alter table option_groups enable row level security;
      alter table product_options enable row level security;
      alter table audit_log enable row level security;
      create policy shop_isolation on photos
        using (shop_id = nullif(current_setting('app.shop_id', true), '')::uuid)
        with check (shop_id = nullif(current_setting('app.shop_id', true), '')::uuid);
      create policy shop_isolation on products
        using (shop_id = nullif(current_setting('app.shop_id', true), '')::uuid)
        with check (shop_id = nullif(current_setting('app.shop_id', true), '')::uuid);
      create policy shop_isolation on option_groups
        using (shop_id = nullif(current_setting('app.shop_id', true), '')::uuid)
        with check (shop_id = nullif(current_setting('app.shop_id', true), '')::uuid);
      create policy shop_isolation on product_options
        using (shop_id = nullif(current_setting('app.shop_id', true), '')::uuid)
        with check (shop_id = nullif(current_setting('app.shop_id', true), '')::uuid);
      create policy shop_isolation on audit_log
        using (shop_id = nullif(current_setting('app.shop_id', true), '')::uuid)
        with check (shop_id = nullif(current_setting('app.shop_id', true), '')::uuid);

      grant select, insert, delete on photos to cafe_app;
      -- Products are archived, never deleted.
      grant select, insert, update on products to cafe_app;
      grant select, insert, update, delete on option_groups, product_options to cafe_app;
      grant select, insert on audit_log to cafe_app;
    `,
  },
  {
    id: '003_vat_and_discount_limit',
    sql: `
      -- KH-05: VAT is off, or 10% included in prices.
      alter table shops add column vat text not null default 'off' check (vat in ('off', 'included10'));
      -- FR-12: the biggest discount a cashier may give, in percent. Owners have no limit.
      alter table shops add column cashier_max_discount_percent int not null default 20
        check (cashier_max_discount_percent between 0 and 100);
    `,
  },
  {
    id: '004_registers_sales_payments_refunds',
    sql: `
      -- KH-06: tax number printed on receipts of VAT-registered shops, and English on receipts.
      alter table shops add column tin text not null default '';
      alter table shops add column receipt_english boolean not null default true;

      -- Each device that logs in becomes a register with a short code (A, B, ...).
      -- Receipt numbers count up per register, so two registers never clash, even offline.
      create table registers (
        id uuid primary key default gen_random_uuid(),
        shop_id uuid not null references shops(id) on delete cascade,
        device_id text not null,
        code text not null,
        next_number int not null default 1,
        created_at timestamptz not null default now(),
        unique (shop_id, device_id),
        unique (shop_id, code)
      );
      alter table register_sessions add column register_id uuid references registers(id);

      -- A completed sale. Never changed after it is saved (FR-15): corrections are voids and refunds.
      -- The id comes from the device, so sending the same sale twice saves it once (NFR-05).
      create table sales (
        id uuid primary key,
        shop_id uuid not null references shops(id) on delete cascade,
        register_id uuid not null references registers(id),
        number int not null check (number > 0),
        receipt_no text not null,
        staff_id uuid not null references staff(id),
        staff_name text not null,
        currency text not null check (currency in ('USD', 'KHR')),
        khr_per_usd int not null,
        vat text not null,
        tin text not null,
        subtotal int not null,
        line_discounts int not null,
        sale_discount int not null,
        sale_discount_kind text,
        sale_discount_value int,
        sale_discount_reason text,
        total int not null check (total >= 0),
        tax int not null,
        created_at timestamptz not null default now(),
        unique (register_id, number)
      );
      create index sales_shop_time on sales(shop_id, created_at desc);

      create table sale_lines (
        id uuid primary key default gen_random_uuid(),
        shop_id uuid not null references shops(id) on delete cascade,
        sale_id uuid not null references sales(id) on delete cascade,
        position int not null,
        product_id uuid references products(id),
        name_km text not null,
        name_en text not null,
        category text not null,
        options jsonb not null,
        quantity int not null check (quantity > 0),
        unit_price int not null,
        gross int not null,
        discount int not null,
        discount_kind text,
        discount_value int,
        discount_reason text,
        net int not null,
        -- The line's share of the total after the whole-sale discount. Used for refunds.
        final int not null,
        note text not null default ''
      );
      create index sale_lines_sale on sale_lines(sale_id);

      -- FR-16, KH-02: cash received in dollars and riel, and the change given.
      create table payments (
        id uuid primary key default gen_random_uuid(),
        shop_id uuid not null references shops(id) on delete cascade,
        sale_id uuid not null unique references sales(id) on delete cascade,
        method text not null check (method in ('cash')),
        received_usd int not null check (received_usd >= 0),
        received_khr int not null check (received_khr >= 0),
        change_mode text not null check (change_mode in ('usd', 'khr', 'mixed')),
        change_usd int not null check (change_usd >= 0),
        change_khr int not null check (change_khr >= 0),
        created_at timestamptz not null default now()
      );

      -- FR-15: a void cancels a whole sale. Who, when and why are kept for good.
      create table sale_voids (
        id uuid primary key default gen_random_uuid(),
        shop_id uuid not null references shops(id) on delete cascade,
        sale_id uuid not null unique references sales(id) on delete cascade,
        staff_id uuid not null references staff(id),
        staff_name text not null,
        reason text not null check (reason <> ''),
        created_at timestamptz not null default now()
      );

      -- FR-15: a refund gives money back for some or all items.
      create table refunds (
        id uuid primary key default gen_random_uuid(),
        shop_id uuid not null references shops(id) on delete cascade,
        sale_id uuid not null references sales(id) on delete cascade,
        staff_id uuid not null references staff(id),
        staff_name text not null,
        reason text not null check (reason <> ''),
        amount int not null check (amount >= 0),
        created_at timestamptz not null default now()
      );
      create index refunds_sale on refunds(sale_id);
      create table refund_lines (
        id uuid primary key default gen_random_uuid(),
        shop_id uuid not null references shops(id) on delete cascade,
        refund_id uuid not null references refunds(id) on delete cascade,
        sale_line_id uuid not null references sale_lines(id),
        quantity int not null check (quantity > 0),
        amount int not null check (amount >= 0)
      );

      alter table registers enable row level security;
      alter table sales enable row level security;
      alter table sale_lines enable row level security;
      alter table payments enable row level security;
      alter table sale_voids enable row level security;
      alter table refunds enable row level security;
      alter table refund_lines enable row level security;
      do $$
      declare t text;
      begin
        foreach t in array array['registers', 'sales', 'sale_lines', 'payments', 'sale_voids', 'refunds', 'refund_lines'] loop
          execute format(
            'create policy shop_isolation on %I
               using (shop_id = nullif(current_setting(''app.shop_id'', true), '''')::uuid)
               with check (shop_id = nullif(current_setting(''app.shop_id'', true), '''')::uuid)', t);
        end loop;
      end $$;

      grant select, update on registers to cafe_app;
      -- Sales and everything about them can be added and read, never changed or deleted.
      grant select, insert on sales, sale_lines, payments, sale_voids, refunds, refund_lines to cafe_app;
    `,
  },
  {
    // NFR-04, NFR-05: cash sales made without internet and sent later.
    id: '005_offline_sales',
    sql: `
      -- created_at is when the sale was made (the register's clock); received_at is when the server got it.
      alter table sales add column offline boolean not null default false;
      alter table sales add column received_at timestamptz not null default now();
      -- Things for the owner to check, such as prices that changed while the register was offline.
      alter table sales add column review_flags text[] not null default '{}';

      -- An owner marks a flagged sale as checked. The sale itself is never changed.
      create table sale_reviews (
        sale_id uuid primary key references sales(id) on delete cascade,
        shop_id uuid not null references shops(id) on delete cascade,
        staff_id uuid not null references staff(id),
        staff_name text not null,
        created_at timestamptz not null default now()
      );
      alter table sale_reviews enable row level security;
      create policy shop_isolation on sale_reviews
        using (shop_id = nullif(current_setting('app.shop_id', true), '')::uuid)
        with check (shop_id = nullif(current_setting('app.shop_id', true), '')::uuid);
      grant select, insert on sale_reviews to cafe_app;
    `,
  },
  {
    // FR-29: a tablet or phone paired with a register, to show the order to customers.
    // Like register_sessions, these are looked up by their secret before the shop is known,
    // so every query here also names the shop or register.
    id: '006_customer_displays',
    sql: `
      -- A short code shown on the register for 10 minutes. Only its hash is kept.
      create table display_pairings (
        code_hash text primary key,
        shop_id uuid not null references shops(id) on delete cascade,
        register_id uuid not null references registers(id) on delete cascade,
        expires_at timestamptz not null,
        used_at timestamptz
      );
      create table customer_displays (
        id uuid primary key default gen_random_uuid(),
        shop_id uuid not null references shops(id) on delete cascade,
        register_id uuid not null references registers(id) on delete cascade,
        token_hash text not null unique,
        created_at timestamptz not null default now(),
        revoked_at timestamptz
      );
      create index customer_displays_register on customer_displays(register_id) where revoked_at is null;
    `,
  },
  {
    // FR-17, FR-18, KH-03, KH-04: KHQR payments.
    id: '007_khqr',
    sql: `
      -- A QR code shown for one order. Never changed: what happens to it is added as events below.
      create table khqr_requests (
        id uuid primary key default gen_random_uuid(),
        shop_id uuid not null references shops(id) on delete cascade,
        register_id uuid not null references registers(id),
        staff_id uuid not null references staff(id),
        -- The order as checked by the server; it becomes the sale when the payment arrives.
        sale jsonb not null,
        amount int not null check (amount > 0),
        currency text not null check (currency in ('USD', 'KHR')),
        reference text not null unique,
        provider text not null,
        provider_ref text not null unique,
        qr text not null,
        expires_at timestamptz not null,
        created_at timestamptz not null default now()
      );
      -- What happened to a QR: paid, cancelled, money to give back, given back.
      -- A payment message received twice has no extra effect: transaction ids are unique.
      create table khqr_events (
        id uuid primary key default gen_random_uuid(),
        shop_id uuid not null references shops(id) on delete cascade,
        request_id uuid not null references khqr_requests(id) on delete cascade,
        kind text not null check (kind in ('paid', 'cancelled', 'extra_payment', 'late_payment', 'wrong_amount', 'refunded')),
        transaction_id text unique,
        amount int,
        refund_of uuid references khqr_events(id),
        staff_id uuid references staff(id),
        staff_name text,
        reason text,
        created_at timestamptz not null default now()
      );
      create index khqr_events_request on khqr_events(request_id);
      create unique index khqr_one_refund on khqr_events(refund_of) where refund_of is not null;

      -- One sale per QR, at most.
      alter table sales add column khqr_request_id uuid unique references khqr_requests(id);
      alter table payments drop constraint payments_method_check;
      alter table payments add constraint payments_method_check check (method in ('cash', 'khqr'));
      alter table payments add column khqr_request_id uuid references khqr_requests(id);
      alter table payments add column reference text;
      alter table payments add column transaction_id text;
      -- FR-18: why a cashier marked it paid without the provider's confirmation.
      alter table payments add column manual_reason text;

      alter table khqr_requests enable row level security;
      alter table khqr_events enable row level security;
      create policy shop_isolation on khqr_requests
        using (shop_id = nullif(current_setting('app.shop_id', true), '')::uuid)
        with check (shop_id = nullif(current_setting('app.shop_id', true), '')::uuid);
      create policy shop_isolation on khqr_events
        using (shop_id = nullif(current_setting('app.shop_id', true), '')::uuid)
        with check (shop_id = nullif(current_setting('app.shop_id', true), '')::uuid);
      grant select, insert on khqr_requests, khqr_events to cafe_app;
    `,
  },
  {
    id: '008_shifts',
    sql: `
      -- FR-30: a shift on one register, from the opening cash count to the closing count.
      -- The id is made on the register, so a shift opened offline is saved once when sent.
      create table shifts (
        id uuid primary key,
        shop_id uuid not null references shops(id) on delete cascade,
        register_id uuid not null references registers(id),
        staff_id uuid not null references staff(id),
        staff_name text not null,
        start_usd int not null check (start_usd >= 0),
        start_khr int not null check (start_khr >= 0),
        opened_at timestamptz not null,
        received_at timestamptz not null default now(),
        offline boolean not null default false
      );
      create index shifts_register on shifts(register_id, opened_at);
      -- Closing is its own row, so a shift row is never changed.
      create table shift_closes (
        shift_id uuid primary key references shifts(id) on delete cascade,
        shop_id uuid not null references shops(id) on delete cascade,
        staff_id uuid not null references staff(id),
        staff_name text not null,
        count_usd int not null check (count_usd >= 0),
        count_khr int not null check (count_khr >= 0),
        note text not null default '',
        closed_at timestamptz not null,
        received_at timestamptz not null default now()
      );
      -- Which drawer the money went into or came out of. No foreign key: an offline sale can arrive
      -- before the shift it belongs to.
      alter table sales add column shift_id uuid;
      create index sales_shift on sales(shift_id);
      alter table sale_voids add column shift_id uuid;
      alter table refunds add column shift_id uuid;

      alter table shifts enable row level security;
      alter table shift_closes enable row level security;
      create policy shop_isolation on shifts
        using (shop_id = nullif(current_setting('app.shop_id', true), '')::uuid)
        with check (shop_id = nullif(current_setting('app.shop_id', true), '')::uuid);
      create policy shop_isolation on shift_closes
        using (shop_id = nullif(current_setting('app.shop_id', true), '')::uuid)
        with check (shop_id = nullif(current_setting('app.shop_id', true), '')::uuid);
      grant select, insert on shifts, shift_closes to cafe_app;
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
