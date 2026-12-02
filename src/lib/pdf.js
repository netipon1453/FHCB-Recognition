// หน้าที่ของไฟล์นี้ ช่วยแปลงเอกสารที่แสดงบนหน้าเว็บเป็นไฟล์ PDF
// Turns one of the self-contained HTML documents (appointment letter, certificate, report) into a PDF file that is saved
// straight away. The document is drawn in a hidden A4-wide frame, photographed page by page and put into an A4 PDF, so the PDF
// looks exactly like the document on screen. The text in it is a picture (it cannot be selected); for a PDF with selectable text
// use the browser's Print and choose "Save as PDF" on the page that shows the document.

const PAGE_WIDTH = 794; // A4 at 96 dpi
const PAGE_HEIGHT = 1123;

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

async function waitForImages(doc) {
  await Promise.all(
    [...doc.images].map(image =>
      image.complete ? Promise.resolve() : new Promise(resolve => ((image.onload = resolve), (image.onerror = resolve))),
    ),
  );
}

// Builds the PDF and returns it as a Blob.
export async function htmlToPdfBlob(html, { paginate } = {}) {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import("html2canvas"), import("jspdf")]);

  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = `position:fixed;left:-${PAGE_WIDTH + 200}px;top:0;width:${PAGE_WIDTH}px;height:${PAGE_HEIGHT}px;border:0;opacity:0;pointer-events:none`;
  document.body.appendChild(frame);

  try {
    await new Promise(resolve => {
      frame.onload = resolve;
      frame.srcdoc = html;
    });
    const doc = frame.contentDocument;
    await Promise.all([doc.fonts?.ready, waitForImages(doc)]);
    // the document may shrink its text to fit one page (see the certificate), which takes a moment
    await pause(600);

    // the page as it is printed: no margin around the sheet, no shadow
    const style = doc.createElement("style");
    style.textContent = ".sheet { margin: 0 !important; box-shadow: none !important; } body { background: #fff !important; }";
    doc.head.appendChild(style);

    const sheets = paginate?.(doc, PAGE_HEIGHT) ?? [doc.querySelector(".sheet") ?? doc.body];
    const pdf = new jsPDF({ unit: "pt", format: "a4", orientation: "portrait" });
    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    // how many canvas pixels make one PDF page
    let first = true;
    for (const sheet of sheets) {
      const canvas = await html2canvas(sheet, { scale: 2, backgroundColor: "#ffffff", useCORS: true, windowWidth: PAGE_WIDTH });
      const sliceHeight = Math.floor((canvas.width * pageHeight) / pageWidth);
      for (let offset = 0; offset < canvas.height - 2; offset += sliceHeight) {
        const height = Math.min(sliceHeight, canvas.height - offset);
        const slice = document.createElement("canvas");
        slice.width = canvas.width;
        slice.height = height;
        const context = slice.getContext("2d");
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, slice.width, slice.height);
        context.drawImage(canvas, 0, offset, canvas.width, height, 0, 0, slice.width, height);
        if (!first) pdf.addPage();
        pdf.addImage(slice.toDataURL("image/jpeg", 0.95), "JPEG", 0, 0, pageWidth, (height * pageWidth) / canvas.width);
        first = false;
      }
    }
    return pdf.output("blob");
  } finally {
    frame.remove();
  }
}

// Builds the PDF and saves it as a file.
export async function saveHtmlAsPdf(html, filename, options) {
  const blob = await htmlToPdfBlob(html, options);
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
