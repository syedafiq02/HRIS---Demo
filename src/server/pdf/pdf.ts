import "server-only";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

const NAVY = rgb(0.078, 0.169, 0.271); // #142B45
const TEXT = rgb(0.09, 0.169, 0.263); // #172B43
const MUTED = rgb(0.392, 0.455, 0.545); // #64748B
const RULE = rgb(0.85, 0.88, 0.92);

// Characters outside WinAnsi (used by the standard fonts) are replaced so rendering never throws.
const WIN_ANSI_EXTRA = new Set("€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ");
export function safeText(s: string): string {
  let out = "";
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    out += (c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff) || WIN_ANSI_EXTRA.has(ch) ? ch : "?";
  }
  return out;
}

export type Align = "left" | "right";

/** Minimal flowing-layout writer over pdf-lib: text lines, rules and paginated tables. */
export class PdfWriter {
  doc!: PDFDocument;
  page!: PDFPage;
  font!: PDFFont;
  bold!: PDFFont;
  y = 0;
  readonly margin = 40;
  private constructor(private readonly size: [number, number]) {}

  static async create(landscape = false) {
    const w = new PdfWriter(landscape ? [841.89, 595.28] : [595.28, 841.89]);
    w.doc = await PDFDocument.create();
    w.font = await w.doc.embedFont(StandardFonts.Helvetica);
    w.bold = await w.doc.embedFont(StandardFonts.HelveticaBold);
    w.addPage();
    return w;
  }

  get width() {
    return this.size[0];
  }
  get contentWidth() {
    return this.size[0] - this.margin * 2;
  }

  addPage() {
    this.page = this.doc.addPage(this.size);
    this.y = this.size[1] - this.margin;
  }

  ensure(h: number) {
    if (this.y - h < this.margin + 16) this.addPage();
  }

  fit(s: string, maxWidth: number, size: number, font = this.font) {
    let t = safeText(s);
    if (font.widthOfTextAtSize(t, size) <= maxWidth) return t;
    while (t.length > 1 && font.widthOfTextAtSize(t + "…", size) > maxWidth) t = t.slice(0, -1);
    return t + "…";
  }

  text(s: string, opts: { x?: number; size?: number; bold?: boolean; color?: ReturnType<typeof rgb>; align?: Align; width?: number; advance?: boolean } = {}) {
    const size = opts.size ?? 10;
    const font = opts.bold ? this.bold : this.font;
    const width = opts.width ?? this.contentWidth;
    const t = this.fit(s, width, size, font);
    const x0 = opts.x ?? this.margin;
    const x = opts.align === "right" ? x0 + width - font.widthOfTextAtSize(t, size) : x0;
    this.page.drawText(t, { x, y: this.y - size, size, font, color: opts.color ?? TEXT });
    if (opts.advance !== false) this.y -= size + 4;
  }

  gap(h = 8) {
    this.y -= h;
  }

  rule(color = RULE, thickness = 0.75) {
    this.page.drawLine({ start: { x: this.margin, y: this.y }, end: { x: this.width - this.margin, y: this.y }, thickness, color });
    this.y -= 6;
  }

  band(label: string, value: string) {
    this.ensure(34);
    this.page.drawRectangle({ x: this.margin, y: this.y - 30, width: this.contentWidth, height: 30, color: NAVY });
    this.page.drawText(safeText(label), { x: this.margin + 12, y: this.y - 19, size: 11, font: this.bold, color: rgb(1, 1, 1) });
    const v = safeText(value);
    this.page.drawText(v, { x: this.width - this.margin - 12 - this.bold.widthOfTextAtSize(v, 14), y: this.y - 21, size: 14, font: this.bold, color: rgb(1, 1, 1) });
    this.y -= 40;
  }

  /** Paginated table; header row repeats on each page. */
  table(columns: { label: string; width: number; align?: Align }[], rows: string[][], opts: { size?: number; footer?: string[] } = {}) {
    const size = opts.size ?? 8;
    const total = columns.reduce((a, c) => a + c.width, 0);
    const scale = this.contentWidth / total;
    const cols = columns.map((c) => ({ ...c, w: c.width * scale }));
    const rowH = size + 7;
    const header = () => {
      this.ensure(rowH * 2);
      this.page.drawRectangle({ x: this.margin, y: this.y - rowH, width: this.contentWidth, height: rowH, color: rgb(0.953, 0.965, 0.98) });
      this.drawRow(cols, cols.map((c) => c.label), size, true);
    };
    header();
    for (const r of rows) {
      if (this.y - rowH < this.margin + 16) {
        this.addPage();
        header();
      }
      this.drawRow(cols, r, size, false);
      this.page.drawLine({ start: { x: this.margin, y: this.y + 1 }, end: { x: this.width - this.margin, y: this.y + 1 }, thickness: 0.4, color: RULE });
    }
    if (opts.footer) {
      this.ensure(rowH);
      this.drawRow(cols, opts.footer, size, true);
    }
  }

  private drawRow(cols: { w: number; align?: Align }[], cells: string[], size: number, bold: boolean) {
    const rowH = size + 7;
    let x = this.margin;
    cols.forEach((c, i) => {
      const font = bold ? this.bold : this.font;
      const t = this.fit(cells[i] ?? "", c.w - 6, size, font);
      const tx = c.align === "right" ? x + c.w - 3 - font.widthOfTextAtSize(t, size) : x + 3;
      this.page.drawText(t, { x: tx, y: this.y - size - 2, size, font, color: TEXT });
      x += c.w;
    });
    this.y -= rowH;
  }

  footerOnAllPages(left: string) {
    const pages = this.doc.getPages();
    pages.forEach((p, i) => {
      p.drawText(safeText(left), { x: this.margin, y: 22, size: 7, font: this.font, color: MUTED });
      const r = `Page ${i + 1} of ${pages.length}`;
      p.drawText(r, { x: p.getWidth() - this.margin - this.font.widthOfTextAtSize(r, 7), y: 22, size: 7, font: this.font, color: MUTED });
    });
  }

  async bytes() {
    return this.doc.save();
  }
}

export const PDF_COLORS = { NAVY, TEXT, MUTED, RULE };
