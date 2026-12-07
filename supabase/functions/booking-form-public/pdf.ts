// THE SUBMITTED FORM AS A PDF (19 Nov 2026, Ayush: "along with Cost Sheet a Document showing what they have submitted - basically this page
// properly formatted in a PDF ... the Terms & Conditions, Declaration, Special Conditions in pages; one will not continue on the same page
// another ends"). Built here on the server from the answers that were saved (never from the customer's page), and attached to the thank-you
// email next to the cost sheet. A4, the Jain Group and project logos at the top, the answers in labelled sections, then the Terms, the
// Declaration and the Special Conditions each starting on a page of their own.
import { PDFDocument, StandardFonts, rgb, ParseSpeeds, type PDFFont, type PDFPage, type PDFImage } from "https://esm.sh/pdf-lib@1.17.1";
import { TERMS, DECL, SPECIAL } from "./terms.ts";

const A4: [number, number] = [595.28, 841.89];
const M = 48, W = A4[0] - 2 * M;
const RED = rgb(0.702, 0.09, 0.114), INK = rgb(0.067, 0.094, 0.153), GREY = rgb(0.42, 0.45, 0.5), LINE = rgb(0.9, 0.91, 0.92);

// The built-in fonts only know Western characters: the rupee sign, curly quotes and emoji are put into plain text first.
function plain(v: unknown): string {
  const M2: Record<string, string> = { "₹": "Rs. ", "‘": "'", "’": "'", "“": '"', "”": '"', "–": "-", "—": "-", "…": "...", "•": "-", "·": "-", "×": "x", " ": " " };
  return String(v ?? "").replace(/[₹‘’“”–—…•·× ]/g, (c) => M2[c] ?? "").replace(/<br\s*\/?>/gi, "\n")
    .replace(/[^\x0a\x20-\x7e\xa0-\xff]/g, "").replace(/[ \t]+/g, " ").trim();
}
const money = (v: unknown) => { const n = Number(String(v ?? "").replace(/[^\d.]/g, "")); return n ? "Rs. " + n.toLocaleString("en-IN") : ""; };
const dmy = (s: unknown) => { const t = String(s || ""); if (!/^\d{4}-\d{2}-\d{2}/.test(t)) return t; const d = new Date(t.slice(0, 10) + "T00:00:00Z"); return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }); };
const addr = (x: any) => [x?.line, x?.city, x?.pin].filter(Boolean).join(", ");

