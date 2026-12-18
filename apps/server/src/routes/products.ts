import type { FastifyInstance } from 'fastify';
import {
  CATEGORIES,
  MAX_OPTION_GROUPS,
  MAX_OPTIONS_PER_GROUP,
  MAX_PRICE,
  MAX_NAME_LENGTH,
  cleanName,
  type Category,
  type OptionGroupKind,
  type Product,
  type ProductInput,
} from '@cafe-pos/shared';
import { audit, type Actor } from '../audit.js';
import { requireOwner, requireRegister, requireStaff } from '../auth.js';
import { withShop, type Db, type Queryable } from '../db.js';
import { ApiError } from '../errors.js';
import { uuidString } from './register.js';

const MAX_PHOTO_BYTES = 1024 * 1024;
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

const nameSchema = { type: 'string', maxLength: 300 } as const;
const priceSchema = { type: 'integer', minimum: 0, maximum: MAX_PRICE } as const;
const deltaSchema = { type: 'integer', minimum: -MAX_PRICE, maximum: MAX_PRICE } as const;
const idParams = { type: 'object', required: ['id'], properties: { id: uuidString } } as const;

const productBodySchema = {
  type: 'object',
  required: ['nameKm', 'nameEn', 'category', 'price', 'optionGroups'],
  properties: {
    nameKm: nameSchema,
    nameEn: nameSchema,
    category: { type: 'string', enum: CATEGORIES },
    price: priceSchema,
    optionGroups: {
      type: 'array',
      maxItems: MAX_OPTION_GROUPS,
      items: {
        type: 'object',
        required: ['nameKm', 'nameEn', 'kind', 'options'],
        properties: {
          id: uuidString,
          nameKm: nameSchema,
          nameEn: nameSchema,
          kind: { type: 'string', enum: ['one', 'many'] },
          options: {
            type: 'array',
            minItems: 1,
            maxItems: MAX_OPTIONS_PER_GROUP,
            items: {
              type: 'object',
              required: ['nameKm', 'nameEn', 'priceDelta'],
              properties: { id: uuidString, nameKm: nameSchema, nameEn: nameSchema, priceDelta: deltaSchema },
            },
          },
        },
      },
    },
  },
} as const;

function invalid(): never {
  throw new ApiError(400, { error: 'invalid_input' });
}

/** Cleans both names. At least one of Khmer or English is needed. */
function names(input: { nameKm: string; nameEn: string }) {
  const nameKm = cleanName(input.nameKm);
  const nameEn = cleanName(input.nameEn);
  if ((!nameKm && !nameEn) || nameKm.length > MAX_NAME_LENGTH || nameEn.length > MAX_NAME_LENGTH) invalid();
  return { nameKm, nameEn };
}

function displayName(n: { nameKm: string; nameEn: string }) {
  return n.nameKm || n.nameEn;
}

interface ProductRow {
  id: string;
  name_km: string;
  name_en: string;
  category: Category;
  price: number;
  photo_id: string | null;
  archived_at: Date | null;
}

/** Reads products with their option groups and options, in the order the owner set. */
export async function loadProducts(
  tx: Queryable,
  shopId: string,
  filter: { includeArchived?: boolean; productId?: string } = {},
): Promise<Product[]> {
  const products = await tx.query<ProductRow>(
    `select id, name_km, name_en, category, price, photo_id, archived_at from products
      where shop_id = $1 and ($2::uuid is null or id = $2) and ($3 or archived_at is null)
      order by array_position(array['coffee','tea','fruit','food'], category), coalesce(nullif(name_km, ''), name_en)`,
    [shopId, filter.productId ?? null, filter.includeArchived ?? false],
  );
  if (products.length === 0) return [];
  const ids = products.map((p) => p.id);
  const groups = await tx.query<{ id: string; product_id: string; name_km: string; name_en: string; kind: OptionGroupKind }>(
    'select id, product_id, name_km, name_en, kind from option_groups where product_id = any($1) order by position',
    [ids],
  );
  const options = await tx.query<{ id: string; group_id: string; name_km: string; name_en: string; price_delta: number }>(
    `select o.id, o.group_id, o.name_km, o.name_en, o.price_delta from product_options o
       join option_groups g on g.id = o.group_id where g.product_id = any($1) order by o.position`,
    [ids],
  );
  return products.map((p) => ({
    id: p.id,
    nameKm: p.name_km,
    nameEn: p.name_en,
    category: p.category,
    price: p.price,
    photoUrl: p.photo_id ? `/api/photos/${p.photo_id}` : null,
    archived: p.archived_at !== null,
    optionGroups: groups
      .filter((g) => g.product_id === p.id)
      .map((g) => ({
        id: g.id,
        nameKm: g.name_km,
        nameEn: g.name_en,
        kind: g.kind,
        options: options
          .filter((o) => o.group_id === g.id)
          .map((o) => ({ id: o.id, nameKm: o.name_km, nameEn: o.name_en, priceDelta: o.price_delta })),
      })),
  }));
}

