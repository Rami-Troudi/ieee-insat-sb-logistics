export function generateSecurePassword(length = 16): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const numbers = "23456789";
  const symbols = "!@#$%&*?";
  const all = upper + lower + numbers + symbols;

  const passwordChars = [
    upper[crypto.getRandomValues(new Uint32Array(1))[0] % upper.length],
    lower[crypto.getRandomValues(new Uint32Array(1))[0] % lower.length],
    numbers[crypto.getRandomValues(new Uint32Array(1))[0] % numbers.length],
    symbols[crypto.getRandomValues(new Uint32Array(1))[0] % symbols.length],
  ];

  const randomValues = new Uint32Array(length - 4);
  crypto.getRandomValues(randomValues);
  for (let i = 0; i < length - 4; i++) {
    passwordChars.push(all[randomValues[i] % all.length]);
  }

  for (let i = passwordChars.length - 1; i > 0; i--) {
    const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1);
    [passwordChars[i], passwordChars[j]] = [passwordChars[j], passwordChars[i]];
  }

  return passwordChars.join("");
}