class Doc {
  pdf!: PDFDocument; f!: PDFFont; b!: PDFFont; page!: PDFPage; y = 0; logos: PDFImage[] = []; title = "";
  static async make(title: string, logos: Uint8Array[]) {
    const d = new Doc(); d.pdf = await PDFDocument.create(); d.title = title;
    d.f = await d.pdf.embedFont(StandardFonts.Helvetica); d.b = await d.pdf.embedFont(StandardFonts.HelveticaBold);
    for (const l of logos) { try { d.logos.push(await d.pdf.embedPng(l)); } catch (_) { /* a logo that is not a PNG is left out */ } }
    d.newPage(true); return d;
  }
  newPage(first = false) {
    this.page = this.pdf.addPage(A4); this.y = A4[1] - M;
    if (first) {
      let x = M; const h = 38;
      this.logos.forEach((im, i) => { const w = im.width * h / im.height; const lx = i === 0 ? M : A4[0] - M - w; this.page.drawImage(im, { x: lx, y: this.y - h, width: w, height: h }); x = lx; });
      if (this.logos.length) this.y -= h + 10;
      this.page.drawRectangle({ x: M, y: this.y - 2, width: W, height: 2, color: RED }); this.y -= 22;
    } else { this.page.drawText(plain(this.title), { x: M, y: this.y, size: 8.5, font: this.f, color: GREY }); this.y -= 22; }
  }
  need(h: number) { if (this.y - h < M + 24) this.newPage(); }
  lines(text: string, font: PDFFont, size: number, width: number): string[] {
    const out: string[] = [];
    for (const para of plain(text).split("\n")) {
      const words = para.split(" "); let cur = "";
      for (const w of words) { const t = cur ? cur + " " + w : w; if (font.widthOfTextAtSize(t, size) <= width) cur = t; else { if (cur) out.push(cur); cur = w; while (font.widthOfTextAtSize(cur, size) > width) { let k = cur.length; while (k > 1 && font.widthOfTextAtSize(cur.slice(0, k), size) > width) k--; out.push(cur.slice(0, k)); cur = cur.slice(k); } } }
      out.push(cur);
    }
    return out;
  }
  text(t: string, o: { size?: number; bold?: boolean; color?: any; gap?: number; indent?: number } = {}) {
    const size = o.size || 10, font = o.bold ? this.b : this.f, x = M + (o.indent || 0);
    for (const l of this.lines(t, font, size, W - (o.indent || 0))) { this.need(size + 4); this.page.drawText(l, { x, y: this.y - size, size, font, color: o.color || INK }); this.y -= size + 4; }
    this.y -= o.gap ?? 4;
  }
  heading(t: string) { this.need(46); this.y -= 6; this.page.drawText(plain(t).toUpperCase(), { x: M, y: this.y - 10, size: 10, font: this.b, color: RED }); this.y -= 16; this.page.drawRectangle({ x: M, y: this.y, width: W, height: 0.8, color: LINE }); this.y -= 8; }
  // label / value rows: the label in grey on the left, the value wrapped on the right
  rows(pairs: [string, unknown][]) {
    const lw = 150, vw = W - lw - 10, size = 9.5;
    for (const [k, v0] of pairs) {
      const v = plain(v0); if (!v) continue;
      const vl = this.lines(v, this.b, size, vw), h = vl.length * (size + 3) + 5;
      this.need(h);
      this.page.drawText(plain(k), { x: M, y: this.y - size, size, font: this.f, color: GREY });
      vl.forEach((l, i) => this.page.drawText(l, { x: M + lw + 10, y: this.y - size - i * (size + 3), size, font: this.b, color: INK }));
      this.y -= h;
    }
  }
  numbered(items: string[], company: string) {
    items.forEach((t, i) => {
      const body = plain(String(t).split("Dream Gateway Hotels Ltd.").join(company));
      const ls = this.lines(body, this.f, 9.5, W - 22);
      this.need(Math.min(ls.length, 4) * 13.5 + 4);
      this.page.drawText(String(i + 1) + ".", { x: M, y: this.y - 9.5, size: 9.5, font: this.b, color: INK });
      for (const l of ls) { this.need(13.5); this.page.drawText(l, { x: M + 22, y: this.y - 9.5, size: 9.5, font: this.f, color: INK }); this.y -= 13.5; }
      this.y -= 6;
    });
  }
  footer(left = "") {
    const pages = this.pdf.getPages();
    pages.forEach((p, i) => {
      if (left) { p.drawLine({ start: { x: M, y: 40 }, end: { x: A4[0] - M, y: 40 }, thickness: 0.5, color: LINE }); p.drawText(plain(left), { x: M, y: 26, size: 8, font: this.f, color: GREY }); }
      p.drawText(`Page ${i + 1} of ${pages.length}`, { x: A4[0] - M - 60, y: 26, size: 8, font: this.f, color: GREY });
    });
  }
  // ---- the Legal Terms document (3 Dec 2026) ----
  // a red band across the page: PART A | TERMS AND CONDITIONS ............ 15 clauses
  partBar(part: string, title: string, count: number) {
    this.need(60);
    const h = 26;
    this.page.drawRectangle({ x: M, y: this.y - h, width: W, height: h, color: RED });
    this.page.drawText(plain(part), { x: M + 12, y: this.y - 17, size: 9, font: this.b, color: rgb(1, 0.82, 0.84) });
    this.page.drawText(plain(title).toUpperCase(), { x: M + 12 + this.b.widthOfTextAtSize(plain(part), 9) + 12, y: this.y - 17.5, size: 11, font: this.b, color: rgb(1, 1, 1) });
    const c = `${count} clause${count === 1 ? "" : "s"}`;
    this.page.drawText(c, { x: M + W - 12 - this.f.widthOfTextAtSize(c, 9), y: this.y - 17, size: 9, font: this.f, color: rgb(1, 0.9, 0.91) });
    this.y -= h + 16;
  }
  // one numbered clause: the number in red in its own column, the wording beside it, a hairline below
  clause(n: number, text: string, last: boolean) {
    const size = 10, lh = 14.2, indent = 30;
    const ls = this.lines(text, this.f, size, W - indent);
    this.need(Math.min(ls.length, 5) * lh + 14);
    this.page.drawText(`${n}.`, { x: M, y: this.y - size, size: 10.5, font: this.b, color: RED });
    for (const l of ls) { this.need(lh); this.page.drawText(l, { x: M + indent, y: this.y - size, size, font: this.f, color: INK }); this.y -= lh; }
    this.y -= 7;
    if (!last) { this.page.drawLine({ start: { x: M + indent, y: this.y }, end: { x: M + W, y: this.y }, thickness: 0.5, color: LINE }); this.y -= 9; }
  }
  // a quiet grey box of label / value rows
  infoBox(pairs: [string, unknown][]) {
    const lw = 118, vw = W - lw - 28, size = 9.5, lh = 13;
    const rows = pairs.map(([k, v]) => [k, this.lines(String(v ?? ""), this.b, size, vw)] as [string, string[]]).filter(([, l]) => l.join("").trim());
    const h = rows.reduce((t, [, l]) => t + l.length * lh + 5, 0) + 18;
    this.need(h + 12);
    this.page.drawRectangle({ x: M, y: this.y - h, width: W, height: h, color: rgb(0.965, 0.972, 0.98), borderColor: LINE, borderWidth: 0.8 });
    this.page.drawRectangle({ x: M, y: this.y - h, width: 3, height: h, color: RED });
    let yy = this.y - 17;
    for (const [k, l] of rows) {
      this.page.drawText(plain(k), { x: M + 16, y: yy, size, font: this.f, color: GREY });
      l.forEach((t, i) => this.page.drawText(t, { x: M + 16 + lw, y: yy - i * lh, size, font: this.b, color: INK }));
      yy -= l.length * lh + 5;
    }
    this.y -= h + 14;
  }
}

