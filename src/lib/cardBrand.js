// หน้าที่ของไฟล์นี้ จำแนกเครือข่ายบัตรจากรูปแบบหมายเลขเพื่อใช้ในหน้าชำระเงิน
export function detectCardBrand(number) {
  const digits = number.replace(/\D/g, "");
  if (digits.length < 4) return null;

  const two = Number(digits.slice(0, 2));
  const four = Number(digits.slice(0, 4));

  if (digits[0] === "4") return "visa";
  if ((two >= 51 && two <= 55) || (four >= 2221 && four <= 2720)) return "mastercard";
  if (two === 34 || two === 37) return "amex";
  if (four >= 3528 && four <= 3589) return "jcb";
  if (two === 62) return "unionpay";
  if (digits.startsWith("6011") || two === 65 || (four >= 6440 && four <= 6499)) return "discover";
  return null;
}

export const CARD_BRAND_NAMES = {
  visa: "Visa",
  mastercard: "Mastercard",
  amex: "American Express",
  jcb: "JCB",
  unionpay: "UnionPay",
  discover: "Discover",
};
