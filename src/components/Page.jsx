// หน้าที่ของไฟล์นี้ ประกอบโครงหน้าที่ใช้ร่วมกันและกำหนด class ให้ CSS ของหน้านั้น
import Header from "./Header/Header";

export default function Page({ name, ownStyles = false, children }) {
  return (
    <div className={`page page-${name}`}>
      <Header ownStyles={ownStyles} />
      <div className="page-scroll">{children}</div>
    </div>
  );
}
