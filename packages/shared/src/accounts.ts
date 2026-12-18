/** Rules for accounts, staff and PINs, used by both the server and the screens. */

export type Role = 'owner' | 'cashier';
export const ROLES: readonly Role[] = ['owner', 'cashier'];

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 200;
export const MAX_NAME_LENGTH = 80;

/** FR-03: a PIN is 4 to 6 digits. */
export function isValidPin(pin: string): boolean {
  return /^\d{4,6}$/.test(pin);
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  const e = normalizeEmail(email);
  return e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
}

export function isValidPassword(password: string): boolean {
  return password.length >= MIN_PASSWORD_LENGTH && password.length <= MAX_PASSWORD_LENGTH;
}

export function cleanName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

export function isValidName(name: string): boolean {
  const n = cleanName(name);
  return n.length >= 1 && n.length <= MAX_NAME_LENGTH;
}

/** Error codes the server sends. The screens turn them into Khmer and English text. */
export type ApiErrorCode =
  | 'invalid_input'
  | 'email_taken'
  | 'not_verified'
  | 'wrong_login'
  | 'wrong_code'
  | 'code_expired'
  | 'too_soon'
  | 'not_logged_in'
  | 'no_staff'
  | 'owner_only'
  | 'not_found'
  | 'wrong_pin'
  | 'pin_locked'
  | 'last_owner'
  | 'currency_locked'
  | 'bad_photo'
  | 'photo_too_big'
  | 'menu_changed'
  | 'discount_over_limit'
  | 'not_enough_cash'
  | 'number_taken'
  | 'empty_sale'
  | 'no_register'
  | 'already_voided'
  | 'has_refunds'
  | 'too_much_refund'
  | 'staff_changed'
  | 'khqr_not_set_up'
  | 'khqr_closed'
  | 'already_paid'
  | 'no_shift'
  | 'shift_open'
  | 'shift_closed'
  | 'note_needed'
  // These two come from the register itself, not the server.
  | 'sales_waiting'
  | 'offline_pin_unknown';

export interface ApiErrorBody {
  error: ApiErrorCode;
  /** For wrong_pin: tries left before the lock. */
  attemptsLeft?: number;
  /** For pin_locked and too_soon: seconds to wait. */
  retryAfterSeconds?: number;
  /** For number_taken: the number to use instead. */
  nextNumber?: number;
}

/** A staff member's scrambled PIN, kept on a logged-in register so PINs can be checked offline (NFR-04). */
export interface OfflinePin {
  staffId: string;
  pinHash: string;
}

export interface StaffMember {
  id: string;
  name: string;
  role: Role;
  active: boolean;
}

export interface RegisterState {
  shop: {
    id: string;
    name: string;
    currency: 'USD' | 'KHR';
    khrPerUsd: number;
    vat: 'off' | 'included10';
    cashierMaxDiscountPercent: number;
    tin: string;
    receiptEnglish: boolean;
  };
  /** This device as a register: its code and its next receipt number. */
  register: { code: string; nextNumber: number };
  /** Active staff, for the PIN pad. */
  staff: Pick<StaffMember, 'id' | 'name' | 'role'>[];
  currentStaff: Pick<StaffMember, 'id' | 'name' | 'role'> | null;
}
