// หน้าที่ของไฟล์นี้ แสดงช่องทางติดต่อและข้อมูลสำหรับสอบถาม
import { Link } from "react-router-dom";
import Page from "../../components/Page";
import "./Contact.css";

export default function Contact() {
  return (
    <Page name="contact">
      <div className="form-container">
        <h2>Contact Us</h2>
        <p>
          Have questions about the FHCB Recognition System? We're here to help! Get in touch with us through any of the
          methods below.
        </p>

        <h3>📞 Contact Information</h3>
        <div className="contact-info">
          <div className="contact-item">
            <h4>📧 Email</h4>
            <p>
              <strong>General Inquiries:</strong>
            </p>
            <p>
              <a href="mailto:info@cicot.or.th">info@cicot.or.th</a>
            </p>
            <p>
              <strong>FHCB Recognition:</strong>
            </p>
            <p>
              <a href="mailto:fhcb@cicot.or.th">fhcb@cicot.or.th</a>
            </p>
          </div>

          <div className="contact-item">
            <h4>📱 Phone</h4>
            <p>
              <strong>Main Office:</strong>
            </p>
            <p>+66 (0) 2-XXX-XXXX</p>
            <p>
              <strong>Hours:</strong> Monday - Friday
            </p>
            <p>08:30 AM - 04:30 PM (Bangkok Time)</p>
          </div>

          <div className="contact-item">
            <h4>🏢 Office Address</h4>
            <p>The Central Islamic Council of Thailand (CICOT)</p>
            <p>Islamic Council Building</p>
            <p>Bangkok, Thailand</p>
            <p>
              ☞{" "}
              <a href="https://www.cicot.or.th/" target="_blank" rel="noreferrer">
                Visit CICOT Website
              </a>
            </p>
          </div>

          <div className="contact-item">
            <h4>🌐 Social Media</h4>
            <p>
              <strong>Website:</strong>
            </p>
            <p>
              <a href="https://www.cicot.or.th/" target="_blank" rel="noreferrer">
                www.cicot.or.th
              </a>
            </p>
            <p>
              <strong>Response Time:</strong>
            </p>
            <p>Within 2-3 business days</p>
          </div>
        </div>

        <h3>✉️ Send Us a Message</h3>
        <p>Fill out the form below and we'll get back to you as soon as possible.</p>

        <div className="contact-form">
          <form action="#" method="post">
            <div className="form-group">
              <label htmlFor="name">Full Name *</label>
              <input type="text" id="name" name="name" placeholder="Your full name" required />
            </div>

            <div className="form-group">
              <label htmlFor="email">Email Address *</label>
              <input type="email" id="email" name="email" placeholder="your.email@example.com" required />
            </div>

            <div className="form-group">
              <label htmlFor="organization">Organization Name *</label>
              <input type="text" id="organization" name="organization" placeholder="Your organization" required />
            </div>

            <div className="form-group">
              <label htmlFor="subject">Subject *</label>
              <select id="subject" name="subject" required defaultValue="">
                <option value="">-- Select a subject --</option>
                <option value="fhcb_application">FHCB Recognition Application</option>
                <option value="renewal">Renewal Process</option>
                <option value="documentation">Documentation Support</option>
                <option value="assessment">Assessment Information</option>
                <option value="general">General Inquiry</option>
                <option value="other">Other</option>
              </select>
            </div>

            <div className="form-group">
              <label htmlFor="phone">Phone Number</label>
              <input type="tel" id="phone" name="phone" placeholder="+66-XX-XXX-XXXX" />
            </div>

            <div className="form-group">
              <label htmlFor="message">Message *</label>
              <textarea
                id="message"
                name="message"
                placeholder="Please provide details about your inquiry..."
                required
              />
            </div>

            <button type="submit" className="submit-btn">
              Send Message
            </button>
          </form>
        </div>

        <h3>❓ Frequently Asked Questions</h3>
        <p>
          Before contacting us, you may find answers to common questions in our <Link to="/about">About Us</Link> page,
          which includes detailed information about the FHCB Recognition process and requirements.
        </p>

        <p>
          <strong>Typical Response Time:</strong> We aim to respond to all inquiries within 2-3 business days during
          office hours (Monday - Friday, 08:30 AM - 04:30 PM Bangkok Time).
        </p>
      </div>

      <div className="back-home-wrap">
        <Link to="/" className="back-home-btn">
          ← Back to Home
        </Link>
      </div>
    </Page>
  );
}
