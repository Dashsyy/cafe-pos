import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CATEGORIES,
  addLine,
  buildLine,
  cartTotals,
  discountAmount,
  discountsOverLimit,
  emptyCart,
  isValidDiscount,
  moneyInputText,
  parseMoneyInput,
  refreshCart,
  removeLine,
  setSaleDiscount,
  unitPrice,
  updateLine,
  MAX_NOTE_LENGTH,
  MAX_QUANTITY,
  type Cart,
  type CartLine,
  type Discount,
  type Product,
  type RegisterState,
  type Role,
  type SaleRecord,
  type NewSale,
  pendingSaleRecord,
  customerView,
  type ChangeMode,
  type KhqrRequest,
  type NewKhqrSale,
  receiptNumberOf,
  drawerEffect,
} from '@cafe-pos/shared';
import { showOnCustomerScreen, thankCustomer } from '../customerScreen.js';
import { api, ApiError } from '../api.js';
import { connection, useConnection } from '../connection.js';
import { nextReceiptNumber, setNextReceiptNumber } from '../device.js';
import { queueSale, savedProducts, saveProducts, sendWaitingSales, staffChangedOffline, waitingSales } from '../offline.js';
import { addToDrawer, waitingShiftChanges } from '../shift.js';
import { CashDialog } from './Cash.js';
import { KhqrDialog, KhqrOfflineNote, pendingKhqr, setPendingKhqr } from './Khqr.js';
import { ReceiptDialog } from './Receipt.js';
import { SavedOnRegister } from './Sales.js';
import { Bilingual, ErrorMessage, T, khmerNumber } from '../i18n.js';
import { Price } from '../money.js';
import { useAction } from './forms.js';

type Shop = RegisterState['shop'];
type CurrentStaff = NonNullable<RegisterState['currentStaff']>;

function loadCart(key: string): Cart {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null') as Cart | null;
    if (saved && Array.isArray(saved.lines)) return saved;
  } catch {
    // A broken saved cart is replaced with an empty one.
  }
  return emptyCart();
}

const nameOf = (x: { nameKm: string; nameEn: string }) => <Bilingual km={x.nameKm || x.nameEn} en={x.nameKm ? x.nameEn : ''} />;

