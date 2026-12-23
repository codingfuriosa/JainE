// The executive's invoice (1 Dec 2026, Ayush: "an Invoice ... which looks professional and in the PDF the documents the Executive has
// provided are also attached after the Invoice"; redesigned the same day - "very bad"): a classic boxed invoice ISSUED BY THE EXECUTIVE
// to The Jain Group - issuer at the top, invoice details, Bill To and the booking side by side, a ruled particulars table with the total
// and the amount in words, bank details and the signature box, then the PAN, Aadhaar and cheque on their own pages.
// The invoice number is PROVISIONAL (the claim's EIC-... number) until Ayush confirms the format.
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "https://esm.sh/pdf-lib@1.17.1";

export type InvItem = { invoice_no: string; stage: string; project: string; unit_type?: string; flat: string; block?: string; booking_date: string; client_name: string; amount: number | null; amount_note?: string; cp_name?: string };
export type InvClaim = { ref: string; submitted_at: string; exec_name: string; company?: string; address: string; phone: string; email: string; pan: string; bank_name: string; account_no: string; ifsc: string };
export type InvDoc = { label: string; bytes: Uint8Array };

export const STAGE: Record<string, string> = { first50: "1st 50% of incentive", second50: "2nd (balance) 50% of incentive", full: "Full 100% of incentive" };
const SHORT: Record<string, string> = { first50: "1st 50%", second50: "2nd 50%", full: "Full 100%" };
const W = 595.28, H = 841.89, M = 40;
const INK = rgb(0.11, 0.13, 0.17), SL = rgb(0.38, 0.41, 0.46), GRID = rgb(0.72, 0.74, 0.77), FILL = rgb(0.95, 0.96, 0.97);
const clean = (t: unknown) => String(t ?? "").replace(/[–—]/g, "-").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/₹/g, "Rs.").replace(/[^\x20-\x7e\xa0-\xff]/g, "");
const money = (n: number) => Math.round(n).toLocaleString("en-IN") + ".00";
const dmy = (iso: string) => { const d = new Date(iso.length <= 10 ? iso + "T00:00:00+05:30" : iso); return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }); };

// Indian numbering: "Twelve Thousand Five Hundred Rupees Only"
export function words(n: number): string {
  n = Math.round(n); if (!n) return "Rupees Zero Only";
  const a = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
  const t = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
  const two = (x: number) => x < 20 ? a[x] : t[Math.floor(x / 10)] + (x % 10 ? " " + a[x % 10] : "");
  const three = (x: number) => (x >= 100 ? a[Math.floor(x / 100)] + " Hundred" + (x % 100 ? " " : "") : "") + (x % 100 ? two(x % 100) : "");
  const parts: string[] = [], cr = Math.floor(n / 1e7), lk = Math.floor(n / 1e5) % 100, th = Math.floor(n / 1000) % 100, rest = n % 1000;
  if (cr) parts.push(two(cr) + " Crore"); if (lk) parts.push(two(lk) + " Lakh"); if (th) parts.push(two(th) + " Thousand"); if (rest) parts.push(three(rest));
  return "Rupees " + parts.join(" ") + " Only";
}
function wrap(t: string, f: PDFFont, s: number, w: number) { const out: string[] = []; let ln = "";
  for (const wd of clean(t).split(/\s+/).filter(Boolean)) { const x = ln ? ln + " " + wd : wd; if (f.widthOfTextAtSize(x, s) > w && ln) { out.push(ln); ln = wd; } else ln = x; }
  if (ln) out.push(ln); return out; }

