// Експорт звітів: Excel (ExcelJS) та PDF (jsPDF + autoTable, шрифт з кирилицею)
import { fmtDate, fmtNum, fmtInt, downloadBlob, fileStamp, periodLabel } from "./utils.js";

function totals(records) {
  const t = { batches: records.length, quantity: 0, before: 0, after: 0, gain: 0 };
  for (const r of records) {
    t.quantity += Number(r.quantity) || 0;
    t.before += Number(r.weight_before) || 0;
    t.after += Number(r.weight_after) || 0;
    t.gain += Number(r.weight_gain) || 0;
  }
  // уникаємо накопичення похибок плаваючої крапки
  for (const k of ["before", "after", "gain"]) t[k] = Math.round(t[k] * 1000) / 1000;
  return t;
}

function metaLine(meta) {
  const parts = [`Період: ${periodLabel(meta.from, meta.to)}`];
  if (meta.q) parts.push(`Пошук: «${meta.q}»`);
  return parts.join("  ·  ");
}

/* ===================== EXCEL ===================== */
export async function exportXlsx(records, meta = {}) {
  if (!window.ExcelJS) throw new Error("Бібліотеку Excel не завантажено. Перевірте інтернет-зʼєднання");
  const wb = new window.ExcelJS.Workbook();
  wb.creator = "SELM AGRO";
  wb.created = new Date();

  const ws = wb.addWorksheet("Наплавка", { views: [{ state: "frozen", ySplit: 4 }] });
  const headers = ["Дата", "Найменування деталі", "Кількість, шт", "Вага до наплавки, кг", "Вага після наплавки, кг", "Приріст ваги, кг", "Примітка"];
  const widths = headers.map((h) => h.length + 4);

  ws.mergeCells("A1:G1");
  ws.getCell("A1").value = "SELM AGRO — Звіт про роботи з наплавки";
  ws.getCell("A1").font = { bold: true, size: 16, color: { argb: "FFFF7A1A" } };
  ws.mergeCells("A2:G2");
  ws.getCell("A2").value = metaLine(meta);
  ws.getCell("A2").font = { color: { argb: "FF555555" } };
  ws.getCell("A3").value = `Сформовано: ${new Date().toLocaleString("uk-UA")}`;
  ws.getCell("A3").font = { size: 9, color: { argb: "FF888888" } };

  const hr = ws.getRow(4);
  hr.values = headers;
  hr.height = 32;
  hr.eachCell((c) => {
    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1B1B1E" } };
    c.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    c.border = { bottom: { style: "medium", color: { argb: "FFFF7A1A" } } };
  });

  const NOTE_W = 50;
  records.forEach((r, i) => {
    const [y, m, d] = String(r.work_date).split("-").map(Number);
    const name = r.parts?.name ?? "";
    const note = r.note ?? "";
    const row = ws.addRow([
      new Date(Date.UTC(y, m - 1, d)), name, Number(r.quantity),
      Number(r.weight_before), Number(r.weight_after), Number(r.weight_gain), note,
    ]);
    row.getCell(1).numFmt = "dd.mm.yyyy";
    row.getCell(3).numFmt = "#,##0";
    [4, 5, 6].forEach((c) => (row.getCell(c).numFmt = "#,##0.000"));
    row.eachCell((c) => {
      c.alignment = { vertical: "top", wrapText: true, horizontal: c.col >= 3 && c.col <= 6 ? "right" : "left" };
      c.border = { bottom: { style: "thin", color: { argb: "FFDDDDDD" } } };
      if (i % 2) c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF6F6F7" } };
    });
    row.getCell(1).alignment = { vertical: "top", horizontal: "center" };
    row.getCell(6).font = { bold: true, color: { argb: "FF1E9A4B" } };

    widths[0] = Math.max(widths[0], 12);
    widths[1] = Math.max(widths[1], Math.min(String(name).length + 2, 45));
    widths[2] = Math.max(widths[2], String(r.quantity).length + 4);
    widths[3] = Math.max(widths[3], fmtNum(r.weight_before).length + 4);
    widths[4] = Math.max(widths[4], fmtNum(r.weight_after).length + 4);
    widths[5] = Math.max(widths[5], fmtNum(r.weight_gain).length + 4);
    widths[6] = Math.max(widths[6], Math.min(String(note).length + 2, NOTE_W));

    // висота рядка за кількістю переносів — щоб текст не обрізався
    const lines = Math.max(
      Math.ceil(String(name).length / Math.max(widths[1], 18)),
      note ? String(note).split("\n").reduce((s, ln) => s + Math.max(1, Math.ceil(ln.length / NOTE_W)), 0) : 1, 1);
    if (lines > 1) row.height = Math.min(15 * lines + 3, 400);
  });

  // підсумки
  const first = 5, last = 4 + records.length;
  const tr = ws.addRow([
    "ПІДСУМОК", "", records.length ? { formula: `SUM(C${first}:C${last})` } : 0,
    records.length ? { formula: `SUM(D${first}:D${last})` } : 0,
    records.length ? { formula: `SUM(E${first}:E${last})` } : 0,
    records.length ? { formula: `SUM(F${first}:F${last})` } : 0, "",
  ]);
  tr.height = 26;
  tr.eachCell({ includeEmpty: true }, (c) => {
    c.font = { bold: true };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFE7D1" } };
    c.border = { top: { style: "medium", color: { argb: "FFFF7A1A" } } };
    c.alignment = { vertical: "middle", horizontal: c.col >= 3 && c.col <= 6 ? "right" : "left" };
  });
  tr.getCell(3).numFmt = "#,##0";
  [4, 5, 6].forEach((c) => (tr.getCell(c).numFmt = "#,##0.000"));

  widths.forEach((w, i) => (ws.getColumn(i + 1).width = Math.min(Math.max(w, 12), i === 6 ? NOTE_W : 48)));
  if (records.length) ws.autoFilter = { from: "A4", to: `G${last}` };
  ws.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 };

  // аркуш «Підсумки»
  const t = totals(records);
  const s = wb.addWorksheet("Підсумки");
  s.columns = [{ width: 42 }, { width: 22 }];
  s.addRow(["SELM AGRO — Підсумки"]).font = { bold: true, size: 14, color: { argb: "FFFF7A1A" } };
  s.addRow([metaLine(meta)]);
  s.addRow([]);
  const data = [
    ["Кількість виконаних партій", t.batches, "#,##0"],
    ["Загальна кількість деталей, шт", t.quantity, "#,##0"],
    ["Загальна вага до наплавки, кг", t.before, "#,##0.000"],
    ["Загальна вага після наплавки, кг", t.after, "#,##0.000"],
    ["Загальний приріст ваги, кг", t.gain, "#,##0.000"],
  ];
  data.forEach(([k, v, f]) => {
    const r = s.addRow([k, v]);
    r.getCell(2).numFmt = f; r.getCell(2).font = { bold: true }; r.getCell(2).alignment = { horizontal: "right" };
    r.eachCell((c) => (c.border = { bottom: { style: "thin", color: { argb: "FFDDDDDD" } } }));
  });

  const buf = await wb.xlsx.writeBuffer();
  downloadBlob(
    new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
    `SELM-AGRO_naplavka_${fileStamp()}.xlsx`);
}

