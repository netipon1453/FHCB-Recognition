// หน้าที่ของไฟล์นี้ จับข้อผิดพลาดตอน React แสดงผลและแสดงทางเลือกให้ผู้ใช้กลับมาใช้งาน
import { Component } from "react";

// Last line of defence: a crash in any page shows a message and a way out instead of a blank screen.
export default class ErrorBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    console.error(error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div style={{ maxWidth: 520, margin: "15vh auto", padding: "0 20px", fontFamily: "Segoe UI, Arial, sans-serif", textAlign: "center" }}>
        <h1 style={{ fontSize: "1.3rem" }}>Something went wrong</h1>
        <p>
          The page could not be shown. Your saved answers are safe. Please reload the page, and contact the CICOT secretariat
          if it happens again.
        </p>
        <button type="button" onClick={() => window.location.reload()} style={{ padding: "10px 18px", fontSize: "1rem", cursor: "pointer" }}>
          Reload
        </button>{" "}
        <a href="/dashboard">Back to dashboard</a>
      </div>
    );
  }
}