async function loadOne(tx: Queryable, shopId: string, productId: string): Promise<Product> {
  const [product] = await loadProducts(tx, shopId, { includeArchived: true, productId });
  if (!product) throw new ApiError(404, { error: 'not_found' });
  return product;
}

/**
 * Saves a product's option groups. Items with an id are updated, items without one
 * are added, and items left out are removed. Every option price change is logged (NFR-13).
 */
async function saveOptionGroups(
  tx: Queryable,
  shopId: string,
  actor: Actor,
  product: { id: string; name: string },
  input: ProductInput['optionGroups'],
) {
  const oldGroups = await tx.query<{ id: string; name_km: string; name_en: string }>(
    'select id, name_km, name_en from option_groups where product_id = $1',
    [product.id],
  );
  const oldOptions = await tx.query<{ id: string; group_id: string; name_km: string; name_en: string; price_delta: number }>(
    `select o.id, o.group_id, o.name_km, o.name_en, o.price_delta from product_options o
       join option_groups g on g.id = o.group_id where g.product_id = $1`,
    [product.id],
  );
  const keptGroups = new Set<string>();
  const keptOptions = new Set<string>();

  for (const [gi, g] of input.entries()) {
    const gNames = names(g);
    let groupId: string;
    if (g.id) {
      if (!oldGroups.some((o) => o.id === g.id) || keptGroups.has(g.id)) invalid();
      groupId = g.id;
      await tx.query('update option_groups set name_km = $2, name_en = $3, kind = $4, position = $5 where id = $1', [
        groupId,
        gNames.nameKm,
        gNames.nameEn,
        g.kind,
        gi,
      ]);
    } else {
      const [row] = await tx.query<{ id: string }>(
        `insert into option_groups (shop_id, product_id, name_km, name_en, kind, position)
         values ($1, $2, $3, $4, $5, $6) returning id`,
        [shopId, product.id, gNames.nameKm, gNames.nameEn, g.kind, gi],
      );
      groupId = row!.id;
    }
    keptGroups.add(groupId);

    for (const [oi, o] of g.options.entries()) {
      const oNames = names(o);
      if (o.id) {
        const old = oldOptions.find((x) => x.id === o.id && x.group_id === groupId);
        if (!old || keptOptions.has(o.id)) invalid();
        keptOptions.add(o.id);
        await tx.query('update product_options set name_km = $2, name_en = $3, price_delta = $4, position = $5 where id = $1', [
          o.id,
          oNames.nameKm,
          oNames.nameEn,
          o.priceDelta,
          oi,
        ]);
        if (old.price_delta !== o.priceDelta) {
          await audit(tx, shopId, actor, 'option_price_changed', product.id, {
            product: product.name,
            option: displayName(oNames),
            from: old.price_delta,
            to: o.priceDelta,
          });
        }
      } else {
        await tx.query(
          `insert into product_options (shop_id, group_id, name_km, name_en, price_delta, position)
           values ($1, $2, $3, $4, $5, $6)`,
          [shopId, groupId, oNames.nameKm, oNames.nameEn, o.priceDelta, oi],
        );
        await audit(tx, shopId, actor, 'option_added', product.id, {
          product: product.name,
          option: displayName(oNames),
          priceDelta: o.priceDelta,
        });
      }
    }
  }

  const removedOptions = oldOptions.filter((o) => !keptOptions.has(o.id)).map((o) => o.id);
  if (removedOptions.length > 0) {
    await tx.query('delete from product_options where id = any($1)', [removedOptions]);
  }
  for (const old of oldOptions) {
    if (!keptOptions.has(old.id)) {
      await audit(tx, shopId, actor, 'option_removed', product.id, {
        product: product.name,
        option: displayName({ nameKm: old.name_km, nameEn: old.name_en }),
        priceDelta: old.price_delta,
      });
    }
  }
  const removedGroups = oldGroups.filter((g) => !keptGroups.has(g.id)).map((g) => g.id);
  if (removedGroups.length > 0) {
    await tx.query('delete from option_groups where id = any($1)', [removedGroups]);
  }
}

