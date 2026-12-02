// หน้าที่ของไฟล์นี้ แสดงข้อมูลเกี่ยวกับหน่วยงานและระบบรับรอง
import { Link } from "react-router-dom";
import Page from "../../components/Page";
import "./About.css";

export default function About() {
  return (
    <Page name="about">
      <div className="form-container">
        <h2>About Us</h2>
        <p>Welcome to the Central Islamic Council of Thailand (CICOT).</p>
        <p>
          CICOT is the leading authority responsible for halal certification in Thailand. We work closely with
          businesses, government agencies, and international partners to ensure that halal standards are met across
          various industries.
        </p>
        <p>
          Our mission is to promote and regulate halal certification in Thailand, ensuring that products and services
          meet the highest standards of quality and compliance of Thai Agricultural Standards: Halal Food (TAS
          8400-2025). We are committed to supporting businesses in their halal certification journey and providing
          consumers with confidence in the products they choose. And also, we are dedicated to promoting and regulating
          halal certification in Thailand.
        </p>
        <h3> Purposes</h3>
        <ul>
          <li>
            To regulate and standardize halal products and services imported to Thailand by certifying of Foreign Halal
            Certification Bodies (FHCBS)
          </li>
          <li>To assess the compliance of FHCBs with the required standards.</li>
          <li>To apply TAS 8400-2025 for all halal products imported to Thailand.</li>
        </ul>
        <h3>How to Apply for FHCB Recognition</h3>
        <p>To apply for FHCB recognition, interested FHCBs must follow the application process as shown below:</p>
        <ul>
          <li>Register to obtain an account for submission</li>
          <li>
            Complete the application form and submit the required documents. Please follow the application forms on our
            website step by step.
          </li>
          <li>Pay the application fee</li>
          <li>Verify the payment. If the payment is successful, your application will be processed.</li>
          <li>Then, your application will be reviewed by our team in detail</li>
          <li>Undergo the assessment process</li>
          <li>Receive the final decision on recognition status</li>
          <li>
            Your FHCB will be recognized if it meets all the requirements. And also, your FHCB name will be announced in
            our official website.
          </li>
          <li>Recognition certificates will be issued upon successful recognition.</li>
        </ul>
        <h3>Pivotal Notes</h3>
        <ul>
          <li>
            FHCB recognition is valid for 3 years. After that, FHCBs must apply for renewal to maintain their
            recognition status.
          </li>
          <li>
            FHCBs are required to comply with all relevant regulations and standards to maintain their recognition
            status.
          </li>
          <li>
            In case of FHCBs certifying any product in Thailand, their recognition of CICOT will be revoked
            automatically.
          </li>
          <li>
            CICOT recognition bases on the country-based criteria. It means that FHCBs must certify halal products
            within their registered country. If FHCBs would like to certify halal products in other countries outside
            their original country, they must apply for the different country (each country).
          </li>
          <li>
            Halal certificates issued by recognized FHCBs must be addressed that halal products are certified under TAS
            8400-2025, the requirements of CICOT, and the certified scope.
          </li>
          <li>
            Halal certificates must be issued by the registered and recognised country/branch (signed by the authorized
            representative of the FHCB's branch)
          </li>
        </ul>
      </div>

      <div className="back-home-wrap">
        <Link to="/" className="back-home-btn">
          &larr; Back to Home
        </Link>
      </div>
    </Page>
  );
}
