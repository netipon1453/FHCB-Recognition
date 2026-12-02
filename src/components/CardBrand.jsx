// หน้าที่ของไฟล์นี้ แสดงประเภทบัตรตามข้อมูลที่ตรวจได้จากหมายเลขบัตร
import { CARD_BRAND_NAMES } from "../lib/cardBrand";

const LOGOS = {
  visa: (
    <>
      <rect width="48" height="30" rx="4" fill="#1a1f71" />
      <text
        x="24"
        y="21"
        textAnchor="middle"
        fontFamily="Arial, sans-serif"
        fontSize="15"
        fontWeight="800"
        fontStyle="italic"
        fill="#fff"
      >
        VISA
      </text>
    </>
  ),
  mastercard: (
    <>
      <rect width="48" height="30" rx="4" fill="#fff" stroke="#d5d5d5" />
      <circle cx="19" cy="15" r="10" fill="#eb001b" />
      <circle cx="29" cy="15" r="10" fill="#f79e1b" />
      <path d="M24 6.34A10 10 0 0 1 24 23.66A10 10 0 0 1 24 6.34Z" fill="#ff5f00" />
    </>
  ),
  amex: (
    <>
      <rect width="48" height="30" rx="4" fill="#2e77bc" />
      <text x="24" y="19" textAnchor="middle" fontFamily="Arial, sans-serif" fontSize="10" fontWeight="800" fill="#fff">
        AMEX
      </text>
    </>
  ),
  jcb: (
    <>
      <rect width="48" height="30" rx="4" fill="#fff" stroke="#d5d5d5" />
      <rect x="9" y="6" width="9" height="18" rx="3" fill="#0e4c96" />
      <rect x="19.5" y="6" width="9" height="18" rx="3" fill="#c8102e" />
      <rect x="30" y="6" width="9" height="18" rx="3" fill="#00833e" />
      <text x="24" y="19" textAnchor="middle" fontFamily="Arial, sans-serif" fontSize="8" fontWeight="800" fill="#fff">
        JCB
      </text>
    </>
  ),
  unionpay: (
    <>
      <rect width="48" height="30" rx="4" fill="#fff" stroke="#d5d5d5" />
      <path d="M9 5h11l-4 20H5z" fill="#d71e28" />
      <path d="M19 5h11l-4 20H15z" fill="#014c8f" />
      <path d="M29 5h10l-4 20H25z" fill="#00836c" />
    </>
  ),
  discover: (
    <>
      <rect width="48" height="30" rx="4" fill="#fff" stroke="#d5d5d5" />
      <text x="4" y="18" fontFamily="Arial, sans-serif" fontSize="7" fontWeight="800" fill="#222">
        DISCOVER
      </text>
      <circle cx="39" cy="22" r="4" fill="#f58220" />
    </>
  ),
};

export default function CardBrand({ brand, height = 26 }) {
  if (!LOGOS[brand]) return null;
  return (
    <svg viewBox="0 0 48 30" height={height} width={(height * 48) / 30} role="img" aria-label={CARD_BRAND_NAMES[brand]}>
      <title>{CARD_BRAND_NAMES[brand]}</title>
      {LOGOS[brand]}
    </svg>
  );
}
