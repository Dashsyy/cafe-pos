import { useEffect, useRef, useState } from 'react';
import {
  CATEGORIES,
  MAX_OPTION_GROUPS,
  MAX_OPTIONS_PER_GROUP,
  moneyInputText,
  parseMoneyInput,
  type Category,
  type Currency,
  type OptionGroupKind,
  type Product,
  type ProductInput,
} from '@cafe-pos/shared';
import { api, ApiError } from '../api.js';
import { Bilingual, ErrorMessage, T } from '../i18n.js';
import { Price } from '../money.js';
import { shrinkPhoto } from '../photo.js';
import { Field, Form, useAction } from './forms.js';

interface Shop {
  currency: Currency;
  khrPerUsd: number;
}

/** FR-05: the owner's menu. Each category is one solid band of its color. */
export function MenuScreen({ shop }: { shop: Shop }) {
  const [products, setProducts] = useState<Product[] | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState<Product | 'new' | null>(null);
  const { error, run } = useAction();

  async function reload() {
    setProducts(await api<Product[]>('GET', `/api/products?archived=${showArchived}`));
  }

  useEffect(() => {
    void run(reload);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showArchived]);

  if (editing) {
    return (
      <ProductEditor
        shop={shop}
        product={editing === 'new' ? null : editing}
        onDone={async () => {
          setEditing(null);
          await run(reload);
        }}
      />
    );
  }

  return (
    <section className="menu-page">
      <div className="page-head">
        <h1>
          <T k="menu" />
        </h1>
        <div className="form-actions">
          <button className="btn btn-plain" onClick={() => setShowArchived(!showArchived)}>
            <T k={showArchived ? 'hideArchived' : 'showArchived'} />
          </button>
          <button className="btn btn-main" onClick={() => setEditing('new')}>
            <T k="addProduct" />
          </button>
        </div>
      </div>
      <ErrorMessage error={error} />
      {products?.length === 0 && (
        <p className="empty">
          <T k="noProducts" />
        </p>
      )}
      {CATEGORIES.map((category) => {
        const items = products?.filter((p) => p.category === category) ?? [];
        if (items.length === 0) return null;
        return (
          <section key={category} className={`band band-${category}`} data-testid={`band-${category}`}>
            <h2 className="band-title">
              <T k={category} />
            </h2>
            <ul className="product-list">
              {items.map((p) => (
                <li key={p.id} className="product-row" data-testid="product-row">
                  {p.photoUrl ? <img className="thumb" src={p.photoUrl} alt="" /> : <span className="thumb thumb-empty" />}
                  <span className="product-name">
                    <Bilingual km={p.nameKm || p.nameEn} en={p.nameKm ? p.nameEn : ''} />
                    {p.optionGroups.length > 0 && (
                      <span className="option-summary">
                        {p.optionGroups.map((g) => g.nameEn || g.nameKm).join(' · ')}
                      </span>
                    )}
                  </span>
                  <Price amount={p.price} currency={shop.currency} khrPerUsd={shop.khrPerUsd} />
                  {p.archived && (
                    <span className="state state-off">
                      <span aria-hidden="true">○</span> <T k="archived" inline />
                    </span>
                  )}
                  <button className="btn btn-plain" onClick={() => setEditing(p)} aria-label={`Edit ${p.nameEn || p.nameKm}`}>
                    <T k="edit" />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </section>
  );
}

// ---- Editor ----

let nextKey = 1;
const key = () => `k${nextKey++}`;

interface OptionDraft {
  key: string;
  id?: string;
  nameKm: string;
  nameEn: string;
  delta: string;
}
interface GroupDraft {
  key: string;
  id?: string;
  nameKm: string;
  nameEn: string;
  kind: OptionGroupKind;
  options: OptionDraft[];
}

function draftFrom(product: Product | null, currency: Currency) {
  return {
    nameKm: product?.nameKm ?? '',
    nameEn: product?.nameEn ?? '',
    category: product?.category ?? ('coffee' as Category),
    price: product ? moneyInputText(product.price, currency) : '',
    groups: (product?.optionGroups ?? []).map<GroupDraft>((g) => ({
      key: key(),
      id: g.id,
      nameKm: g.nameKm,
      nameEn: g.nameEn,
      kind: g.kind,
      options: g.options.map((o) => ({
        key: key(),
        id: o.id,
        nameKm: o.nameKm,
        nameEn: o.nameEn,
        delta: moneyInputText(o.priceDelta, currency),
      })),
    })),
  };
}

const newOption = (): OptionDraft => ({ key: key(), nameKm: '', nameEn: '', delta: '0' });

function invalidInput(): never {
  throw new ApiError(400, { error: 'invalid_input' });
}

function ProductEditor({ shop, product, onDone }: { shop: Shop; product: Product | null; onDone: () => void }) {
  const [draft, setDraft] = useState(() => draftFrom(product, shop.currency));
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | 'remove' | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const { busy, error, run } = useAction();
  const cur = shop.currency;

  const setGroup = (gk: string, change: Partial<GroupDraft>) =>
    setDraft((d) => ({ ...d, groups: d.groups.map((g) => (g.key === gk ? { ...g, ...change } : g)) }));
  const setOption = (gk: string, ok: string, change: Partial<OptionDraft>) =>
    setDraft((d) => ({
      ...d,
      groups: d.groups.map((g) =>
        g.key === gk ? { ...g, options: g.options.map((o) => (o.key === ok ? { ...o, ...change } : o)) } : g,
      ),
    }));

  function toInput(): ProductInput {
    const price = parseMoneyInput(draft.price, cur);
    if (price === null || price < 0) invalidInput();
    return {
      nameKm: draft.nameKm,
      nameEn: draft.nameEn,
      category: draft.category,
      price,
      optionGroups: draft.groups.map((g) => ({
        ...(g.id ? { id: g.id } : {}),
        nameKm: g.nameKm,
        nameEn: g.nameEn,
        kind: g.kind,
        options: g.options.map((o) => {
          const priceDelta = parseMoneyInput(o.delta || '0', cur, true);
          if (priceDelta === null) invalidInput();
          return { ...(o.id ? { id: o.id } : {}), nameKm: o.nameKm, nameEn: o.nameEn, priceDelta };
        }),
      })),
    };
  }

  function save() {
    void run(async () => {
      const input = toInput();
      const saved = product
        ? await api<Product>('PUT', `/api/products/${product.id}`, input)
        : await api<Product>('POST', '/api/products', input);
      if (photo === 'remove') await api('DELETE', `/api/products/${saved.id}/photo`);
      else if (photo) await api('PUT', `/api/products/${saved.id}/photo`, photo.blob);
      onDone();
    });
  }

  const photoSrc = photo === 'remove' ? null : photo ? photo.url : product?.photoUrl ?? null;
  const currencyHint = cur === 'USD' ? '$' : '៛';

  return (
    <section className="editor">
      <h1>
        <T k={product ? 'editProduct' : 'addProduct'} />
      </h1>
      <Form onSubmit={save}>
        <Field label="nameKm" lang="km" value={draft.nameKm} onChange={(e) => setDraft({ ...draft, nameKm: e.target.value })} />
        <Field label="nameEn" lang="en" value={draft.nameEn} onChange={(e) => setDraft({ ...draft, nameEn: e.target.value })} />

        <fieldset className="choice">
          <legend>
            <T k="category" />
          </legend>
          {CATEGORIES.map((c) => (
            <button
              type="button"
              key={c}
              className={`btn btn-category band-${c}`}
              aria-pressed={draft.category === c}
              onClick={() => setDraft({ ...draft, category: c })}
            >
              <span aria-hidden="true">{draft.category === c ? '●' : '○'}</span> <T k={c} inline />
            </button>
          ))}
        </fieldset>

        <Field
          label="price"
          inputMode="decimal"
          placeholder={cur === 'USD' ? '2.50' : '10000'}
          required
          value={draft.price}
          onChange={(e) => setDraft({ ...draft, price: e.target.value })}
        />

        <div className="field">
          <T k="photo" />
          <div className="photo-row">
            {photoSrc ? <img className="photo-preview" src={photoSrc} alt="" /> : <span className="photo-preview thumb-empty" />}
            <input
              ref={fileInput}
              className="visually-hidden"
              type="file"
              accept="image/*"
              aria-label="Photo file"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                void run(async () => {
                  const blob = await shrinkPhoto(file).catch(() => {
                    throw new ApiError(400, { error: 'bad_photo' });
                  });
                  setPhoto({ blob, url: URL.createObjectURL(blob) });
                });
              }}
            />
            <button type="button" className="btn btn-quiet-light" onClick={() => fileInput.current?.click()}>
              <T k="choosePhoto" />
            </button>
            {photoSrc && (
              <button type="button" className="btn btn-plain" onClick={() => setPhoto('remove')}>
                <T k="removePhoto" />
              </button>
            )}
          </div>
        </div>

        <fieldset className="groups">
          <legend>
            <T k="optionGroups" />
          </legend>
          {draft.groups.map((g, gi) => (
            <div key={g.key} className="group" data-testid="option-group">
              <div className="group-head">
                <Field label="groupName" aria-label={`Group ${gi + 1} name (Khmer)`} placeholder="ទំហំ" value={g.nameKm} onChange={(e) => setGroup(g.key, { nameKm: e.target.value })} />
                <Field label="nameEn" aria-label={`Group ${gi + 1} name (English)`} placeholder="Size" value={g.nameEn} onChange={(e) => setGroup(g.key, { nameEn: e.target.value })} />
              </div>
              <div className="choice">
                {(['one', 'many'] as const).map((kind) => (
                  <button
                    type="button"
                    key={kind}
                    className="btn btn-choice"
                    aria-pressed={g.kind === kind}
                    onClick={() => setGroup(g.key, { kind })}
                  >
                    <span aria-hidden="true">{g.kind === kind ? '●' : '○'}</span> <T k={kind === 'one' ? 'pickOne' : 'pickMany'} inline />
                  </button>
                ))}
              </div>
              <table className="options-table">
                <thead>
                  <tr>
                    <th>
                      <T k="nameKm" />
                    </th>
                    <th>
                      <T k="nameEn" />
                    </th>
                    <th>
                      <T k="priceChange" /> ({currencyHint})
                    </th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {g.options.map((o, oi) => (
                    <tr key={o.key}>
                      <td>
                        <input aria-label={`Group ${gi + 1} choice ${oi + 1} Khmer name`} lang="km" value={o.nameKm} onChange={(e) => setOption(g.key, o.key, { nameKm: e.target.value })} />
                      </td>
                      <td>
                        <input aria-label={`Group ${gi + 1} choice ${oi + 1} English name`} lang="en" value={o.nameEn} onChange={(e) => setOption(g.key, o.key, { nameEn: e.target.value })} />
                      </td>
                      <td>
                        <input
                          aria-label={`Group ${gi + 1} choice ${oi + 1} price change`}
                          inputMode="decimal"
                          value={o.delta}
                          onChange={(e) => setOption(g.key, o.key, { delta: e.target.value })}
                        />
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-plain"
                          disabled={g.options.length === 1}
                          onClick={() => setGroup(g.key, { options: g.options.filter((x) => x.key !== o.key) })}
                        >
                          <T k="remove" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="form-actions">
                {g.options.length < MAX_OPTIONS_PER_GROUP && (
                  <button type="button" className="btn btn-quiet-light" onClick={() => setGroup(g.key, { options: [...g.options, newOption()] })}>
                    <T k="addOption" />
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-plain"
                  onClick={() => setDraft((d) => ({ ...d, groups: d.groups.filter((x) => x.key !== g.key) }))}
                >
                  <T k="removeGroup" />
                </button>
              </div>
            </div>
          ))}
          {draft.groups.length < MAX_OPTION_GROUPS && (
            <button
              type="button"
              className="btn btn-quiet-light"
              onClick={() =>
                setDraft((d) => ({
                  ...d,
                  groups: [...d.groups, { key: key(), nameKm: '', nameEn: '', kind: 'one', options: [newOption()] }],
                }))
              }
            >
              <T k="addGroup" />
            </button>
          )}
        </fieldset>

        <ErrorMessage error={error} />
        <div className="form-actions">
          <button className="btn btn-main" disabled={busy}>
            <T k="save" />
          </button>
          <button type="button" className="btn btn-plain" onClick={onDone}>
            <T k="cancel" />
          </button>
          {product && (
            <button
              type="button"
              className="btn btn-plain"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await api('POST', `/api/products/${product.id}/archive`, { archived: !product.archived });
                  onDone();
                })
              }
            >
              <T k={product.archived ? 'restore' : 'archive'} />
            </button>
          )}
        </div>
      </Form>
    </section>
  );
}
