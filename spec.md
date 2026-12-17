# Simple SaaS POS: requirements specification

Version of 17 December 2026

A browser-based point of sale for cafés and small food and drink shops, with a cashier screen and a live customer-facing second screen. Version 1 gives pilot shops every feature. Real usage then decides which ones are free and which are paid.

## Build first, set plans later

Version 1 has no plans, prices or billing. Each major feature has its own on/off switch per shop, so it can move into a paid plan later without a rebuild.

1. Build the Must items with every switch on.
2. Run a free pilot with 5–10 shops for 4–6 weeks. Tell them from the start that some features may become paid.
3. Review usage and shop feedback against the table below.
4. Set the plans, then build subscription billing.

| Switchable feature | What to measure in the pilot | Sign it could be paid |
| --- | --- | --- |
| Customer screen | Share of sales made with it open | Shops keep it on daily and would miss it |
| Extra registers | Registers active per shop | Busier shops add a second one |
| Extra staff logins | Staff active per shop | Larger shops need more than two |
| Full report history and CSV export | Views and exports per week | Owners use it for bookkeeping |
| Idle slideshow and receipt branding | Shops that upload their own images | Shops ask for more control |

Selling, cash, KHQR and basic receipts have no switch. A shop cannot run without them, so they stay available to everyone.

## How the two screens work

The cashier screen runs the sale, and the customer screen only displays it. A shop with one screen can do everything else the same way.

*Diagram: The customer screen mirrors the cashier screen live (How the two screens connect)*

The customer screen can be set up in two ways, and both show the same page:

- **Paired tablet or phone (FR-29):** the cart goes through the cloud, so both devices need internet. Sharing the shop’s Wi-Fi is the normal setup, but a tablet on mobile data works too.
- **Second monitor (FR-22):** it runs from the cashier’s device and keeps working without internet.

If the internet drops, a paired tablet pauses and shows “Reconnecting”. The cashier can still take cash. Automatic KHQR confirmation also needs internet, so it waits until the connection returns.

## Functional requirements

“Must” items make up version 1.

### Accounts and staff

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-01 | An owner signs up with phone or email, verifies it, and creates one shop. | Must |
| FR-02 | The owner adds staff with a role: owner or cashier. | Must |
| FR-03 | Staff switch on a shared register with a 4–6 digit PIN. | Must |
| FR-04 | Only the owner can change prices, settings and staff. | Must |

### Products

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-05 | The owner creates, edits and archives products with name, price, category and photo. | Must |
| FR-06 | Products can carry a barcode, and a USB or Bluetooth scanner adds them to the cart. | Could |
| FR-07 | Products can have options that change the price, such as size or extra shot. | Must |
| FR-08 | Products import from a CSV file, with row-by-row error messages. | Should |
| FR-09 | Stock count drops with each sale and warns at a low level the owner sets. | Could |

### Selling on the cashier screen

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-10 | The cashier finds items by category, search or scan, and adds them with one tap. | Must |
| FR-11 | The cashier changes quantity, removes lines and adds a note. | Must |
| FR-12 | Discounts apply to a line or the whole sale, by amount or percent, up to a limit the owner sets. | Must |
| FR-13 | The cart always shows subtotal, discount, tax and total. | Must |
| FR-14 | The cashier holds a sale and resumes it later. | Should |
| FR-15 | A completed sale cannot be edited. Corrections are a void or refund with a reason and staff name. | Must |

### Payment and receipts

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-16 | Cash payment: the cashier enters the amount received and the system shows change due. | Must |
| FR-17 | KHQR payment: the system creates a QR code for the exact amount and marks the sale paid when the provider confirms. | Must |
| FR-18 | If no confirmation arrives, the cashier can re-check, cancel, or mark it paid manually. Manual marking is logged. | Must |
| FR-19 | One sale can be split between cash and KHQR. | Should |
| FR-20 | Receipts print on 58 mm and 80 mm thermal printers, and can be reprinted. | Must |
| FR-21 | The customer can open a digital receipt from a QR code. | Could |

### Customer screen

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-22 | The cashier opens the customer screen on a second monitor with one button, and it goes full screen. | Must |
| FR-23 | It shows items, quantities, discounts and total live as the cashier works. | Must |
| FR-24 | At payment it shows the KHQR code and amount, or cash received and change due. | Must |
| FR-25 | After payment it shows a thank-you message, then returns to the idle screen after 5 seconds. | Must |
| FR-26 | When idle it shows the shop’s logo, or a slideshow of images the owner uploads. | Should |
| FR-27 | It never shows staff names, cost prices, sales totals, notes or other customers’ sales. | Must |
| FR-28 | If it closes or disconnects, selling continues, the cashier sees a warning, and reopening restores the current cart. | Must |
| FR-29 | A separate tablet or phone can act as the customer screen. It pairs once by scanning a QR code or typing a short code, then reconnects by itself. | Must |

### Shifts and reports

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-30 | A cashier opens a shift with a starting cash amount and closes it with a count. The system shows any difference. | Must |
| FR-31 | A daily summary shows sales, refunds, discounts, tax and totals by payment method. | Must |
| FR-32 | Reports break down sales by product, category and staff member. | Should |
| FR-33 | Sales export to CSV. | Should |

