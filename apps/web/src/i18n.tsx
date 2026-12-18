import type { ReactNode } from 'react';
import type { Role } from '@cafe-pos/shared';
import { ApiError } from './api.js';

/**
 * All screen text, Khmer first and English below (NFR-17).
 * The Khmer wording is a first draft: have a native speaker check it.
 */
export const text = {
  appName: { km: 'ប្រព័ន្ធលក់ហាងកាហ្វេ', en: 'Café POS' },
  login: { km: 'ចូល', en: 'Log in' },
  loginTitle: { km: 'ចូលម៉ាស៊ីនគិតលុយ', en: 'Log in this register' },
  signup: { km: 'ចុះឈ្មោះហាងថ្មី', en: 'Sign up a new shop' },
  email: { km: 'អ៊ីមែល', en: 'Email' },
  password: { km: 'ពាក្យសម្ងាត់ (យ៉ាងតិច ៨ តួ)', en: 'Password (at least 8 characters)' },
  newPassword: { km: 'ពាក្យសម្ងាត់ថ្មី (យ៉ាងតិច ៨ តួ)', en: 'New password (at least 8 characters)' },
  shopName: { km: 'ឈ្មោះហាង', en: 'Shop name' },
  yourName: { km: 'ឈ្មោះរបស់អ្នក', en: 'Your name' },
  pin: { km: 'លេខ PIN (៤ ដល់ ៦ ខ្ទង់)', en: 'PIN (4 to 6 digits)' },
  newPin: { km: 'លេខ PIN ថ្មី (ទុកទទេ បើមិនប្តូរ)', en: 'New PIN (leave empty to keep it)' },
  code: { km: 'លេខកូដ ៦ ខ្ទង់', en: '6-digit code' },
  codeSent: { km: 'យើងបានផ្ញើលេខកូដទៅ', en: 'We sent a code to' },
  verify: { km: 'ផ្ទៀងផ្ទាត់', en: 'Verify' },
  resend: { km: 'ផ្ញើលេខកូដម្តងទៀត', en: 'Send the code again' },
  resent: { km: 'បានផ្ញើលេខកូដថ្មី', en: 'A new code was sent' },
  forgot: { km: 'ភ្លេចពាក្យសម្ងាត់', en: 'Forgot password' },
  sendResetCode: { km: 'ផ្ញើលេខកូដ', en: 'Send code' },
  resetPassword: { km: 'ប្តូរពាក្យសម្ងាត់', en: 'Set new password' },
  passwordChanged: { km: 'បានប្តូរពាក្យសម្ងាត់ សូមចូលម្តងទៀត', en: 'Password changed. Please log in.' },
  back: { km: 'ត្រឡប់ក្រោយ', en: 'Back' },
  haveAccount: { km: 'មានគណនីរួចហើយ', en: 'I already have an account' },
  whoIsUsing: { km: 'តើអ្នកណាកំពុងប្រើម៉ាស៊ីននេះ?', en: 'Who is using this register?' },
  enterPin: { km: 'បញ្ចូលលេខ PIN', en: 'Enter your PIN' },
  clear: { km: 'លុប', en: 'Clear' },
  ok: { km: 'យល់ព្រម', en: 'OK' },
  switchStaff: { km: 'ប្តូរបុគ្គលិក', en: 'Switch staff' },
  staff: { km: 'បុគ្គលិក', en: 'Staff' },
  addStaff: { km: 'បន្ថែមបុគ្គលិក', en: 'Add staff' },
  name: { km: 'ឈ្មោះ', en: 'Name' },
  role: { km: 'តួនាទី', en: 'Role' },
  owner: { km: 'ម្ចាស់ហាង', en: 'Owner' },
  cashier: { km: 'អ្នកគិតលុយ', en: 'Cashier' },
  edit: { km: 'កែ', en: 'Edit' },
  save: { km: 'រក្សាទុក', en: 'Save' },
  cancel: { km: 'បោះបង់', en: 'Cancel' },
  active: { km: 'កំពុងប្រើ', en: 'Active' },
  inactive: { km: 'បានបិទ', en: 'Turned off' },
  turnOff: { km: 'បិទ', en: 'Turn off' },
  turnOn: { km: 'បើកវិញ', en: 'Turn on' },
  logout: { km: 'ចាកចេញពីម៉ាស៊ីននេះ', en: 'Log out this register' },
  signedInAs: { km: 'កំពុងប្រើ៖', en: 'Signed in:' },
  sellingNext: { km: 'ផ្ទាំងលក់នឹងមកដល់ក្នុងជំហានបន្ទាប់', en: 'The selling screen comes in the next step.' },
  saved: { km: 'បានរក្សាទុក', en: 'Saved' },
  sell: { km: 'លក់', en: 'Sell' },
  menu: { km: 'ម៉ឺនុយ', en: 'Menu' },
  settings: { km: 'ការកំណត់', en: 'Settings' },
  coffee: { km: 'កាហ្វេ', en: 'Coffee' },
  tea: { km: 'តែ', en: 'Tea' },
  fruit: { km: 'ផ្លែឈើ', en: 'Fruit' },
  food: { km: 'អាហារ', en: 'Food' },
  addProduct: { km: 'បន្ថែមមុខទំនិញ', en: 'Add product' },
  editProduct: { km: 'កែមុខទំនិញ', en: 'Edit product' },
  nameKm: { km: 'ឈ្មោះជាភាសាខ្មែរ', en: 'Khmer name' },
  nameEn: { km: 'ឈ្មោះជាភាសាអង់គ្លេស', en: 'English name' },
  category: { km: 'ប្រភេទ', en: 'Category' },
  price: { km: 'តម្លៃ', en: 'Price' },
  photo: { km: 'រូបថត', en: 'Photo' },
  choosePhoto: { km: 'ជ្រើសរើសរូបថត', en: 'Choose photo' },
  removePhoto: { km: 'ដករូបថតចេញ', en: 'Remove photo' },
  optionGroups: { km: 'ជម្រើស (ដូចជា ទំហំ ឬបន្ថែម)', en: 'Options (such as size or extras)' },
  addGroup: { km: 'បន្ថែមក្រុមជម្រើស', en: 'Add option group' },
  groupName: { km: 'ឈ្មោះក្រុម', en: 'Group name' },
  pickOne: { km: 'ជ្រើសតែមួយ', en: 'Pick one' },
  pickMany: { km: 'ជ្រើសបានច្រើន', en: 'Pick any' },
  addOption: { km: 'បន្ថែមជម្រើស', en: 'Add choice' },
  priceChange: { km: 'តម្លៃបន្ថែម', en: 'Price change' },
  remove: { km: 'ដកចេញ', en: 'Remove' },
  removeGroup: { km: 'ដកក្រុមនេះចេញ', en: 'Remove this group' },
  archive: { km: 'ដាក់ក្នុងបណ្ណសារ', en: 'Archive' },
  restore: { km: 'យកមកលក់វិញ', en: 'Restore' },
  archived: { km: 'ក្នុងបណ្ណសារ', en: 'Archived' },
  showArchived: { km: 'បង្ហាញមុខទំនិញក្នុងបណ្ណសារ', en: 'Show archived products' },
  hideArchived: { km: 'លាក់មុខទំនិញក្នុងបណ្ណសារ', en: 'Hide archived products' },
  noProducts: { km: 'មិនទាន់មានមុខទំនិញ', en: 'No products yet' },
  shopNameLabel: { km: 'ឈ្មោះហាង', en: 'Shop name' },
  mainCurrency: { km: 'រូបិយប័ណ្ណគោល', en: 'Main currency' },
  usd: { km: 'ដុល្លារ', en: 'US dollar (USD)' },
  khr: { km: 'រៀល', en: 'Riel (KHR)' },
  rate: { km: 'អត្រាប្តូរប្រាក់ (រៀល ក្នុង ១ ដុល្លារ)', en: 'Exchange rate (riel for 1 dollar)' },
  search: { km: 'ស្វែងរក', en: 'Search' },
  order: { km: 'ការកម្ម៉ង់', en: 'Order' },
  emptyOrder: { km: 'ចុចលើមុខទំនិញដើម្បីបន្ថែម', en: 'Tap an item to add it' },
  addToOrder: { km: 'បន្ថែមទៅការកម្ម៉ង់', en: 'Add to order' },
  quantity: { km: 'ចំនួន', en: 'Quantity' },
  note: { km: 'កំណត់ចំណាំ (សម្រាប់បុគ្គលិកតែប៉ុណ្ណោះ)', en: 'Note (staff only)' },
  discount: { km: 'បញ្ចុះតម្លៃ', en: 'Discount' },
  discountLine: { km: 'បញ្ចុះតម្លៃមុខនេះ', en: 'Discount this item' },
  discountSale: { km: 'បញ្ចុះតម្លៃទាំងមូល', en: 'Discount whole sale' },
  amount: { km: 'ចំនួនទឹកប្រាក់', en: 'Amount' },
  percent: { km: 'ភាគរយ', en: 'Percent' },
  reason: { km: 'មូលហេតុ', en: 'Reason' },
  apply: { km: 'អនុវត្ត', en: 'Apply' },
  removeDiscount: { km: 'ដកការបញ្ចុះតម្លៃ', en: 'Remove discount' },
  subtotal: { km: 'សរុបរង', en: 'Subtotal' },
  vatIncluded: { km: 'អាករ ១០% (រួមក្នុងតម្លៃ)', en: 'VAT 10% (included)' },
  noVat: { km: 'ពន្ធ៖ គ្មាន', en: 'Tax: none' },
  total: { km: 'សរុប', en: 'Total' },
  clearOrder: { km: 'លុបការកម្ម៉ង់', en: 'Clear order' },
  done: { km: 'រួចរាល់', en: 'Done' },
  nothingFound: { km: 'រកមិនឃើញ', en: 'Nothing found' },
  paymentNext: { km: 'ការបង់ប្រាក់នឹងមកដល់ក្នុងជំហានបន្ទាប់', en: 'Payment comes in the next step.' },
  vatSetting: { km: 'អាករលើតម្លៃបន្ថែម (VAT)', en: 'VAT' },
  vatOff: { km: 'បិទ', en: 'Off' },
  maxDiscount: { km: 'ការបញ្ចុះតម្លៃច្រើនបំផុតសម្រាប់អ្នកគិតលុយ (%)', en: 'Most a cashier may discount (%)' },
  sales: { km: 'ការលក់', en: 'Sales' },
  payCash: { km: 'បង់ជាសាច់ប្រាក់', en: 'Cash' },
  toPay: { km: 'ត្រូវបង់', en: 'To pay' },
  dollarsReceived: { km: 'ដុល្លារដែលទទួល ($)', en: 'Dollars received ($)' },
  rielReceived: { km: 'រៀលដែលទទួល (៛)', en: 'Riel received (៛)' },
  exact: { km: 'គ្រប់ចំនួន', en: 'Exact' },
  change: { km: 'ប្រាក់អាប់', en: 'Change' },
  changeUsd: { km: 'ជាដុល្លារ', en: 'In dollars' },
  changeKhr: { km: 'ជារៀល', en: 'In riel' },
  changeMixed: { km: 'ដុល្លារ និងរៀល', en: 'Dollars and riel' },
  completeSale: { km: 'បញ្ចប់ការលក់', en: 'Complete sale' },
  receipt: { km: 'វិក្កយបត្រ', en: 'Receipt' },
  receiptNo: { km: 'លេខ', en: 'No.' },
  date: { km: 'កាលបរិច្ឆេទ', en: 'Date' },
  cashierLabel: { km: 'អ្នកគិតលុយ', en: 'Cashier' },
  tinLabel: { km: 'លេខអត្តសញ្ញាណកម្មសារពើពន្ធ', en: 'TIN' },
  vatNote: { km: 'តម្លៃរួមបញ្ចូលអាករ ១០%', en: 'Prices include 10% VAT' },
  cashReceived: { km: 'ប្រាក់ទទួល', en: 'Cash received' },
  thanks: { km: 'សូមអរគុណ!', en: 'Thank you!' },
  voided: { km: 'បានលុបចោល', en: 'Voided' },
  refunded: { km: 'បានសងប្រាក់វិញ', en: 'Refunded' },
  print: { km: 'បោះពុម្ព', en: 'Print' },
  newSale: { km: 'ការលក់ថ្មី', en: 'New sale' },
  close: { km: 'បិទ', en: 'Close' },
  voidSale: { km: 'លុបចោលការលក់', en: 'Void sale' },
  refund: { km: 'សងប្រាក់វិញ', en: 'Refund' },
  refundWhich: { km: 'ចំនួនដែលត្រូវសងវិញ', en: 'How many to refund' },
  refundTotal: { km: 'ប្រាក់ត្រូវសង', en: 'Money to give back' },
  paper: { km: 'ទំហំក្រដាស', en: 'Paper width' },
  noSales: { km: 'មិនទាន់មានការលក់', en: 'No sales yet' },
  tin: { km: 'លេខ TIN (បោះពុម្ពនៅពេលបើក VAT)', en: 'Tax number (TIN), printed when VAT is on' },
  receiptEnglish: { km: 'ភាសាអង់គ្លេសនៅលើវិក្កយបត្រ', en: 'English on receipts' },
  yes: { km: 'បាទ/ចាស', en: 'Yes' },
  no: { km: 'ទេ', en: 'No' },
  saleSaved: { km: 'ការលក់ត្រូវបានរក្សាទុក', en: 'Sale saved' },
  currencyNote: {
    km: 'តម្លៃទាំងអស់ប្រើរូបិយប័ណ្ណគោល។ អាចប្តូរបានតែមុនពេលបន្ថែមមុខទំនិញដំបូង។',
    en: 'All prices use the main currency. It can only change before the first product is added.',
  },
  offline: { km: 'គ្មានអ៊ីនធឺណិត', en: 'Offline' },
  waitingToSend: { km: 'កំពុងរង់ចាំផ្ញើ', en: 'Waiting to send' },
  couldNotSend: { km: 'ផ្ញើមិនបាន', en: 'Could not send' },
  tryAgain: { km: 'ព្យាយាមម្តងទៀត', en: 'Try again' },
  savedOnRegister: {
    km: 'គ្មានអ៊ីនធឺណិត។ ការលក់នេះត្រូវបានរក្សាទុកនៅលើម៉ាស៊ីននេះ ហើយនឹងផ្ញើនៅពេលមានអ៊ីនធឺណិតវិញ។',
    en: 'No internet. This sale is saved on this register and will be sent when the internet is back.',
  },
  needsReview: { km: 'ត្រូវពិនិត្យ', en: 'Needs review' },
  sentLater: { km: 'លក់ពេលគ្មានអ៊ីនធឺណិត', en: 'Made offline' },
  markChecked: { km: 'សម្គាល់ថាបានពិនិត្យ', en: 'Mark as checked' },
  checkedBy: { km: 'បានពិនិត្យដោយ', en: 'Checked by' },
  flag_prices_changed: {
    km: 'តម្លៃ VAT ឬអត្រាប្តូរប្រាក់បានផ្លាស់ប្តូរ ខណៈម៉ាស៊ីនគ្មានអ៊ីនធឺណិត។ ការលក់ត្រូវបានរក្សាទុកតាមតម្លៃដែលអតិថិជនបានបង់។',
    en: 'Prices, VAT or the riel rate changed while this register was offline. The sale is kept at what the customer paid.',
  },
  flag_discount_over_limit: {
    km: 'ការបញ្ចុះតម្លៃលើសដែនកំណត់សម្រាប់អ្នកគិតលុយ',
    en: 'A discount is over the cashier limit.',
  },
  flag_not_enough_cash: { km: 'ប្រាក់ទទួលមិនគ្រប់តម្លៃសរុប', en: 'The cash recorded does not cover the total.' },
  flag_renumbered: {
    km: 'លេខវិក្កយបត្រត្រូវបានប្រើរួចហើយ ដូច្នេះការលក់នេះបានលេខថ្មី',
    en: 'The receipt number was already used, so this sale got a new number.',
  },
  flag_khqr_marked_paid: {
    km: 'ការបង់ KHQR ត្រូវបានសម្គាល់ថាបានបង់ដោយដៃ ដោយគ្មានការបញ្ជាក់ពីធនាគារ',
    en: 'This KHQR payment was marked paid by hand, without the bank confirming it.',
  },
  showKhqr: { km: 'បង្ហាញ KHQR', en: 'Show KHQR' },
  khqrTitle: { km: 'បង់ប្រាក់ដោយ KHQR', en: 'Pay by KHQR' },
  khqrScan: { km: 'សូមឱ្យអតិថិជនស្កេនកូដនេះ', en: 'Ask the customer to scan this code.' },
  notPaid: { km: 'មិនទាន់បង់', en: 'Not paid' },
  paid: { km: 'បានបង់', en: 'Paid' },
  khqrWaiting: { km: 'កំពុងរង់ចាំការបញ្ជាក់ពីធនាគារ…', en: 'Waiting for the bank to confirm…' },
  khqrExpiresIn: { km: 'កូដផុតកំណត់ក្នុង', en: 'Code expires in' },
  khqrExpired: { km: 'កូដនេះផុតកំណត់ហើយ', en: 'This code has expired.' },
  khqrCancelled: { km: 'បានបោះបង់ KHQR', en: 'KHQR cancelled' },
  khqrOffline: { km: 'KHQR ត្រូវការអ៊ីនធឺណិត។ សូមទទួលសាច់ប្រាក់', en: 'KHQR needs the internet. Take cash instead.' },
  checkAgain: { km: 'ពិនិត្យម្តងទៀត', en: 'Check again' },
  cancelKhqr: { km: 'បោះបង់', en: 'Cancel' },
  markPaid: { km: 'សម្គាល់ថាបានបង់', en: 'Mark paid' },
  markPaidHelp: {
    km: 'ប្រើតែពេលអ្នកបានឃើញការបង់ប្រាក់ក្នុងកម្មវិធីធនាគារ ប៉ុន្តែប្រព័ន្ធមិនបានទទួលការបញ្ជាក់។ វានឹងត្រូវបានកត់ត្រា ហើយម្ចាស់ហាងនឹងពិនិត្យ។',
    en: 'Only when you have seen the payment in the bank app but no confirmation came. It is logged and the owner will check it.',
  },
  markPaidReason: { km: 'មូលហេតុ (ឧ. បានឃើញការបង់ក្នុងកម្មវិធី ABA)', en: 'Reason (for example: saw the payment in the ABA app)' },
  testPay: { km: 'សាកល្បង៖ ធ្វើពុតថាអតិថិជនបានបង់', en: 'Test: pretend the customer paid' },
  khqrTestNote: {
    km: 'នេះជាធនាគារសាកល្បង។ គ្មាននរណាម្នាក់អាចបង់ពិតប្រាកដបានទេ។',
    en: 'This is a test bank. Nobody can really pay this code.',
  },
  reference: { km: 'លេខយោង', en: 'Reference' },
  paidByKhqr: { km: 'បង់ដោយ KHQR', en: 'Paid by KHQR' },
  markedPaidByHand: { km: 'សម្គាល់ថាបានបង់ដោយដៃ', en: 'Marked paid by hand' },
  khqrProblems: { km: 'ប្រាក់ KHQR ដែលត្រូវប្រគល់វិញ', en: 'KHQR money to give back' },
  khqrProblemsNone: { km: 'គ្មាន', en: 'None' },
  problem_extra_payment: { km: 'បានបង់ពីរដង', en: 'Paid a second time' },
  problem_late_payment: { km: 'បង់ក្រោយពេលបោះបង់ ឬផុតកំណត់', en: 'Paid after it was cancelled or expired' },
  problem_wrong_amount: { km: 'ចំនួនទឹកប្រាក់ខុស', en: 'Wrong amount paid' },
  markRefunded: { km: 'សម្គាល់ថាបានប្រគល់វិញ', en: 'Mark as given back' },
  refundedBy: { km: 'បានប្រគល់វិញដោយ', en: 'Given back by' },
  howGivenBack: { km: 'របៀបប្រគល់វិញ (ឧ. ផ្ទេរតាម ABA)', en: 'How it was given back (for example: ABA transfer)' },
  shift: { km: 'វេនការងារ', en: 'Shift' },
  summary: { km: 'សង្ខេបប្រចាំថ្ងៃ', en: 'Daily summary' },
  openShift: { km: 'បើកវេន', en: 'Open shift' },
  openShiftHelp: {
    km: 'រាប់សាច់ប្រាក់ក្នុងថតលុយ មុនពេលលក់ដំបូង។',
    en: 'Count the cash in the drawer before the first sale.',
  },
  drawerDollars: { km: 'ដុល្លារក្នុងថត', en: 'Dollars in the drawer' },
  drawerRiel: { km: 'រៀលក្នុងថត', en: 'Riel in the drawer' },
  openedBy: { km: 'បើកដោយ', en: 'Opened by' },
  closedBy: { km: 'បិទដោយ', en: 'Closed by' },
  startingCash: { km: 'សាច់ប្រាក់ដើមវេន', en: 'Starting cash' },
  cashSalesIn: { km: 'សាច់ប្រាក់ពីការលក់', en: 'Cash from sales' },
  cashPaidBack: { km: 'សាច់ប្រាក់សងវិញ', en: 'Cash paid back' },
  expectedCash: { km: 'សាច់ប្រាក់ដែលគួរមាន', en: 'Expected cash' },
  countedCash: { km: 'សាច់ប្រាក់ដែលរាប់បាន', en: 'Counted cash' },
  difference: { km: 'ខុសគ្នា', en: 'Difference' },
  countMatches: { km: 'ត្រូវគ្នា', en: 'Count matches' },
  closeShift: { km: 'បិទវេន', en: 'Close shift' },
  closeShiftHelp: {
    km: 'រាប់សាច់ប្រាក់ទាំងអស់ក្នុងថត ដុល្លារ និងរៀលដាច់ពីគ្នា។ ចំនួនដែលគួរមាននឹងបង្ហាញក្រោយពេលបិទវេន។',
    en: 'Count all the cash in the drawer, dollars and riel apart. The expected amount shows after the shift is closed.',
  },
  countMismatch: {
    km: 'ចំនួនដែលរាប់មិនត្រូវនឹងចំនួនដែលគួរមាន។ រាប់ម្តងទៀត ឬសរសេរពីអ្វីដែលបានកើតឡើង។',
    en: 'The count does not match what was expected. Count again, or write what happened.',
  },
  countNote: { km: 'កំណត់ចំណាំ', en: 'What happened' },
  shiftClosedTitle: { km: 'វេនបានបិទ', en: 'Shift closed' },
  closedOffline: {
    km: 'បិទពេលគ្មានអ៊ីនធឺណិត។ តួលេខនេះគណនាលើម៉ាស៊ីននេះ ហើយនឹងផ្ញើនៅពេលមានអ៊ីនធឺណិតវិញ។',
    en: 'Closed without internet. These figures were worked out on this register and will be sent when the internet is back.',
  },
  shiftStillOpen: { km: 'វេននៅបើក', en: 'Still open' },
  shifts: { km: 'វេនការងារ', en: 'Shifts' },
  noShifts: { km: 'គ្មានវេនថ្ងៃនេះ', en: 'No shifts this day' },
  taxVat: { km: 'អាករលើតម្លៃបន្ថែម (VAT)', en: 'VAT' },
  salesCount: { km: 'ចំនួនការលក់', en: 'Number of sales' },
  salesBeforeDiscount: { km: 'ការលក់មុនបញ្ចុះតម្លៃ', en: 'Sales before discount' },
  refundsGiven: { km: 'ប្រាក់សងវិញ', en: 'Refunds' },
  netSales: { km: 'ការលក់សុទ្ធ', en: 'Net sales' },
  byCash: { km: 'សាច់ប្រាក់', en: 'Cash' },
  byKhqr: { km: 'KHQR', en: 'KHQR' },
  khqrByHand: { km: 'KHQR សម្គាល់ថាបានបង់ដោយដៃ', en: 'KHQR marked paid by hand' },
  voidedSales: { km: 'ការលក់ដែលបានលុបចោល', en: 'Voided sales' },
  customerScreen: { km: 'អេក្រង់អតិថិជន', en: 'Customer screen' },
  tablet: { km: 'ថេប្លេត', en: 'Tablet' },
  connecting: { km: 'កំពុងភ្ជាប់ឡើងវិញ…', en: 'Reconnecting…' },
  fillScreen: { km: 'ចុចដើម្បីពេញអេក្រង់', en: 'Tap to fill the screen' },
  stillNeeded: { km: 'នៅខ្វះ', en: 'Still needed' },
  pairTitle: { km: 'ភ្ជាប់ថេប្លេត ឬទូរស័ព្ទ', en: 'Pair a tablet or phone' },
  pairHelpTablet: {
    km: 'វាយលេខកូដដែលបង្ហាញនៅលើម៉ាស៊ីនគិតលុយ (ប៊ូតុង «ថេប្លេត»)',
    en: 'Type the code shown on the register (the "Tablet" button).',
  },
  pairHelpRegister: {
    km: 'នៅលើថេប្លេត ស្កេន QR នេះដោយកាមេរ៉ា ឬបើក /customer ហើយវាយលេខកូដ។ លេខកូដប្រើបាន ១០ នាទី។',
    en: 'On the tablet, scan this QR code with the camera, or open /customer and type the code. The code works for 10 minutes.',
  },
  pairCode: { km: 'លេខកូដ', en: 'Code' },
  pairButton: { km: 'ភ្ជាប់', en: 'Pair' },
  unpair: { km: 'ឈប់ភ្ជាប់ថេប្លេត', en: 'Unpair tablet' },
  tabletConnected: { km: 'ថេប្លេតបានភ្ជាប់', en: 'Tablet connected' },
  tabletNotConnected: { km: 'ថេប្លេតមិនបានភ្ជាប់', en: 'Tablet not connected' },
  noTablet: { km: 'មិនទាន់ភ្ជាប់ថេប្លេត', en: 'No tablet paired' },
  customerScreenClosed: { km: 'អេក្រង់អតិថិជនបានបិទ', en: 'Customer screen closed' },
  reopen: { km: 'បើកម្តងទៀត', en: 'Open again' },
} satisfies Record<string, { km: string; en: string }>;