/* ===================== PDF ===================== */
let fontCache = null;
async function loadFonts() {
  if (fontCache) return fontCache;
  const toB64 = (buf) => {
    const bytes = new Uint8Array(buf);
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  };
  const [reg, bold] = await Promise.all(["DejaVuSans.ttf", "DejaVuSans-Bold.ttf"].map(async (f) => {
    const r = await fetch(`assets/fonts/${f}`);
    if (!r.ok) throw new Error("Не знайдено шрифт для PDF (assets/fonts)");
    return toB64(await r.arrayBuffer());
  }));
  fontCache = { reg, bold };
  return fontCache;
}

async function loadLogo() {
  try {
    const img = new Image();
    img.src = "assets/logo.png";
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    c.getContext("2d").drawImage(img, 0, 0);
    return { data: c.toDataURL("image/png"), w: img.naturalWidth, h: img.naturalHeight };
  } catch { return null; }
}

export async function exportPdf(records, meta = {}) {
  const jsPDFCtor = window.jspdf?.jsPDF;
  if (!jsPDFCtor) throw new Error("Бібліотеку PDF не завантажено. Перевірте інтернет-зʼєднання");
  const fonts = await loadFonts();
  const logo = await loadLogo();

  const doc = new jsPDFCtor({ orientation: "landscape", unit: "mm", format: "a4" });
  doc.addFileToVFS("DejaVuSans.ttf", fonts.reg);
  doc.addFont("DejaVuSans.ttf", "DejaVu", "normal");
  doc.addFileToVFS("DejaVuSans-Bold.ttf", fonts.bold);
  doc.addFont("DejaVuSans-Bold.ttf", "DejaVu", "bold");
  doc.setFont("DejaVu", "normal");

  const W = doc.internal.pageSize.getWidth();
  const t = totals(records);

  // шапка (пропорції логотипу зберігаються)
  doc.setFillColor(11, 11, 12);
  doc.rect(0, 0, W, 26, "F");
  if (logo) {
    const h = 16, w = (logo.w / logo.h) * h;
    doc.addImage(logo.data, "PNG", 12, 5, Math.min(w, 70), w > 70 ? (logo.h / logo.w) * 70 : h);
  } else {
    doc.setFont("DejaVu", "bold"); doc.setFontSize(20); doc.setTextColor(255, 122, 26);
    doc.text("SELM AGRO", 12, 16);
  }
  doc.setFont("DejaVu", "bold"); doc.setFontSize(14); doc.setTextColor(255, 255, 255);
  doc.text("Звіт про роботи з наплавки", W - 12, 12, { align: "right" });
  doc.setFont("DejaVu", "normal"); doc.setFontSize(9); doc.setTextColor(200, 200, 205);
  doc.text(metaLine(meta), W - 12, 18, { align: "right" });
  doc.text(`Сформовано: ${new Date().toLocaleString("uk-UA")}`, W - 12, 22.5, { align: "right" });

  // основні показники
  doc.autoTable({
    startY: 31,
    theme: "grid",
    styles: { font: "DejaVu", fontSize: 9, cellPadding: 2.5, lineColor: [210, 210, 214], lineWidth: 0.2, halign: "center" },
    head: [["Партій", "Деталей, шт", "Вага до наплавки", "Вага після наплавки", "Приріст ваги"]],
    body: [[fmtInt(t.batches), fmtInt(t.quantity), `${fmtNum(t.before)} кг`, `${fmtNum(t.after)} кг`, `${fmtNum(t.gain)} кг`]],
    headStyles: { fillColor: [27, 27, 30], textColor: 255, fontStyle: "bold" },
    bodyStyles: { fontStyle: "bold", fontSize: 11 },
    margin: { left: 12, right: 12 },
  });

  // таблиця записів
  doc.autoTable({
    startY: doc.lastAutoTable.finalY + 6,
    theme: "striped",
    styles: { font: "DejaVu", fontSize: 8.5, cellPadding: 2, overflow: "linebreak", valign: "top", textColor: 30 },
    headStyles: { fillColor: [255, 122, 26], textColor: [17, 17, 17], fontStyle: "bold", halign: "center" },
    footStyles: { fillColor: [255, 231, 209], textColor: 20, fontStyle: "bold" },
    alternateRowStyles: { fillColor: [246, 246, 247] },
    head: [["Дата", "Найменування деталі", "К-сть", "Вага до, кг", "Вага після, кг", "Приріст, кг", "Примітка"]],
    body: records.map((r) => [
      fmtDate(r.work_date), r.parts?.name ?? "", fmtInt(r.quantity),
      fmtNum(r.weight_before), fmtNum(r.weight_after), fmtNum(r.weight_gain), r.note ?? "",
    ]),
    foot: [["ПІДСУМОК", "", fmtInt(t.quantity), fmtNum(t.before), fmtNum(t.after), fmtNum(t.gain), `Партій: ${fmtInt(t.batches)}`]],
    showFoot: "lastPage",
    columnStyles: {
      0: { cellWidth: 24, halign: "center" }, 1: { cellWidth: 62 },
      2: { cellWidth: 16, halign: "right" }, 3: { cellWidth: 28, halign: "right" },
      4: { cellWidth: 30, halign: "right" }, 5: { cellWidth: 26, halign: "right" },
      6: { cellWidth: "auto" },
    },
    margin: { left: 12, right: 12, bottom: 14 },
    didDrawPage: () => {
      const H = doc.internal.pageSize.getHeight();
      doc.setFont("DejaVu", "normal"); doc.setFontSize(8); doc.setTextColor(130);
      doc.text("SELM AGRO", 12, H - 6);
      doc.text(`Сторінка ${doc.internal.getCurrentPageInfo().pageNumber}`, W - 12, H - 6, { align: "right" });
    },
  });

  if (!records.length) {
    doc.setFont("DejaVu", "normal"); doc.setFontSize(10); doc.setTextColor(120);
    doc.text("За вибраними фільтрами записів немає.", 12, doc.lastAutoTable.finalY + 10);
  }

  doc.save(`SELM-AGRO_naplavka_${fileStamp()}.pdf`);
}