export async function invoicePdf(c: InvClaim, items: InvItem[], docs: InvDoc[], _logo: Uint8Array | null): Promise<Uint8Array> {
  const pdf = await PDFDocument.create(); pdf.setTitle("Invoice " + c.ref + " - " + clean(c.exec_name));
  const reg = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const T = (pg: PDFPage, t: string, x: number, y: number, o: { s?: number; b?: boolean; c?: any; r?: boolean; m?: boolean } = {}) => {
    const f = o.b ? bold : reg, s = o.s || 9, v = clean(t), w = f.widthOfTextAtSize(v, s);
    pg.drawText(v, { x: o.r ? x - w : o.m ? x - w / 2 : x, y, size: s, font: f, color: o.c || INK }); };
  const box = (pg: PDFPage, x: number, y: number, w: number, h: number, fill?: any) => pg.drawRectangle({ x, y, width: w, height: h, borderColor: GRID, borderWidth: 0.7, ...(fill ? { color: fill } : {}) });
  const hl = (pg: PDFPage, x1: number, x2: number, y: number) => pg.drawLine({ start: { x: x1, y }, end: { x: x2, y }, thickness: 0.7, color: GRID });
  const vl = (pg: PDFPage, x: number, y1: number, y2: number) => pg.drawLine({ start: { x, y: y1 }, end: { x, y: y2 }, thickness: 0.7, color: GRID });
  const IW = W - 2 * M, half = IW / 2;

  for (const it of items) {
    const pg = pdf.addPage([W, H]); let y = H - M;
    // 1. title
    T(pg, "INVOICE", W / 2, y - 16, { s: 17, b: true, m: true }); y -= 30;
    // 2. issuer (the executive) | invoice details
    // 23 Dec 2026 (Ayush): the main name is the EXECUTIVE; the CP / company name is no longer shown
    const issuer = [c.exec_name, ...wrap(c.address, reg, 8.8, half - 20), "Phone: " + c.phone + "   Email: " + c.email, "PAN: " + c.pan];
    const hTop = Math.max(issuer.length * 12 + 28, 4 * 17 + 28);
    box(pg, M, y - hTop, IW, hTop); vl(pg, M + half, y, y - hTop);
    T(pg, "ISSUED BY", M + 10, y - 14, { s: 7.5, b: true, c: SL });
    issuer.forEach((l, i) => T(pg, l, M + 10, y - 30 - i * 12, { s: i === 0 ? 11 : 8.8, b: i === 0 }));
    const meta: [string, string][] = [["Invoice No.", it.invoice_no], ["Invoice Date", dmy(c.submitted_at)], ["Claim Reference", c.ref], ["Place of Supply", "West Bengal"]];
    meta.forEach((m, i) => { const yy = y - 14 - i * 17; if (i) hl(pg, M + half, M + IW, yy + 11);
      T(pg, m[0], M + half + 10, yy - 2, { s: 8.5, c: SL }); T(pg, m[1], M + IW - 10, yy - 2, { s: 9, b: true, r: true }); });
    y -= hTop;
    // 3. bill to | booking
    // 10 Dec 2026 (Ayush): the invoice is made out to DREAM GATEWAY HOTELS LIMITED (not The Jain Group); the "Kind attention: CP Sales Team" line is gone
    const billTo = ["DREAM GATEWAY HOTELS LIMITED", "44/2A, Hazra Road, Near Panditya More", "Kolkata 700 019, West Bengal"];
    // 23 Dec 2026 (Ayush): the CP's name stays on the executive invoice, as a plain small row in the booking box (not highlighted)
    const bk: [string, string, boolean?][] = [["Project", it.project], ["Unit", [it.block, it.flat].filter(Boolean).join("-") + (it.unit_type ? " (" + it.unit_type + ")" : "")], ["Client", it.client_name], ["Booking date", dmy(it.booking_date)]];
    const cpName = clean(it.cp_name || c.company || ""); if (cpName) bk.push(["Channel Partner", cpName, false]);
    const hMid = bk.length * 13 + 30;
    box(pg, M, y - hMid, IW, hMid); vl(pg, M + half, y, y - hMid);
    T(pg, "BILL TO", M + 10, y - 14, { s: 7.5, b: true, c: SL }); T(pg, "BOOKING", M + half + 10, y - 14, { s: 7.5, b: true, c: SL });
    billTo.forEach((l, i) => T(pg, l, M + 10, y - 30 - i * 13, { s: i === 0 ? 10 : 8.8, b: i === 0 }));
    bk.forEach((r, i) => { T(pg, r[0], M + half + 10, y - 30 - i * 13, { s: 8.5, c: SL }); const v = wrap(r[1], r[2] === false ? reg : bold, r[2] === false ? 8.3 : 8.8, half - 100)[0] || ""; T(pg, v, M + half + 88, y - 30 - i * 13, r[2] === false ? { s: 8.3, c: SL } : { s: 8.8, b: true }); });
    y -= hMid + 14;
    // 4. particulars
    const cx = [M, M + 40, M + IW - 170, M + IW - 90, M + IW];
    const desc = wrap("Incentive for facilitating the sale of Unit " + [it.block, it.flat].filter(Boolean).join("-") + (it.unit_type ? " (" + it.unit_type + ")" : "") + ", " + it.project + ", to " + it.client_name + ", booked on " + dmy(it.booking_date) + " - " + (STAGE[it.stage] || it.stage) + ".", reg, 9, cx[2] - cx[1] - 16);
    // 10 Dec 2026 (Ayush): every executive invoice shows BOTH the Full incentive and the 50% - this invoice is one of them (a 50% invoice
    // also names the Full incentive, a Full invoice also names the 50%). Full = 2 x 50%.
    const halfAmt = it.amount == null ? null : (it.stage === "full" ? it.amount / 2 : it.amount), fullAmt = it.amount == null ? null : (it.stage === "full" ? it.amount : it.amount * 2);
    const rowH = Math.max(1, desc.length) * 12 + 14, headH = 22, totH = 22, wordsH = 22, noteH = 22;
    const tTop = y, tBot = y - headH - rowH - totH - wordsH - noteH;
    box(pg, M, tBot, IW, tTop - tBot); pg.drawRectangle({ x: M, y: tTop - headH, width: IW, height: headH, color: FILL });
    hl(pg, M, M + IW, tTop - headH); hl(pg, M, M + IW, tTop - headH - rowH); hl(pg, M, M + IW, tTop - headH - rowH - totH);
    for (const x of [cx[1], cx[2], cx[3]]) vl(pg, x, tTop, tTop - headH - rowH - totH);
    [["S. No.", cx[0] + 8, false], ["Particulars", cx[1] + 8, false], ["Stage", cx[2] + 8, false], ["Amount (Rs.)", cx[4] - 8, true]].forEach((h: any) => T(pg, h[0], h[1], tTop - 14.5, { s: 8.5, b: true, r: h[2] }));
    const ry = tTop - headH - 14;
    T(pg, "1", cx[0] + 8, ry); desc.forEach((l, i) => T(pg, l, cx[1] + 8, ry - i * 12));
    T(pg, SHORT[it.stage] || it.stage, cx[2] + 8, ry); T(pg, it.amount != null ? money(it.amount) : "To be confirmed", cx[4] - 8, ry, { b: true, r: true });
    const ty = tTop - headH - rowH - 14.5;
    T(pg, "Total", cx[3] - 8, ty, { b: true, r: true }); T(pg, it.amount != null ? money(it.amount) : "-", cx[4] - 8, ty, { s: 10, b: true, r: true });
    hl(pg, M, M + IW, tBot + noteH);
    T(pg, "Amount in words: " + (it.amount != null ? words(it.amount) : "to be confirmed by the CP team"), M + 8, tBot + noteH + 8, { s: 8.8, b: true });
    T(pg, "Incentive for this booking:  Full 100% = " + (fullAmt != null ? "Rs. " + money(fullAmt) : "to be confirmed") + "   |   50% = " + (halfAmt != null ? "Rs. " + money(halfAmt) : "to be confirmed")
      + "   |   This invoice: " + (it.stage === "full" ? "Full 100%" : (SHORT[it.stage] || it.stage)), M + 8, tBot + 8, { s: 8.3, c: SL });
    y = tBot - 14;
    // 5. bank details | signature
    const hBot = 92;
    box(pg, M, y - hBot, IW, hBot); vl(pg, M + half, y, y - hBot);
    T(pg, "BANK DETAILS FOR PAYMENT", M + 10, y - 14, { s: 7.5, b: true, c: SL });
    [["Account holder", c.exec_name], ["Bank & branch", c.bank_name], ["Account no.", c.account_no], ["IFSC", c.ifsc]].forEach((r, i) => {
      T(pg, r[0], M + 10, y - 31 - i * 14, { s: 8.5, c: SL }); T(pg, wrap(r[1], bold, 8.8, half - 110)[0] || "", M + 100, y - 31 - i * 14, { s: 8.8, b: true }); });
    T(pg, "For " + c.exec_name, M + IW - 10, y - 16, { s: 9, b: true, r: true });
    T(pg, "Submitted electronically through JainE", M + IW - 10, y - 58, { s: 7.5, c: SL, r: true });
    T(pg, new Date(c.submitted_at).toLocaleString("en-GB", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) + " IST", M + IW - 10, y - 68, { s: 7.5, c: SL, r: true });
    hl(pg, M + half + 70, M + IW - 10, y - 76); T(pg, "Authorised signatory: " + c.exec_name, M + IW - 10, y - 86, { s: 8, r: true });
    y -= hBot + 16;
    // 6. declaration
    T(pg, "Declaration", M, y, { s: 8.5, b: true }); y -= 12;
    wrap("I declare that this invoice shows the actual amount of the service described, raised towards incentive earned as per the agreed terms, and that all particulars and the documents enclosed are true and correct.", reg, 8.3, IW)
      .forEach((l) => { T(pg, l, M, y, { s: 8.3, c: SL }); y -= 11; });
    y -= 4;
    T(pg, "Terms", M, y, { s: 8.5, b: true }); y -= 12;
    wrap("1. Payment within 7 days of receipt of a valid invoice, by bank transfer to the account above.  2. Where 50% of the incentive is claimed first, the balance 50% becomes payable once at least 20% of the consideration has been received from the client and the agreement for sale has been executed.  3. Income tax will be deducted at source as applicable.", reg, 8.3, IW)
      .forEach((l) => { T(pg, l, M, y, { s: 8.3, c: SL }); y -= 11; });
    // footer
    T(pg, "This is a computer-generated invoice; the invoice number is provisional. The executive's PAN, Aadhaar and cancelled cheque follow on the next pages.", W / 2, 30, { s: 7.2, c: SL, m: true });
  }
  // the executive's documents
  for (const d of docs) {
    const b = d.bytes, isPdf = b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46;
    if (isPdf) { try { const src = await PDFDocument.load(b, { ignoreEncryption: true }); const pages = await pdf.copyPages(src, src.getPageIndices()); pages.forEach((p) => pdf.addPage(p)); continue; } catch (_) { /* note page below */ } }
    const pg = pdf.addPage([W, H]); T(pg, "Annexure - " + d.label + " of " + c.exec_name, M, H - M - 10, { s: 11, b: true }); hl(pg, M, W - M, H - M - 18);
    let img: any = null;
    try { img = b[0] === 0x89 && b[1] === 0x50 ? await pdf.embedPng(b) : (b[0] === 0xff && b[1] === 0xd8 ? await pdf.embedJpg(b) : null); } catch (_) { img = null; }
    if (img) { const mw = W - 2 * M, mh = H - 2 * M - 50, s = Math.min(mw / img.width, mh / img.height, 1.5); pg.drawImage(img, { x: M + (mw - img.width * s) / 2, y: H - M - 36 - img.height * s, width: img.width * s, height: img.height * s }); }
    else T(pg, "This document is in a format that cannot be shown here; it is kept with the claim in JainE.", M, H - M - 46, { s: 10, c: SL });
  }
  // page numbers
  const ps = pdf.getPages(); ps.forEach((p, i) => { const t = "Page " + (i + 1) + " of " + ps.length; p.drawText(t, { x: W - M - reg.widthOfTextAtSize(t, 7.2), y: 18, size: 7.2, font: reg, color: SL }); });
  return await pdf.save();
}