export type TextKey = keyof typeof text;

/** Khmer on top and larger, English below. */
export function T({ k, inline = false }: { k: TextKey; inline?: boolean }) {
  return <Bilingual km={text[k].km} en={text[k].en} inline={inline} />;
}

export function Bilingual({ km, en, inline = false }: { km: ReactNode; en: ReactNode; inline?: boolean }) {
  return (
    <span className={inline ? 'bi bi-inline' : 'bi'}>
      <span className="km" lang="km">
        {km}
      </span>
      <span className="en" lang="en">
        {en}
      </span>
    </span>
  );
}

export function roleText(role: Role): TextKey {
  return role === 'owner' ? 'owner' : 'cashier';
}

const khmerDigits = '០១២៣៤៥៦៧៨៩';
export function khmerNumber(n: number): string {
  return String(n).replace(/\d/g, (d) => khmerDigits[Number(d)]!);
}

/** Turns a server error into words a cashier understands. */
export function errorText(error: unknown): { km: string; en: string } {
  if (!(error instanceof ApiError)) return { km: 'មានបញ្ហា សូមព្យាយាមម្តងទៀត', en: 'Something went wrong. Please try again.' };
  const b = error.body as { error: string; attemptsLeft?: number; retryAfterSeconds?: number };
  const minutes = Math.max(1, Math.ceil((b.retryAfterSeconds ?? 0) / 60));
  switch (b.error) {
    case 'network':
      return { km: 'មិនអាចភ្ជាប់ទៅម៉ាស៊ីនមេបានទេ', en: 'Cannot reach the server. Check the internet.' };
    case 'invalid_input':
      return { km: 'សូមពិនិត្យព័ត៌មានដែលបានបញ្ចូល', en: 'Please check what you typed.' };
    case 'email_taken':
      return { km: 'អ៊ីមែលនេះមានគណនីរួចហើយ', en: 'This email already has an account. Log in instead.' };
    case 'not_verified':
      return { km: 'សូមផ្ទៀងផ្ទាត់អ៊ីមែលរបស់អ្នកជាមុនសិន', en: 'Please verify your email first.' };
    case 'wrong_login':
      return { km: 'អ៊ីមែល ឬពាក្យសម្ងាត់មិនត្រឹមត្រូវ', en: 'Wrong email or password.' };
    case 'wrong_code':
      return { km: 'លេខកូដមិនត្រឹមត្រូវ', en: 'Wrong code.' };
    case 'code_expired':
      return { km: 'លេខកូដហួសសុពលភាព សូមស្នើលេខកូដថ្មី', en: 'This code no longer works. Ask for a new one.' };
    case 'too_soon':
      return {
        km: `សូមរង់ចាំ ${khmerNumber(b.retryAfterSeconds ?? 60)} វិនាទី`,
        en: `Please wait ${b.retryAfterSeconds ?? 60} seconds.`,
      };
    case 'wrong_pin':
      return {
        km: `លេខ PIN មិនត្រឹមត្រូវ។ នៅសល់ ${khmerNumber(b.attemptsLeft ?? 0)} ដង`,
        en: `Wrong PIN. ${b.attemptsLeft} ${b.attemptsLeft === 1 ? 'try' : 'tries'} left.`,
      };
    case 'pin_locked':
      return {
        km: `ជាប់សោ។ សូមរង់ចាំ ${khmerNumber(minutes)} នាទី`,
        en: `Locked after 5 wrong PINs. Wait ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`,
      };
    case 'owner_only':
      return { km: 'សម្រាប់តែម្ចាស់ហាងប៉ុណ្ណោះ', en: 'Only an owner can do this.' };
    case 'last_owner':
      return { km: 'ហាងត្រូវមានម្ចាស់យ៉ាងហោចណាស់ម្នាក់', en: 'The shop needs at least one active owner.' };
    case 'currency_locked':
      return {
        km: 'មិនអាចប្តូររូបិយប័ណ្ណគោលបានទេ ព្រោះមានមុខទំនិញរួចហើយ',
        en: 'The main currency cannot change after products are added.',
      };
    case 'bad_photo':
      return { km: 'ឯកសារនេះមិនមែនជារូបថតដែលប្រើបានទេ', en: 'This file is not a photo we can use. Try a JPG or PNG.' };
    case 'photo_too_big':
      return { km: 'រូបថតធំពេក', en: 'The photo is too big.' };
    case 'menu_changed':
      return {
        km: 'តម្លៃ ឬម៉ឺនុយបានផ្លាស់ប្តូរ។ ការកម្ម៉ង់ត្រូវបានធ្វើបច្ចុប្បន្នភាព សូមពិនិត្យម្តងទៀត',
        en: 'Prices or the menu changed. The order was updated. Check it and try again.',
      };
    case 'discount_over_limit':
      return { km: 'ការបញ្ចុះតម្លៃលើសដែនកំណត់', en: 'A discount is over the cashier limit. Ask an owner.' };
    case 'not_enough_cash':
      return { km: 'ប្រាក់ទទួលមិនគ្រប់', en: 'Not enough cash received.' };
    case 'empty_sale':
      return { km: 'មិនមានមុខទំនិញក្នុងការកម្ម៉ង់', en: 'The order is empty.' };
    case 'no_register':
      return { km: 'សូមចូលម៉ាស៊ីននេះម្តងទៀត', en: 'Please log this register in again.' };
    case 'already_voided':
      return { km: 'ការលក់នេះត្រូវបានលុបចោលរួចហើយ', en: 'This sale is already voided.' };
    case 'has_refunds':
      return { km: 'ការលក់នេះមានការសងប្រាក់វិញ មិនអាចលុបចោលបានទេ', en: 'This sale has refunds, so it cannot be voided.' };
    case 'too_much_refund':
      return { km: 'ចំនួនសងវិញលើសពីចំនួនដែលបានលក់', en: 'That is more than is left to refund.' };
    case 'staff_changed':
      return { km: 'អ្នកប្រើម៉ាស៊ីនបានផ្លាស់ប្តូរ សូមបញ្ចូល PIN ម្តងទៀត', en: 'The person on this register changed. Please enter your PIN again.' };
    case 'sales_waiting':
      return {
        km: 'មានការលក់កំពុងរង់ចាំផ្ញើ។ សូមភ្ជាប់អ៊ីនធឺណិត ហើយរង់ចាំមុនពេលចាកចេញ',
        en: 'Some sales are still waiting to be sent. Connect to the internet and wait before logging out.',
      };
    case 'offline_pin_unknown':
      return {
        km: 'គ្មានអ៊ីនធឺណិត ហើយម៉ាស៊ីននេះមិនទាន់ស្គាល់ PIN របស់អ្នក',
        en: 'No internet, and this register does not have your PIN yet. Ask someone already signed in, or connect.',
      };
    case 'khqr_not_set_up':
      return { km: 'KHQR មិនទាន់បានរៀបចំសម្រាប់ហាងនេះ', en: 'KHQR is not set up for this shop yet.' };
    case 'khqr_closed':
      return { km: 'KHQR នេះត្រូវបានបោះបង់រួចហើយ', en: 'This KHQR was already cancelled.' };
    case 'already_paid':
      return { km: 'KHQR នេះបានបង់រួចហើយ', en: 'This KHQR is already paid.' };
    case 'no_shift':
      return { km: 'សូមបើកវេនមុនពេលលក់', en: 'Open a shift before selling.' };
    case 'shift_open':
      return { km: 'ម៉ាស៊ីននេះមានវេនបើករួចហើយ', en: 'This register already has an open shift.' };
    case 'shift_closed':
      return { km: 'វេននេះបានបិទរួចហើយ', en: 'This shift is already closed.' };
    case 'note_needed':
      return { km: 'ចំនួនមិនត្រូវគ្នា។ សូមសរសេរពីអ្វីដែលបានកើតឡើង', en: 'The count does not match. Please write what happened.' };
    case 'not_logged_in':
    case 'no_staff':
      return { km: 'សូមចូលម្តងទៀត', en: 'Please sign in again.' };
    default:
      return { km: 'មានបញ្ហា សូមព្យាយាមម្តងទៀត', en: 'Something went wrong. Please try again.' };
  }
}

/** A problem message: icon and words, never color alone. Not red: red is only for "Not paid". */
export function ErrorMessage({ error }: { error: unknown }) {
  if (!error) return null;
  const t = errorText(error);
  return (
    <p className="message message-error" role="alert">
      <span className="icon" aria-hidden="true">
        !
      </span>
      <Bilingual km={t.km} en={t.en} />
    </p>
  );
}

export function InfoMessage({ k }: { k: TextKey }) {
  return (
    <p className="message message-info" role="status">
      <span className="icon" aria-hidden="true">
        ✓
      </span>
      <T k={k} />
    </p>
  );
}