/** FR-10 to FR-13: the cashier screen. Menu on the left, the order on the right. */
export function Sell({
  shop,
  staff,
  register,
  shiftId,
}: {
  shop: Shop;
  staff: CurrentStaff;
  register: RegisterState['register'];
  /** FR-30: the open shift. Sell is only shown while one is open. */
  shiftId: string;
}) {
  const role = staff.role;
  const { online } = useConnection();
  const storageKey = `cafe-pos:cart:${shop.id}`;
  const [cart, setCartState] = useState<Cart>(() => loadCart(storageKey));
  const [products, setProducts] = useState<Product[] | null>(null);
  const [query, setQuery] = useState('');
  const [picking, setPicking] = useState<Product | null>(null);
  const [openLine, setOpenLine] = useState<string | null>(null);
  const [saleDiscountOpen, setSaleDiscountOpen] = useState(false);
  const { error, run } = useAction();
  const pay = useAction();
  const [paying, setPaying] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{ sale: SaleRecord; waiting: boolean } | null>(null);
  const cartRef = useRef(cart);
  const [khqr, setKhqr] = useState<KhqrRequest | null>(null);
  const [khqrAvailable, setKhqrAvailable] = useState(false);

  // The cart is kept on this device, so a reload or a staff switch does not lose it.
  function setCart(next: Cart) {
    cartRef.current = next;
    setCartState(next);
    localStorage.setItem(storageKey, JSON.stringify(next));
  }

  // Load the menu now, and again when the internet comes back.
  useEffect(() => {
    if (online || products === null) void run(reloadMenu);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online]);

  /** The menu from the server, or this register's saved copy when offline (NFR-04). */
  async function reloadMenu() {
    let list: Product[];
    try {
      list = await api<Product[]>('GET', '/api/products');
      saveProducts(shop.id, list);
    } catch (e) {
      const saved = savedProducts(shop.id);
      if (!(e instanceof ApiError && e.status === 0) || !saved) throw e;
      list = saved;
    }
    setProducts(list);
    setCart(refreshCart(cartRef.current, list));
  }

  const customerShop = { name: shop.name, currency: shop.currency, khrPerUsd: shop.khrPerUsd, vat: shop.vat };
  const [cashReceived, setCashReceived] = useState<{ usd: number; khr: number; changeMode: ChangeMode } | null>(null);

  // FR-23, FR-24: the customer screen follows the order, and the cash while paying.
  useEffect(() => {
    showOnCustomerScreen(
      khqr
        ? { ...customerView(cart, customerShop, 'khqr'), khqr: { qr: khqr.qr, amount: khqr.amount, currency: khqr.currency } }
        : paying
          ? customerView(cart, customerShop, 'paying', cashReceived ?? { usd: 0, khr: 0, changeMode: 'usd' })
          : customerView(cart, customerShop),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cart, paying, cashReceived, shop, khqr]);

  // FR-17: is KHQR set up? And a code still waiting from before a reload comes back.
  useEffect(() => {
    if (!online) return;
    api<{ available: boolean }>('GET', '/api/khqr/setup')
      .then((r) => setKhqrAvailable(r.available))
      .catch(() => {});
    const id = pendingKhqr(shop.id);
    if (id && !khqr) {
      api<KhqrRequest>('GET', `/api/khqr/${id}`)
        .then((k) => {
          if (k.status === 'paid' && k.sale) khqrPaid(k.sale);
          else if (k.status === 'cancelled') setPendingKhqr(shop.id, null);
          else setKhqr(k);
        })
        .catch((e) => {
          if (e instanceof ApiError && e.status === 404) setPendingKhqr(shop.id, null);
        });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online, shop.id]);

  /** FR-17: make the KHQR code for this order. The server checks the prices first. */
  function showKhqr() {
    void pay.run(async () => {
      const c = cartRef.current;
      const order: NewKhqrSale = {
        id: crypto.randomUUID(),
        staffId: staff.id,
        shiftId,
        settings: { currency: shop.currency, khrPerUsd: shop.khrPerUsd, vat: shop.vat },
        lines: c.lines.map(({ key: _key, ...line }) => line),
        saleDiscount: c.saleDiscount,
        expectedTotal: cartTotals(c, shop.currency, shop.vat).total,
      };
      try {
        const k = await api<KhqrRequest>('POST', '/api/khqr', order);
        setPendingKhqr(shop.id, k.id);
        setKhqr(k);
      } catch (e) {
        if (e instanceof ApiError && e.body.error === 'menu_changed') await reloadMenu();
        throw e;
      }
    });
  }

  function khqrPaid(sale: SaleRecord) {
    setPendingKhqr(shop.id, null);
    setKhqr(null);
    const number = receiptNumberOf(sale.receiptNo);
    finished(sale, Math.max(number, nextReceiptNumber(shop.id, register.code, register.nextNumber) - 1));
  }

  function finished(sale: SaleRecord, number: number, waiting = false) {
    // FR-25: thank you, with the change, then the idle screen.
    const p = sale.payment;
    thankCustomer(customerView(cartRef.current, customerShop, 'thanks', { usd: p.receivedUsd, khr: p.receivedKhr, changeMode: p.changeMode }));
    setCashReceived(null);
    // FR-30: this register's own count of the drawer, used if the shift is closed offline.
    if (p.method === 'cash') addToDrawer(shop.id, drawerEffect(p));
    setNextReceiptNumber(shop.id, register.code, number + 1);
    setCart(emptyCart());
    setOpenLine(null);
    setPaying(null);
    setReceipt({ sale, waiting });
  }

  /**
   * NFR-04: no internet. The sale is saved on this register first, then the receipt shows.
   * It is sent when the internet is back, with the same id, so it is never counted twice.
   */
  function saveOffline(sale: NewSale) {
    const offline = { ...sale, offline: true };
    const record = pendingSaleRecord(offline, {
      registerCode: register.code,
      staffName: staff.name,
      shopName: shop.name,
      tin: shop.tin,
      receiptEnglish: shop.receiptEnglish,
    });
    queueSale(shop.id, { sale: offline, record });
    finished(record, sale.number, true);
    void sendWaitingSales(shop.id);
  }

  /** FR-16: save the sale. The same sale id is used for retries, so it is never saved twice. */
  function completeSale(saleId: string, payment: Pick<NewSale['payment'], 'receivedUsd' | 'receivedKhr' | 'changeMode'>) {
    void pay.run(async () => {
      const c = cartRef.current;
      const sale: NewSale = {
        id: saleId,
        number: nextReceiptNumber(shop.id, register.code, register.nextNumber),
        staffId: staff.id,
        shiftId,
        createdAt: new Date().toISOString(),
        offline: false,
        settings: { currency: shop.currency, khrPerUsd: shop.khrPerUsd, vat: shop.vat },
        lines: c.lines.map(({ key: _key, ...line }) => line),
        saleDiscount: c.saleDiscount,
        expectedTotal: cartTotals(c, shop.currency, shop.vat).total,
        payment: { method: 'cash', ...payment },
      };
      // Offline, sales already waiting, or a staff switch the server does not know yet: save it here.
      // Also when the shift was opened offline and the server does not know it yet.
      if (!connection().online || waitingSales(shop.id).length > 0 || staffChangedOffline(shop.id) || waitingShiftChanges(shop.id).length > 0) {
        saveOffline(sale);
        return;
      }
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          finished(await api<SaleRecord>('POST', '/api/sales', sale), sale.number);
          return;
        } catch (e) {
          if (!(e instanceof ApiError)) throw e;
          // The connection dropped. Maybe the server got it, maybe not: the same id makes that safe.
          if (e.status === 0) {
            saveOffline(sale);
            return;
          }
          if (e.body.error === 'number_taken' && 'nextNumber' in e.body && e.body.nextNumber) {
            sale.number = e.body.nextNumber;
            continue;
          }
          if (e.body.error === 'menu_changed') await reloadMenu();
          throw e;
        }
      }
      throw new ApiError(409, { error: 'number_taken' });
    });
  }

  const totals = useMemo(() => cartTotals(cart, shop.currency, shop.vat), [cart, shop.currency, shop.vat]);
  const over = new Set(discountsOverLimit(cart, totals, role, shop.cashierMaxDiscountPercent));
  const money = (amount: number, sign = false) => <Price amount={amount} currency={shop.currency} khrPerUsd={shop.khrPerUsd} sign={sign} />;

  const q = query.trim().toLowerCase();
  const shown = (products ?? []).filter((p) => !q || p.nameKm.toLowerCase().includes(q) || p.nameEn.toLowerCase().includes(q));

  function tap(product: Product) {
    if (product.optionGroups.length === 0) setCart(addLine(cart, buildLine(product, [], crypto.randomUUID())));
    else setPicking(product);
  }

  return (
    <div className="sell">
      <section className="sell-menu" aria-label="Menu">
        <div className="search">
          <label className="field">
            <T k="search" />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
        </div>
        <ErrorMessage error={error} />
        {products && shown.length === 0 && (
          <p className="empty">
            <T k={products.length === 0 ? 'noProducts' : 'nothingFound'} />
          </p>
        )}
        {CATEGORIES.map((category) => {
          const items = shown.filter((p) => p.category === category);
          if (items.length === 0) return null;
          return (
            <section key={category} className={`band band-${category}`} data-testid={`sell-band-${category}`}>
              <h2 className="band-title">
                <T k={category} />
              </h2>
              <div className="tiles">
                {items.map((p) => (
                  <button key={p.id} className="btn tile" onClick={() => tap(p)} aria-label={`${p.nameKm} ${p.nameEn}`.trim()}>
                    {p.photoUrl && <img className="tile-photo" src={p.photoUrl} alt="" />}
                    <span className="tile-name">{nameOf(p)}</span>
                    {money(p.price)}
                  </button>
                ))}
              </div>
            </section>
          );
        })}
      </section>

      <aside className="order-panel" aria-label="Order">
        <h2 className="order-title">
          <T k="order" />
        </h2>
        {cart.lines.length === 0 ? (
          <p className="order-empty">
            <T k="emptyOrder" />
          </p>
        ) : (
          <ol className="order-lines">
            {cart.lines.map((line) => {
              const lt = totals.lines.find((l) => l.key === line.key)!;
              const open = openLine === line.key;
              return (
                <li key={line.key} className={`order-line line-${line.category}`} data-testid="order-line">
                  <button className="line-summary" aria-expanded={open} onClick={() => setOpenLine(open ? null : line.key)}>
                    <span className="line-qty">{line.quantity} ×</span>
                    <span className="line-name">
                      {nameOf(line)}
                      {line.options.length > 0 && (
                        <span className="line-options">{line.options.map((o) => o.nameKm || o.nameEn).join(', ')}</span>
                      )}
                      {line.note && <span className="line-note">✎ {line.note}</span>}
                      {line.discount && (
                        <span className="line-discount">
                          − {line.discount.kind === 'percent' ? `${line.discount.value}%` : ''} {line.discount.reason}
                        </span>
                      )}
                      {over.has(line.key) && <OverLimit percent={shop.cashierMaxDiscountPercent} />}
                    </span>
                    <span className="line-price">
                      {money(lt.net)}
                      {lt.discount > 0 && <s className="line-gross">{money(lt.gross)}</s>}
                    </span>
                  </button>
                  {open && (
                    <LineEditor
                      line={line}
                      gross={lt.gross}
                      shop={shop}
                      role={role}
                      onChange={(change) => setCart(updateLine(cart, line.key, change))}
                      onRemove={() => {
                        setCart(removeLine(cart, line.key));
                        setOpenLine(null);
                      }}
                      onClose={() => setOpenLine(null)}
                    />
                  )}
                </li>
              );
            })}
          </ol>
        )}

        <div className="order-foot">
          {saleDiscountOpen ? (
            <DiscountForm
              title="discountSale"
              current={cart.saleDiscount}
              base={totals.subtotal - totals.lineDiscounts}
              shop={shop}
              role={role}
              onApply={(d) => {
                setCart(setSaleDiscount(cart, d));
                setSaleDiscountOpen(false);
              }}
              onCancel={() => setSaleDiscountOpen(false)}
            />
          ) : (
            <div className="order-actions">
              <button className="btn btn-quiet" disabled={cart.lines.length === 0} onClick={() => setSaleDiscountOpen(true)}>
                <T k="discountSale" />
              </button>
              <button
                className="btn btn-quiet"
                disabled={cart.lines.length === 0}
                onClick={() => {
                  setCart(emptyCart());
                  setOpenLine(null);
                }}
              >
                <T k="clearOrder" />
              </button>
            </div>
          )}

          {/* FR-13: subtotal, discount, tax and total are always shown. */}
          <dl className="totals" data-testid="totals">
            <div>
              <dt>
                <T k="subtotal" />
              </dt>
              <dd data-testid="subtotal">{money(totals.subtotal)}</dd>
            </div>
            <div>
              <dt>
                <T k="discount" />
                {cart.saleDiscount && <span className="sale-reason"> {cart.saleDiscount.reason}</span>}
                {over.has('sale') && <OverLimit percent={shop.cashierMaxDiscountPercent} />}
              </dt>
              <dd data-testid="discount">{money(-totals.discount)}</dd>
            </div>
            <div>
              <dt>
                <T k={shop.vat === 'included10' ? 'vatIncluded' : 'noVat'} />
              </dt>
              <dd data-testid="tax">{money(totals.tax)}</dd>
            </div>
            <div className="total-row">
              <dt>
                <T k="total" />
              </dt>
              <dd data-testid="total">{money(totals.total)}</dd>
            </div>
          </dl>
          {!paying && !khqr && <ErrorMessage error={pay.error} />}
          <div className="pay-buttons">
            <button
              className={khqrAvailable ? 'btn btn-quiet btn-big' : 'btn btn-main btn-big'}
              disabled={cart.lines.length === 0}
              onClick={() => {
                pay.setError(null);
                setPaying(crypto.randomUUID());
              }}
            >
              <T k="payCash" />
            </button>
            {khqrAvailable && (
              <button
                className="btn btn-main btn-big"
                disabled={cart.lines.length === 0 || totals.total <= 0 || !online || pay.busy || waitingShiftChanges(shop.id).length > 0}
                onClick={showKhqr}
              >
                <T k="showKhqr" />
              </button>
            )}
          </div>
          {khqrAvailable && !online && <KhqrOfflineNote />}
        </div>
      </aside>

      {paying && (
        <CashDialog
          total={totals.total}
          shop={shop}
          busy={pay.busy}
          error={pay.error}
          onPay={(p) => completeSale(paying, p)}
          onCancel={() => {
            setPaying(null);
            setCashReceived(null);
          }}
          onReceived={setCashReceived}
        />
      )}

      {khqr && (
        <KhqrDialog
          key={khqr.id}
          request={khqr}
          onPaid={khqrPaid}
          onClosed={() => {
            setPendingKhqr(shop.id, null);
            setKhqr(null);
          }}
        />
      )}

      {receipt && (
        <ReceiptDialog sale={receipt.sale} closeLabel="newSale" onClose={() => setReceipt(null)}>
          {receipt.waiting && <SavedOnRegister />}
        </ReceiptDialog>
      )}

      {picking && (
        <OptionPicker
          product={picking}
          shop={shop}
          onAdd={(ids) => {
            setCart(addLine(cart, buildLine(picking, ids, crypto.randomUUID())));
            setPicking(null);
          }}
          onCancel={() => setPicking(null)}
        />
      )}
    </div>
  );
}

