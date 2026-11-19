/**
 * Backend parol siyosati bilan bir xil: kamida 8 belgi, kamida bitta harf va bitta raqam.
 * Xato bo'lsa xabar, aks holda null qaytaradi.
 */
export function validatePassword(password: string): string | null {
  if (password.length < 8) return "Parol kamida 8 belgi bo'lishi kerak";
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return "Parolda kamida bitta harf va bitta raqam bo'lishi kerak";
  }
  return null;
}