// The documents the customer attached (19 Nov 2026: "the Thank You PDF will have the images uploaded as well"): a picture on a page of its own, scaled to fit,
// with what it is above it; an attached PDF has its own pages put in, labelled at the top; anything else (e.g. an iPhone HEIC photo) is named as kept with the form.
async function addDocs(doc: Doc, docs: { label: string; type: string; bytes: Uint8Array }[], maxPages?: number) {   // maxPages undefined = every page, however long (20 Nov 2026, Ayush); set only on a lighter retry
  if (!docs.length) return;
  const isJpg = (b: Uint8Array) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  const isPng = (b: Uint8Array) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  const isPdf = (b: Uint8Array) => b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46;
  for (const x of docs) {
    try {
      if (isPdf(x.bytes)) {
        const src = await PDFDocument.load(x.bytes, { ignoreEncryption: true, parseSpeed: ParseSpeeds.Fastest, updateMetadata: false });   // fastest parse: this is the costly part
        const pages = await doc.pdf.copyPages(src, maxPages ? src.getPageIndices().slice(0, maxPages) : src.getPageIndices());
        for (const p of pages) {
          doc.pdf.addPage(p);
          const { height } = p.getSize();
          p.drawRectangle({ x: 0, y: height - 22, width: p.getSize().width, height: 22, color: rgb(1, 1, 1), opacity: 0.85 });
          p.drawText(plain("Documents submitted - " + x.label + (maxPages && src.getPageCount() > maxPages ? " (first " + maxPages + " of " + src.getPageCount() + " pages - the whole file is kept with the booking form)" : "")), { x: 12, y: height - 15, size: 9, font: doc.b, color: RED });
        }
        continue;
      }
      doc.newPage();
      doc.text("Documents submitted", { size: 9, color: GREY, gap: 0 });
      doc.text(x.label, { size: 13, bold: true, gap: 8 });
      if (!isJpg(x.bytes) && !isPng(x.bytes)) { doc.text("This file (" + (x.type || "unknown type") + ") cannot be shown here; it is kept with the booking form.", { size: 10, color: GREY }); continue; }
      const im = isJpg(x.bytes) ? await doc.pdf.embedJpg(x.bytes) : await doc.pdf.embedPng(x.bytes);
      const maxW = W, maxH = doc.y - M - 30, k = Math.min(maxW / im.width, maxH / im.height, 1.6);
      const w = im.width * k, h = im.height * k;
      doc.page.drawImage(im, { x: M + (maxW - w) / 2, y: doc.y - h, width: w, height: h });
      doc.page.drawRectangle({ x: M + (maxW - w) / 2, y: doc.y - h, width: w, height: h, borderColor: LINE, borderWidth: 0.8 });
      doc.y -= h + 10;
    } catch (_) {
      doc.newPage(); doc.text(x.label, { size: 13, bold: true, gap: 8 });
      doc.text("This document could not be put into this PDF; it is kept with the booking form.", { size: 10, color: GREY });
    }
  }
}

