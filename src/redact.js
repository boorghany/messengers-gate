// Masks one-time codes (login/verification/OTP, bank dynamic passwords) and card-like
// numbers before anything leaves the gate. Errs on the side of masking.
const CODE_WORDS = '(?:کد|رمز|code|otp|pin|password|passcode)';
const D = '[0-9۰-۹]';
export function redactSecrets(s) {
  return String(s)
    // "code ... 123456" (word first)
    .replace(new RegExp(`(${CODE_WORDS}[^\\n0-9۰-۹]{0,40}?)(${D}[0-9۰-۹ -]{2,10}${D})`, 'giu'), '$1[masked code]')
    // "G-123456 is your verification code" (number first)
    .replace(new RegExp(`(?<![0-9۰-۹])(?:G-)?${D}{4,8}(?![0-9۰-۹])(?=[^\\n]{0,40}?${CODE_WORDS})`, 'giu'), '[masked code]')
    .replace(/(?<![0-9۰-۹])(?:[0-9۰-۹]{4}[ -]?){3}[0-9۰-۹]{4}(?![0-9۰-۹])/gu, '[masked card number]');
}
