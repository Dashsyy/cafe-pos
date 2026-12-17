# Café POS

A browser-based point of sale for cafés and small food and drink shops in Cambodia. It has a cashier screen and a live customer screen.

Read `spec.md` before planning any feature. It holds the numbered requirements (FR, NFR, KH). Name the requirement IDs you are working on in plans, commits and pull requests.

## How to work with me

- Explain things in simple English. Avoid jargon, or explain it.
- For a new feature, show a short plan first and wait for my OK before writing code.
- Build one small feature per pull request, with tests.
- At the end, tell me exactly how to try it myself.
- If the spec is unclear or two parts conflict, ask me. Do not guess.
- Build "Must" items only, unless I ask for more.

## Decisions already made

- Build first, decide pricing later. Version 1 has no plans, prices or billing.
- Each major feature has an on/off switch per shop, checked on the server (FR-34 to FR-39).
- Cafés and small food and drink shops only. No retail or minimart features.
- Product options such as size and extra shot are a Must. Barcodes are not.
- The customer screen is one page used in two ways:
  - Paired tablet or phone: syncs through the cloud and needs internet.
  - Second monitor on the cashier's device: works without internet.
- The customer screen only displays. It never controls the sale.
- Cash sales must work offline and sync later, with none lost or duplicated.

## Rules that must never break

- Store money as whole units (US cents, riel), never as floating-point numbers.
- A completed sale is never edited. Use a void or refund with a reason and staff name.
- A shop can never read another shop's data. Test this.
- Mark a KHQR sale paid only after the server verifies it with the provider, or a cashier marks it manually and that is logged.
- A payment message received twice must have no extra effect.
- Never show staff names, notes, cost prices or sales totals on the customer screen. Item options such as "less sweet" may show.
- Never put passwords, API keys or bank details in the code or in GitHub.

## Not decided yet: ask me

- KHQR provider: ABA PayWay or Bakong directly. Until then, build a fake provider behind one interface so the real one can be swapped in.
- Technology stack and hosting. Recommend one simple option with reasons and rough monthly cost.

## Design

Match `cashier-screen.png` and `customer-screen.png`. The names, prices, staff and QR code in them are samples.

| Use | Background | Text |
| --- | --- | --- |
| Page | `#E1EFE8` | `#0C2F28` |
| Order panel | `#0F3F35` | `#F3FFF9` |
| Quiet buttons in the order panel | `#1C5246` | `#F3FFF9` |
| Main action (Show KHQR) | `#FF93BB` | `#0C2F28` |
| Coffee | `#1B6653` | `#FFFFFF` |
| Tea | `#86CBA2` | `#0C2F28` |
| Fruit | `#F8ABC7` | `#0C2F28` |
| Food | `#F2DF6B` | `#0C2F28` |
| Paid | `#F2DF6B` | `#0C2F28` |
| Offline | `#0C2F28` | `#FFFFFF` |
| Not paid | `#9B1B1B` | `#FFFFFF` |

- Font: Kantumruy Pro, for both Khmer and English.
- Khmer name first and larger, English below it.
- Each menu category is one solid band of color across the screen. Use the same color for that item in the order list and on the customer screen.
- On the customer screen, order items stack as color layers. A higher line total gets a taller layer, but every layer must stay readable and long orders must scroll.
- Square corners. No shadows, gradients, emoji or rounded card grids.
- Red is only for "Not paid". Every status also has an icon and a word, never color alone.
- Touch targets are at least 48 px. Text contrast is at least 4.5 to 1.

## Build order

1. Project setup, with one command to run it and one to test it
2. Sign-up, shop, staff roles and PIN (FR-01 to FR-04)
3. Products and options (FR-05, FR-07)
4. Cashier screen and cart (FR-10 to FR-13, FR-15)
5. Cash payment, USD and riel, receipts (FR-16, FR-20, KH-01, KH-02, KH-05, KH-06)
6. Offline cash sales and sync (NFR-04, NFR-05)
7. Customer screen: second monitor, then paired tablet (FR-22 to FR-25, FR-27 to FR-29)
8. KHQR payment (FR-17, FR-18, KH-03, KH-04)
9. Shifts and daily summary (FR-30, FR-31)
10. Feature switches, usage counts and admin page (FR-34 to FR-39)