export async function bookingPdf(o: { projectName: string; company: string; ref: string; submittedAt: string; d: any; files: any[]; logos: Uint8Array[]; docs?: { label: string; type: string; bytes: Uint8Array }[]; separate?: string[]; maxPages?: number }) {
  const d = o.d || {}, title = `${o.projectName} - Booking application ${o.ref}`;
  const doc = await Doc.make(title, o.logos);
  doc.text(`${o.projectName} - Booking Application Form`, { size: 17, bold: true, gap: 2 });
  doc.text(`Reference ${o.ref}  |  Submitted on ${new Date(o.submittedAt).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" })} IST`, { size: 9.5, color: GREY, gap: 2 });
  doc.text(`To ${o.company}`, { size: 9.5, color: GREY, gap: 10 });

  const files: any[] = Array.isArray(o.files) ? o.files : [];
  const NM: Record<string, string> = { pan: "PAN card", aadhaar: "Aadhaar card", passport: "Passport", photo: "Photograph", payment: "Payment proof" };
  (Array.isArray(d.applicants) ? d.applicants : []).forEach((a: any, i: number) => {
    doc.heading(i ? `Joint applicant ${i + 1}` : "First / sole applicant");
    const docs = files.filter((f) => Number(f.applicant) - 1 === i && f.kind !== "payment" && f.kind !== "signature").map((f) => NM[f.kind] || f.kind);
    doc.rows([["Name", [a.title, a.full_name].filter(Boolean).join(" ")], [a.relation || "S/o", a.relation_name], ["Date of birth", i ? "" : dmy(a.dob)],
      ["Nationality", a.nationality], ["Occupation", a.occupation], ["Aadhaar number", a.aadhaar ? String(a.aadhaar).replace(/(\d{4})(?=\d)/g, "$1 ") : ""], ["PAN", String(a.pan || "").toUpperCase()],
      ["Passport number", a.passport], ["Spouse", i ? "" : a.spouse], ["Marriage anniversary", i ? "" : dmy(a.anniversary)], ["Documents given", [...new Set(docs)].join(", ")]]);
  });
  const c = d.contact || {};
  doc.heading("Contact & address");
  doc.rows([["Mobile", [c.cc, c.mobile].filter(Boolean).join(" ")], ["Email", c.email], ["Primary contact person", c.contact_person],
    ["Residential address", addr(d.res)], ["Office address", d.off?.on ? addr(d.off) : ""],
    ["Letters to", d.mailing === "Other" ? "Other: " + (d.mailing_other || "") : d.mailing], ["Permanent address", d.permanent === "Other" ? "Other: " + (d.permanent_other || "") : d.permanent]]);
  const p = d.profession || {};
  doc.heading("Occupation & source");
  doc.rows([["Profession", p.kind], ["Company", p.company], ["Designation", p.designation], ["Gross income", p.income], ["Community", p.community],
    ["Newspaper", p.newspaper], ["Magazine", p.magazine], ["TV channel", p.tv], ["Radio", p.radio],
    ["Heard about us from", d.heard === "Other" ? d.heard_other : d.heard], ["Why this project", (Array.isArray(d.why) ? d.why : []).filter(Boolean).map((w: string, i: number) => `${i + 1}. ${w}`).join("   ")]]);
  const fl = d.flat || {}, pr = d.price || {};
  const parks = Array.isArray(fl.parkings) && fl.parkings.length ? fl.parkings : (fl.parking ? [fl.parking] : []);
  doc.heading("Unit, size & price");
  doc.rows([["Block", fl.block], ["Floor", fl.floor], ["Flat number", String(fl.flat_no || "").toUpperCase()], ["Bedrooms", fl.bhk],
    ["Car park", parks.join(", ")], ["Super built-up area", pr.sba ? pr.sba + " sq.ft." : ""], ["Carpet area", pr.carpet ? pr.carpet + " sq.ft." : ""], ["Estimated Sale Price", money(pr.total)], ["Booking price", money(pr.booking)],
    ["Home loan required", (pr.loan || "") + (pr.loan === "Yes" && pr.bank ? " - " + pr.bank : "")]]);
  const pay = d.pay || {};
  doc.heading("Booking amount");
  doc.rows([["Booking amount", money(pay.amount)], ["Paid by", pay.mode], ["Reference", pay.ref], ["Bank / branch", [pay.bank, pay.branch].filter(Boolean).join(", ")], ["Date", dmy(pay.date)],
    ["Payment proof", files.some((f) => f.kind === "payment") ? "Attached" : ""], ["Purpose of booking", d.purpose], ["Booked through", [d.sales, d.sales_name].filter(Boolean).join(" - ")]]);
  doc.heading("Agreement");
  doc.text(d.terms_accepted ? "I/We have read and agreed to all the above-stated Terms and Conditions, Declaration and Special Conditions, and hereby expressly agree to the Cost Sheet and the Payment Plan. I/We further acknowledge that the Cost Sheet is subject to change and that the finalised Cost Sheet will be attached to the Agreement. I/We confirm and declare that everything in this form is true and that nothing has been concealed. Accepted on submission, after verifying the email address with a one-time password (OTP)." : "Terms not accepted.", { size: 9.5 });

  await addDocs(doc, o.docs || [], o.maxPages);
  // documents that are not drawn here (attached PDFs, large or HEIC photos): named, with where they are
  if (o.separate && o.separate.length) {
    doc.newPage();
    doc.text("Documents submitted", { size: 9, color: GREY, gap: 0 });
    doc.text("Also submitted", { size: 13, bold: true, gap: 8 });
    o.separate.forEach((s, i) => doc.text(`${i + 1}. ${s}`, { size: 10.5, gap: 2 }));
  }
  // 3 Dec 2026 (Ayush): the Terms and Conditions, Declaration and Special Conditions are NOT in this sheet any more - they are their own PDF (termsPdf below), sent beside it and the Cost Sheet.
  /* THE LAST WORDS (23 Nov 2026, Ayush: "at the end add a text that tells the whole Terms ... is OTP verified, legally verified"): the closing statement of the document - what was accepted, by whom,
     when, and that the email address was proved by a one-time password before the form could be submitted. */
  const when = new Date(o.submittedAt).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) + " IST";
  const who = (Array.isArray(d.applicants) ? d.applicants : []).map((a: any) => [a.title, a.full_name].filter(Boolean).join(" ")).filter(Boolean).join(", ");
  // 23 Nov 2026 (Ayush: "move it a bit towards the bottom"): the block sits at the foot of the last page (about 150 pt above the bottom edge), not straight under the last clause;
  // if the last clause already reaches that far down, it goes on a page of its own at the foot
  const FOOT_TOP = 245;
  // 3 Dec 2026 (Ayush: "the Electronic verification is on the second last sheet, it should be on the last"): a customer's attached PDF has its pages put in AFTER the page this block was drawn on,
  // so the block must go on a page of its own at the very END when the page being written is no longer the last page of the file
  const writingOnLast = doc.pdf.getPages().indexOf(doc.page) === doc.pdf.getPageCount() - 1;
  if (!writingOnLast || doc.y < FOOT_TOP + 24) doc.newPage();
  doc.y = FOOT_TOP;
  doc.page.drawLine({ start: { x: M, y: FOOT_TOP + 8 }, end: { x: A4[0] - M, y: FOOT_TOP + 8 }, thickness: 0.6, color: LINE });
  doc.heading("Electronic verification");
  doc.text(`The Terms and Conditions, the Declaration and the Special Conditions (set out in the separate Terms and Conditions document that comes with this form), together with every answer and document in this application (reference ${o.ref}), were read and accepted by ${who || "the applicant(s)"} on ${when}.`, { size: 9.5, gap: 5 });
  doc.text(`Before this application could be submitted, the applicant's email address (${plain(String((d.contact && d.contact.email) || ""))}) was verified with a one-time password (OTP) sent to it. The whole of the Terms and Conditions, the Declaration and the Special Conditions is therefore OTP-verified and stands as the applicant's electronic acceptance of this application.`, { size: 9.5, gap: 5 });
  doc.text(`This is a computer-generated document produced from the answers saved at submission; it needs no signature.`, { size: 9, color: GREY });
  doc.footer();
  return await doc.pdf.save({ useObjectStreams: false });   // no object-stream packing: cheaper in CPU
}