### Feature switches and usage

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-34 | Each switchable feature can be turned on or off per shop. New shops start with all of them on. | Must |
| FR-35 | Number limits, such as registers and staff per shop, are settings and not fixed in code. | Must |
| FR-36 | The server enforces switches and limits. Hiding a button in the app is not enough. | Must |
| FR-37 | Turning a feature off takes effect after the current sale and never deletes data. | Must |
| FR-38 | An internal admin page lists shops and changes their switches and limits. | Must |
| FR-39 | The system counts use of each switchable feature per shop per day. | Must |
| FR-40 | Switches can be grouped into a named plan and applied to many shops at once. | Should |

## Non-functional requirements

Targets are starting proposals, set so each one can be tested.

| ID | Area | Requirement and target |
| --- | --- | --- |
| NFR-01 | Speed | Adding an item updates the cart in under 100 ms. |
| NFR-02 | Speed | The customer screen reflects a cart change in under 300 ms on a second monitor, and under 1 second on a paired tablet. |
| NFR-03 | Speed | The app opens in under 3 seconds on a low-cost Android tablet over 4G, after the first load. |
| NFR-04 | Offline | Cash sales, receipts and the second monitor keep working for at least 24 hours without internet. KHQR confirmation needs a connection. |
| NFR-05 | Offline | Queued sales sync within 1 minute of reconnecting, with none lost or duplicated. |
| NFR-06 | Offline | The last known feature switches stay valid for 7 days offline, so an outage never turns a feature off. |
| NFR-07 | Availability | The cloud service is up 99.5% of each month, with planned maintenance outside shop hours. |
| NFR-08 | Capacity | Version 1 supports 1,000 shops and 50 sales per second, and can grow by adding servers. |
| NFR-09 | Security | All traffic uses HTTPS. Passwords and PINs are stored hashed, and 5 wrong PINs lock the login for 5 minutes. |
| NFR-10 | Security | Every request is checked against the shop it belongs to. Automated tests prove one shop cannot read another’s data. |
| NFR-11 | Security | Card numbers are never stored or handled. The payment provider does that. |
| NFR-12 | Payment integrity | Payment confirmations are verified with the provider, and processing the same one twice has no effect. |
| NFR-13 | Audit | Voids, refunds, discounts, price changes and manual payments record who, when and why, and cannot be deleted. |
| NFR-14 | Backup | Daily backups plus continuous logs: at most 5 minutes of data lost, and service restored within 4 hours. |
| NFR-15 | Usability | A new cashier completes a cash sale within 10 minutes of first opening the app, without training. |
| NFR-16 | Usability | Touch targets are at least 44 px. The customer screen total is readable from 1.5 m. |
| NFR-17 | Language | Khmer and English throughout, switchable per user. Receipts print Khmer script correctly. |
| NFR-18 | Devices | Runs in current Chrome and Edge on Windows and Android. The second monitor needs a device that can extend its display. |
| NFR-19 | Accuracy | Money is stored as whole units (cents, riel), never as floating-point numbers. |
| NFR-20 | Support | Errors are logged with shop and register, and the team is alerted within 5 minutes of a payment or sync failure. |

## Cambodia requirements

This spec assumes the first customers are in Cambodia. Have a local tax adviser confirm the tax rows before launch.

| ID | Requirement | Basis |
| --- | --- | --- |
| KH-01 | Prices can be in USD or riel. Totals show both, using a rate the owner sets. | Common shop practice; to validate with pilot shops |
| KH-02 | Cash can be received in USD, riel or both, with change worked out in either. Riel rounds to the nearest 100. | Common shop practice; to validate with pilot shops |
| KH-03 | KHQR codes are dynamic (amount included), in USD or riel. Riel amounts have no decimals. | [ABA PayWay KHQR guideline](https://developer.payway.com.kh/khqr-guideline-3192101f0.md) |
| KH-04 | Each payment is matched to its sale by reference. A second payment on the same QR is flagged for refund. | The same guideline says a QR can be paid more than once |
| KH-05 | VAT is a setting: off, or 10% included in prices. | [Cambodia VAT guide](https://www.lookuptax.com/docs/country/cambodia-vat-guidelines-indirect-tax) |
| KH-06 | Receipts for VAT-registered shops carry the seller’s TIN and tax-inclusive prices, in Khmer with optional English below. | Same VAT guide |
| KH-07 | Sales records are kept for 10 years. | Same VAT guide: 10 years for medium and large taxpayers, 3 for small |

CamInvoice, the national e-invoicing system, is voluntary for consumer sales as of 2 November 2026 according to the same guide. Version 1 can leave it out, but invoice data should be stored in a form that allows adding it.

## Out of scope for version 1

- Plans, prices and subscription billing, until the pilot review
- Retail shops such as minimarts, which need large barcode catalogues, suppliers and full stock control
- Multiple stores under one account
- Kitchen display, table management and online ordering
- Loyalty points and customer accounts
- Purchasing, suppliers and accounting integrations
- Card terminals
- Touch input on the customer screen, such as tips or ratings
- Native iOS and Android apps

## Open questions

Before the build:

- [ ] Which KHQR provider comes first: a bank gateway such as ABA PayWay, or Bakong directly? Confirm how it proves a payment message is genuine.
- [ ] Which 5–10 cafés or food and drink shops will join the pilot?

After the pilot:

- [ ] Which features are free, and which are paid?
- [ ] What is the price, and is it per shop or per register?
- [ ] How do shops pay: automatic card charge, or a KHQR payment each month?