function OverLimit({ percent }: { percent: number }) {
  return (
    <span className="over-limit" role="status">
      <span aria-hidden="true">!</span>{' '}
      <Bilingual
        inline
        km={`លើសដែនកំណត់ ${khmerNumber(percent)}% សម្រាប់អ្នកគិតលុយ`}
        en={`Over the ${percent}% cashier limit`}
      />
    </span>
  );
}

/** FR-07: choose size, extras and so on before adding. */
function OptionPicker({
  product,
  shop,
  onAdd,
  onCancel,
}: {
  product: Product;
  shop: Shop;
  onAdd: (ids: string[]) => void;
  onCancel: () => void;
}) {
  // Each "pick one" group starts with its first choice.
  const [chosen, setChosen] = useState<Set<string>>(
    () => new Set(product.optionGroups.filter((g) => g.kind === 'one').map((g) => g.options[0]!.id)),
  );
  const price = unitPrice(buildLine(product, [...chosen], 'preview'));

  function toggle(groupId: string, optionId: string) {
    const group = product.optionGroups.find((g) => g.id === groupId)!;
    const next = new Set(chosen);
    if (group.kind === 'one') {
      for (const o of group.options) next.delete(o.id);
      next.add(optionId);
    } else if (next.has(optionId)) next.delete(optionId);
    else next.add(optionId);
    setChosen(next);
  }

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label={product.nameEn || product.nameKm}>
      <div className={`picker band-${product.category}`}>
        <h2 className="picker-title">{nameOf(product)}</h2>
        {product.optionGroups.map((g) => (
          <fieldset key={g.id} className="picker-group">
            <legend>{nameOf(g)}</legend>
            <div className="picker-options">
              {g.options.map((o) => {
                const on = chosen.has(o.id);
                return (
                  <button
                    key={o.id}
                    type="button"
                    className="btn picker-option"
                    role={g.kind === 'one' ? 'radio' : 'checkbox'}
                    aria-checked={on}
                    onClick={() => toggle(g.id, o.id)}
                  >
                    <span aria-hidden="true" className="mark">
                      {g.kind === 'one' ? (on ? '●' : '○') : on ? '☑' : '☐'}
                    </span>
                    <span>{nameOf(o)}</span>
                    {o.priceDelta !== 0 && <Price amount={o.priceDelta} currency={shop.currency} khrPerUsd={shop.khrPerUsd} sign />}
                  </button>
                );
              })}
            </div>
          </fieldset>
        ))}
        <div className="form-actions">
          <button className="btn btn-main" onClick={() => onAdd([...chosen])}>
            <T k="addToOrder" /> <Price amount={price} currency={shop.currency} khrPerUsd={shop.khrPerUsd} />
          </button>
          <button className="btn btn-plain" onClick={onCancel}>
            <T k="cancel" />
          </button>
        </div>
      </div>
    </div>
  );
}

