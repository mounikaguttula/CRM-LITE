/**
 * Validates password strength across registration, password reset, and invitation setup.
 * Requires at least 8 characters with at least one letter and one number or symbol.
 */
function validatePasswordStrength(password) {
  const pwd = String(password || '');
  if (pwd.length < 8) {
    const err = new Error('Password must be at least 8 characters long.');
    err.statusCode = 400;
    throw err;
  }
  const hasLetter = /[a-zA-Z]/.test(pwd);
  const hasNumberOrSymbol = /[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?`~]/.test(pwd);
  if (!hasLetter || !hasNumberOrSymbol) {
    const err = new Error('Password must include at least one letter and one number or special character.');
    err.statusCode = 400;
    throw err;
  }
}

module.exports = {
  validatePasswordStrength,
};