function photoMatches(type: string, data: Buffer): boolean {
  if (type === 'image/jpeg') return data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
  if (type === 'image/png') return data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (type === 'image/webp') return data.subarray(0, 4).toString('latin1') === 'RIFF' && data.subarray(8, 12).toString('latin1') === 'WEBP';
  return false;
}

/** FR-05 and FR-07: products, their options and photos. */
export function productRoutes(app: FastifyInstance, { db }: { db: Db }) {
  app.addContentTypeParser([...PHOTO_TYPES], { parseAs: 'buffer', bodyLimit: MAX_PHOTO_BYTES }, (_req, body, done) =>
    done(null, body),
  );

  // Everyone signed in reads the menu. Only an owner may also see archived products.
  app.get<{ Querystring: { archived?: string } }>('/api/products', async (request) => {
    const reg = requireStaff(request);
    const includeArchived = request.query.archived === 'true';
    if (includeArchived && reg.currentStaff.role !== 'owner') throw new ApiError(403, { error: 'owner_only' });
    return withShop(db, reg.shopId, (tx) => loadProducts(tx, reg.shopId, { includeArchived }));
  });

  app.post<{ Body: ProductInput }>('/api/products', { schema: { body: productBodySchema } }, async (request, reply) => {
    const reg = requireOwner(request);
    const body = request.body;
    const n = names(body);
    const product = await withShop(db, reg.shopId, async (tx) => {
      const [row] = await tx.query<{ id: string }>(
        `insert into products (shop_id, name_km, name_en, category, price) values ($1, $2, $3, $4, $5) returning id`,
        [reg.shopId, n.nameKm, n.nameEn, body.category, body.price],
      );
      await audit(tx, reg.shopId, reg.currentStaff, 'product_created', row!.id, { product: displayName(n), price: body.price });
      await saveOptionGroups(tx, reg.shopId, reg.currentStaff, { id: row!.id, name: displayName(n) }, body.optionGroups);
      return loadOne(tx, reg.shopId, row!.id);
    });
    return reply.code(201).send(product);
  });

  app.put<{ Params: { id: string }; Body: ProductInput }>(
    '/api/products/:id',
    { schema: { params: idParams, body: productBodySchema } },
    async (request) => {
      const reg = requireOwner(request);
      const { id } = request.params;
      const body = request.body;
      const n = names(body);
      return withShop(db, reg.shopId, async (tx) => {
        const [old] = await tx.query<{ price: number }>('select price from products where id = $1 and shop_id = $2 for update', [
          id,
          reg.shopId,
        ]);
        if (!old) throw new ApiError(404, { error: 'not_found' });
        await tx.query(
          `update products set name_km = $3, name_en = $4, category = $5, price = $6, updated_at = now()
            where id = $1 and shop_id = $2`,
          [id, reg.shopId, n.nameKm, n.nameEn, body.category, body.price],
        );
        if (old.price !== body.price) {
          await audit(tx, reg.shopId, reg.currentStaff, 'price_changed', id, {
            product: displayName(n),
            from: old.price,
            to: body.price,
          });
        }
        await saveOptionGroups(tx, reg.shopId, reg.currentStaff, { id, name: displayName(n) }, body.optionGroups);
        return loadOne(tx, reg.shopId, id);
      });
    },
  );

  // Archive hides a product from selling but keeps it for past sales. It can be brought back.
  app.post<{ Params: { id: string }; Body: { archived: boolean } }>(
    '/api/products/:id/archive',
    {
      schema: {
        params: idParams,
        body: { type: 'object', required: ['archived'], properties: { archived: { type: 'boolean' } } },
      },
    },
    async (request) => {
      const reg = requireOwner(request);
      const { id } = request.params;
      const { archived } = request.body;
      return withShop(db, reg.shopId, async (tx) => {
        const [row] = await tx.query<{ name_km: string; name_en: string }>(
          `update products set archived_at = case when $3 then coalesce(archived_at, now()) else null end, updated_at = now()
            where id = $1 and shop_id = $2 returning name_km, name_en`,
          [id, reg.shopId, archived],
        );
        if (!row) throw new ApiError(404, { error: 'not_found' });
        await audit(tx, reg.shopId, reg.currentStaff, archived ? 'product_archived' : 'product_restored', id, {
          product: displayName({ nameKm: row.name_km, nameEn: row.name_en }),
        });
        return loadOne(tx, reg.shopId, id);
      });
    },
  );

  // The screen resizes the photo before sending it, so 1 MB is plenty.
  app.put<{ Params: { id: string }; Body: Buffer }>('/api/products/:id/photo', { schema: { params: idParams } }, async (request) => {
    const reg = requireOwner(request);
    const type = (request.headers['content-type'] ?? '').split(';')[0]!.trim();
    const data = request.body;
    if (!Buffer.isBuffer(data) || !photoMatches(type, data)) throw new ApiError(400, { error: 'bad_photo' });
    return withShop(db, reg.shopId, async (tx) => {
      const [product] = await tx.query<{ photo_id: string | null }>(
        'select photo_id from products where id = $1 and shop_id = $2 for update',
        [request.params.id, reg.shopId],
      );
      if (!product) throw new ApiError(404, { error: 'not_found' });
      const [photo] = await tx.query<{ id: string }>(
        'insert into photos (shop_id, content_type, data) values ($1, $2, $3) returning id',
        [reg.shopId, type, data],
      );
      await tx.query('update products set photo_id = $2, updated_at = now() where id = $1', [request.params.id, photo!.id]);
      if (product.photo_id) await tx.query('delete from photos where id = $1', [product.photo_id]);
      return loadOne(tx, reg.shopId, request.params.id);
    });
  });

  app.delete<{ Params: { id: string } }>('/api/products/:id/photo', { schema: { params: idParams } }, async (request) => {
    const reg = requireOwner(request);
    return withShop(db, reg.shopId, async (tx) => {
      const [product] = await tx.query<{ photo_id: string | null }>(
        'select photo_id from products where id = $1 and shop_id = $2 for update',
        [request.params.id, reg.shopId],
      );
      if (!product) throw new ApiError(404, { error: 'not_found' });
      if (product.photo_id) {
        await tx.query('update products set photo_id = null, updated_at = now() where id = $1', [request.params.id]);
        await tx.query('delete from photos where id = $1', [product.photo_id]);
      }
      return loadOne(tx, reg.shopId, request.params.id);
    });
  });

  // Photos are shown only to registers of the same shop.
  app.get<{ Params: { id: string } }>('/api/photos/:id', { schema: { params: idParams } }, async (request, reply) => {
    const reg = requireRegister(request);
    const [photo] = await withShop(db, reg.shopId, (tx) =>
      tx.query<{ content_type: string; data: Uint8Array }>('select content_type, data from photos where id = $1', [request.params.id]),
    );
    if (!photo) throw new ApiError(404, { error: 'not_found' });
    // A changed photo always gets a new id, so the browser may keep this one.
    return reply
      .header('Content-Type', photo.content_type)
      .header('Cache-Control', 'private, max-age=31536000, immutable')
      .header('X-Content-Type-Options', 'nosniff')
      .send(Buffer.from(photo.data));
  });
}
