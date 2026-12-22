import { jsPDF } from "jspdf";
import { autoTable } from "jspdf-autotable";

type Block =
  | { type: "table"; headers: string[]; rows: string[][]; title?: string }
  | { type: "paragraph"; text: string }
  | { type: "spacer"; height_mm: number }
  | { type: "image"; src: { data: string }; caption: string };
type Section = { title: string; content: Block[] };

// De ingebouwde PDF-lettertypen gebruiken WinAnsi.
function printable(text: string) {
  return String(text).replace(/<\/?b>/g, "").replace(/θ/g, "T").replace(/λ/g, "Lambda")
    .replace(/Δ/g, "Delta ").replace(/≥/g, ">=").replace(/≤/g, "<=")
    .replace(/✔/g, "OK").replace(/✘/g, "X").replace(/✓/g, "OK").replace(/✗/g, "X");
}

/** Alleen voor de secties die buildRcReportData produceert. Geen externe PDF-dienst nodig. */
export function createRcPdf(report: Record<string, unknown>): Blob {
  const doc = new jsPDF({ compress: true });
  const teal = "#086660";
  let y = 24;
  function fit(height: number) {
    if (y + height > 277) {
      doc.addPage();
      y = 24;
    }
  }
  function text(str: string, size: number, bold = false) {
    doc.setFont("helvetica", bold ? "bold" : "normal").setFontSize(size);
    const lines: string[] = doc.splitTextToSize(printable(str), 178);
    const height = size * 0.43;
    for (const line of lines) {
      fit(height);
      doc.setTextColor(bold ? teal : "#243543").text(line, 16, y + height * 0.75);
      y += height;
    }
    y += 2;
  }
  text("Constructieanalyse", 21, true);
  text(String(report.project), 11);
  for (const section of report.sections as Section[]) {
    if (section.title.startsWith("Dampspanningsanalyse") || section.title.startsWith("Jaarlijkse vochtbalans")) {
      doc.addPage();
      y = 24;
    }
    fit(38);
    text(section.title, 14, true);
    for (const block of section.content) {
      switch (block.type) {
        case "table":
          fit(25);
          if (block.title) text(block.title, 10, true);
          autoTable(doc, {
            startY: y, margin: { left: 16, right: 16, top: 24, bottom: 20 },
            head: [block.headers.map(printable)],
            body: block.rows.map(row => row.map(printable)),
            styles: { fontSize: 9, cellPadding: 1.3 },
            headStyles: { fillColor: teal },
            alternateRowStyles: { fillColor: "#edf5f4" },
            rowPageBreak: "avoid",
          });
          y = (doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 4;
          break;
        case "paragraph":
          text(block.text, 10);
          break;
        case "spacer":
          y += block.height_mm / 2;
          break;
        case "image": {
          const image = "data:image/png;base64," + block.src.data;
          const props = doc.getImageProperties(image);
          const width = Math.min(170, 88 * props.width / props.height);
          const height = width * props.height / props.width;
          fit(height + 10);
          doc.addImage(image, "PNG", (210 - width) / 2, y, width, height);
          y += height + 1;
          text(block.caption, 9);
          break;
        }
      }
    }
    y += 2;
  }
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setDrawColor(teal).line(16, 17, 194, 17);
    doc.setTextColor(teal).setFont("helvetica", "bold").setFontSize(10);
    doc.text("Open Heatloss Studio", 16, 13);
    doc.text("CONCEPT    " + report.date, 194, 13, { align: "right" });
    doc.setFont("helvetica", "normal").setFontSize(9);
    doc.text("Rc-waarde   /   Glaser   /   Jaarlijkse vochtbalans", 16, 287);
    doc.text(i + " / " + pages, 194, 287, { align: "right" });
  }
  return doc.output("blob");
}