/** FR-11 and FR-12: quantity, note, discount and remove for one line. */
function LineEditor({
  line,
  gross,
  shop,
  role,
  onChange,
  onRemove,
  onClose,
}: {
  line: CartLine;
  gross: number;
  shop: Shop;
  role: Role;
  onChange: (change: Partial<Pick<CartLine, 'quantity' | 'note' | 'discount'>>) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const [discountOpen, setDiscountOpen] = useState(false);
  return (
    <div className="line-editor">
      <div className="stepper" role="group" aria-label="Quantity">
        <button className="btn btn-quiet" aria-label="Less" disabled={line.quantity <= 1} onClick={() => onChange({ quantity: line.quantity - 1 })}>
          −
        </button>
        <span className="stepper-value" data-testid="quantity">
          {line.quantity}
        </span>
        <button
          className="btn btn-quiet"
          aria-label="More"
          disabled={line.quantity >= MAX_QUANTITY}
          onClick={() => onChange({ quantity: line.quantity + 1 })}
        >
          +
        </button>
      </div>
      <label className="field">
        <T k="note" />
        <input maxLength={MAX_NOTE_LENGTH} value={line.note} onChange={(e) => onChange({ note: e.target.value })} />
      </label>
      {discountOpen ? (
        <DiscountForm
          title="discountLine"
          current={line.discount}
          base={gross}
          shop={shop}
          role={role}
          onApply={(d) => {
            onChange({ discount: d });
            setDiscountOpen(false);
          }}
          onCancel={() => setDiscountOpen(false)}
        />
      ) : (
        <div className="order-actions">
          <button className="btn btn-quiet" onClick={() => setDiscountOpen(true)}>
            <T k="discountLine" />
          </button>
          <button className="btn btn-quiet" onClick={onRemove}>
            <T k="remove" />
          </button>
          <button className="btn btn-quiet" onClick={onClose}>
            <T k="done" />
          </button>
        </div>
      )}
    </div>
  );
}

/** FR-12: amount or percent, with a reason. A cashier cannot go over the shop's limit. */
function DiscountForm({
  title,
  current,
  base,
  shop,
  role,
  onApply,
  onCancel,
}: {
  title: 'discountLine' | 'discountSale';
  current: Discount | null;
  base: number;
  shop: Shop;
  role: Role;
  onApply: (d: Discount | null) => void;
  onCancel: () => void;
}) {
  const [kind, setKind] = useState<Discount['kind']>(current?.kind ?? 'percent');
  const [value, setValue] = useState(
    current ? (current.kind === 'percent' ? String(current.value) : moneyInputText(current.value, shop.currency)) : '',
  );
  const [reason, setReason] = useState(current?.reason ?? '');
  const [problem, setProblem] = useState<{ km: string; en: string } | null>(null);

  function apply() {
    const parsed = kind === 'percent' ? (/^\d{1,3}$/.test(value.trim()) ? Number(value.trim()) : null) : parseMoneyInput(value, shop.currency);
    const d: Discount = { kind, value: parsed ?? 0, reason: reason.trim() };
    if (parsed === null || !isValidDiscount(d)) {
      setProblem({ km: 'សូមបញ្ចូលចំនួន និងមូលហេតុ', en: 'Enter an amount and a reason.' });
      return;
    }
    const max = shop.cashierMaxDiscountPercent;
    if (role === 'cashier' && discountAmount(d, base, shop.currency) * 100 > max * base) {
      setProblem({
        km: `អ្នកគិតលុយអាចបញ្ចុះតម្លៃបានយ៉ាងច្រើន ${khmerNumber(max)}%`,
        en: `A cashier can discount at most ${max}%. Ask an owner.`,
      });
      return;
    }
    onApply(d);
  }

  return (
    <div className="discount-form">
      <h3>
        <T k={title} />
      </h3>
      <div className="choice">
        {(['percent', 'amount'] as const).map((k) => (
          <button key={k} type="button" className="btn btn-quiet" aria-pressed={kind === k} onClick={() => setKind(k)}>
            <span aria-hidden="true">{kind === k ? '●' : '○'}</span> <T k={k} inline />
          </button>
        ))}
      </div>
      <label className="field">
        <span className="bi">
          <span className="km">{kind === 'percent' ? 'ភាគរយ (%)' : `ចំនួនទឹកប្រាក់ (${shop.currency === 'USD' ? '$' : '៛'})`}</span>
          <span className="en">{kind === 'percent' ? 'Percent (%)' : `Amount (${shop.currency === 'USD' ? '$' : '៛'})`}</span>
        </span>
        <input inputMode={kind === 'percent' ? 'numeric' : 'decimal'} value={value} onChange={(e) => setValue(e.target.value)} />
      </label>
      <label className="field">
        <T k="reason" />
        <input maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>
      {problem && (
        <p className="message message-error" role="alert">
          <span className="icon" aria-hidden="true">
            !
          </span>
          <Bilingual km={problem.km} en={problem.en} />
        </p>
      )}
      <div className="order-actions">
        <button className="btn btn-main" onClick={apply}>
          <T k="apply" />
        </button>
        {current && (
          <button className="btn btn-quiet" onClick={() => onApply(null)}>
            <T k="removeDiscount" />
          </button>
        )}
        <button className="btn btn-quiet" onClick={onCancel}>
          <T k="cancel" />
        </button>
      </div>
    </div>
  );
}