/* THE LEGAL TERMS AS A PDF OF THEIR OWN (3 Dec 2026, Ayush: "the Terms & Conditions, Special Conditions and Declaration in a different PDF ... along with the Cost Sheet and Response Sheet ... nicely formatted").
   The new legal wording (terms.ts), the same for every project; {company} is the project's company. Part A, Part B and Part C each start on a page of their own. Text only, so it is light to build. */
export async function termsPdf(o: { projectName: string; company: string; ref: string; submittedAt: string; d: any; logos: Uint8Array[]; version?: string }) {
  const d = o.d || {}, title = `${o.projectName} - Terms and Conditions ${o.ref}`;
  const doc = await Doc.make(title, o.logos);
  const when = new Date(o.submittedAt).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) + " IST";
  const who = (Array.isArray(d.applicants) ? d.applicants : []).map((a: any) => [a.title, a.full_name].filter(Boolean).join(" ")).filter(Boolean).join(", ");
  doc.text("Terms & Conditions", { size: 21, bold: true, gap: 2 });
  doc.text("Terms and Conditions  |  Declaration  |  Special Conditions", { size: 10, color: GREY, gap: 12 });
  doc.infoBox([["Project", o.projectName], ["Promoter", o.company], ["Application reference", o.ref], ["Applicant(s)", who], ["Application submitted", when]]);
  doc.text(`These are the Terms and Conditions, the Declaration and the Special Conditions that apply to your booking application for ${o.projectName}. Please keep this document with your Cost Sheet and your submitted application form.`, { size: 9.5, color: GREY, gap: 14 });
  const parts: [string, string, string[]][] = [["PART A", "Terms and Conditions", TERMS], ["PART B", "Declaration", DECL], ["PART C", "Special Conditions", SPECIAL]];
  parts.forEach(([part, name, arr], pi) => {
    if (pi) doc.newPage();
    doc.partBar(part, name, arr.length);
    arr.forEach((t, i) => doc.clause(i + 1, String(t).split("{company}").join(o.company), i === arr.length - 1));
  });
  doc.footer(`${o.projectName} - Terms and Conditions - ${o.ref}`);
  return await doc.pdf.save({ useObjectStreams: false });
}
