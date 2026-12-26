// ─── Certificate rendering engine ────────────────────────────────────────────
// Renders certificates on <canvas> (browser shapes Persian text correctly),
// then exports to PDF (pdf-lib) / PNG / ZIP (jszip).

import type { CertificateTemplate, TextBlock } from './types';
import { assetUrl } from './assets';
import { loadImage, safeFilename } from './utils';
import { verifyCertificateUrl } from './supabase';

export const CERT_W = 2480; // A4 landscape @ ~212dpi
export const CERT_H = 1754;

export interface CertificateVariables {
  first_name: string;
  last_name: string;
  full_name: string;
  /** Latin aliases are optional so older custom templates keep working. */
  first_name_en?: string;
  last_name_en?: string;
  full_name_en?: string;
  activity_title: string;
  date: string;
  issue_date: string;
  role: string;
  duration: string;
  committee: string;
  location: string;
  code: string;
  letter_number: string;
  membership_number: string;
  /** Private, provisioned signature image; never a public asset URL. */
  secretary_signature?: string;
}

function containsPersian(value: string): boolean {
  return /[\u0600-\u06FF]/.test(value);
}

export function applyVariables(text: string, vars: CertificateVariables): string {
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key: string) => {
    const values = vars as unknown as Record<string, string | undefined>;
    const value = values[key];
    if (value) return value;
    // English templates must never silently fall back to a Persian recipient
    // name. Older unlinked Latin certificates can still be rendered, while a
    // missing English name remains visibly blank for the editor to complete.
    if (key === 'full_name_en') {
      return vars.full_name_en || (!containsPersian(vars.full_name) ? vars.full_name : '');
    }
    if (key === 'first_name_en') {
      return vars.first_name_en || (!containsPersian(vars.first_name) ? vars.first_name : '');
    }
    if (key === 'last_name_en') {
      return vars.last_name_en || (!containsPersian(vars.last_name) ? vars.last_name : '');
    }
    return value ?? '';
  });
}

async function ensureFonts() {
  try {
    await Promise.all([
      document.fonts.load('400 40px Vazirmatn'),
      document.fonts.load('700 40px Vazirmatn'),
      document.fonts.load('900 40px Vazirmatn'),
      document.fonts.load('400 60px "Great Vibes"'),
    ]);
    await document.fonts.ready;
  } catch {
    /* fonts may already be loaded */
  }
}

function fontStack(family: string): string {
  if (family === 'script') return '"Great Vibes", Vazirmatn, Tahoma, cursive';
  if (family === 'sans') return 'Tahoma, sans-serif';
  if (family === 'serif') return 'Georgia, "Times New Roman", serif';
  return 'Vazirmatn, Tahoma, sans-serif';
}

/** Word-wrap text to fit maxWidth, returns lines */
function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function drawTextBlock(ctx: CanvasRenderingContext2D, block: TextBlock, vars: CertificateVariables, W: number, H: number) {
  const text = applyVariables(block.text, vars);
  if (!text.trim()) return;
  const x = (block.x / 100) * W;
  const y = (block.y / 100) * H;
  const maxW = (block.width / 100) * W;
  const weight = block.bold ? '700' : '400';
  const style = block.italic ? 'italic ' : '';
  ctx.font = `${style}${weight} ${block.font_size}px ${fontStack(block.font_family)}`;
  ctx.fillStyle = block.color;
  // English certificate blocks keep an LTR base direction even when an
  // activity title is entered in Persian. Persian template blocks retain RTL.
  ctx.direction = block.font_family === 'vazir' && /[\u0600-\u06FF]/.test(text) ? 'rtl' : 'ltr';
  ctx.textBaseline = 'top';

  const lines = wrapText(ctx, text, maxW);
  const lineH = block.font_size * block.line_height;
  lines.forEach((line, i) => {
    let lx = x;
    if (block.align === 'center') {
      ctx.textAlign = 'center';
      lx = x + maxW / 2;
    } else if (block.align === 'right') {
      ctx.textAlign = 'right';
      lx = x + maxW;
    } else {
      ctx.textAlign = 'left';
      lx = x;
    }
    ctx.fillText(line, lx, y + i * lineH);
  });
}

/** Draw the supplied sample's graphics and official marks at PDF coordinates. */
async function drawUmsaBackground(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  dateText: string,
  footerType: 'participant' | 'executive' | 'instructor' | null,
) {
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, W, H);

  const optionalImage = async (path: string) => {
    try {
      return await loadImage(assetUrl(path));
    } catch {
      return null;
    }
  };
  const [header, geometry, topLine, bottomLine, umsa, university] = await Promise.all([
    optionalImage('/certificates/header.png'),
    optionalImage('/certificates/geometry.png'),
    optionalImage('/certificates/top-line.png'),
    optionalImage('/certificates/bottom-line.png'),
    optionalImage('/logos/umsa.png'),
    optionalImage('/logos/university.png'),
  ]);
  const draw = (
    image: HTMLImageElement | null,
    x: number, y: number, width: number, height: number,
  ) => {
    if (image) ctx.drawImage(image, (x / 100) * W, (y / 100) * H, (width / 100) * W, (height / 100) * H);
  };

  // These boxes are the image placements in the supplied A4 PDF. The header
  // asset has its baked-in sample date removed; date text is drawn separately.
  // The full-width top strip sits behind the header artwork, as in the PDF;
  // otherwise its red rule cuts through the date on the left side.
  draw(topLine, -0.03, -0.04, 100.05, 4.84);
  draw(header, -0.03, -0.04, 66.77, 17.73);
  draw(geometry, 68.96, 42.70, 32.34, 58.97);
  draw(bottomLine, -0.03, 95.58, 100.05, 4.54);
  // UMSA is left of the university seal, exactly as in the sample header.
  draw(umsa, 65.39, 5.41, 15.57, 14.87);
  draw(university, 85.46, 5.41, 9.25, 14.87);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 ${Math.round(H * 0.030)}px Tahoma, sans-serif`;
  ctx.textAlign = 'left';
  ctx.direction = 'ltr';
  ctx.textBaseline = 'top';
  ctx.fillText(`DATE:${dateText}`, W * 0.098, H * 0.027);

  if (footerType === 'participant' || footerType === 'executive') {
    ctx.strokeStyle = '#0097B2';
    ctx.lineWidth = Math.max(2, H * 0.0015);
    ctx.beginPath();
    ctx.moveTo(W * 0.1294, H * 0.8600);
    ctx.lineTo(W * 0.2935, H * 0.8610);
    ctx.moveTo(W * 0.5007, H * 0.8460);
    ctx.lineTo(W * 0.6690, H * 0.8470);
    ctx.stroke();
  } else if (footerType === 'instructor') {
    // The instructor sample has one centered deputy signature line.
    ctx.strokeStyle = '#0097B2';
    ctx.lineWidth = Math.max(2, H * 0.0015);
    ctx.beginPath();
    ctx.moveTo(W * 0.2800, H * 0.8230);
    ctx.lineTo(W * 0.4481, H * 0.8243);
    ctx.stroke();
  }
}

async function drawBackground(
  ctx: CanvasRenderingContext2D,
  template: CertificateTemplate,
  W: number,
  H: number,
  dateText: string,
) {
  if (template.background_url) {
    const img = await loadImage(template.background_url);
    // cover-fit
    const scale = Math.max(W / img.width, H / img.height);
    const dw = img.width * scale;
    const dh = img.height * scale;
    ctx.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh);
    return;
  }
  if (template.layout.show_logos) {
    await drawUmsaBackground(
      ctx,
      W,
      H,
      dateText,
      template.is_default && (template.type === 'participant' || template.type === 'executive' || template.type === 'instructor')
        ? template.type
        : null,
    );
  } else {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);
  }
}

/** Render one certificate to a canvas. */
export async function renderCertificate(
  template: CertificateTemplate,
  vars: CertificateVariables,
): Promise<HTMLCanvasElement> {
  await ensureFonts();
  const landscape = template.layout.orientation === 'landscape';
  const W = landscape ? CERT_W : CERT_H;
  const H = landscape ? CERT_H : CERT_W;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  await drawBackground(ctx, template, W, H, vars.issue_date || vars.date);

  for (const block of template.layout.blocks) {
    drawTextBlock(ctx, block, vars, W, H);
  }

  // Only the supplied secretary signature is used, and only for the built-in
  // default layout. The cultural deputy has a signature line in the sample;
  // no handwritten signature is invented for that person.
  if (
    template.is_default
    && (template.type === 'participant' || template.type === 'executive')
    && template.layout.show_logos
    && vars.secretary_signature
  ) {
    try {
      const signature = await loadImage(vars.secretary_signature);
      // Exact image rectangle from the supplied A4 PDF (126.31, 467.67)–
      // (238.85, 580.21) points. The source is square; do not crop or stretch it.
      ctx.drawImage(signature, W * 0.1500, H * 0.7853, W * 0.13364, H * 0.18898);
    } catch {
      // A missing private asset must not prevent the rest of the certificate
      // from being exported; the printed names and signature lines remain.
    }
  }

  // verification code
  const codeCfg = template.layout.code;
  if (codeCfg.show && vars.code) {
    ctx.font = `700 ${codeCfg.font_size}px Vazirmatn, Tahoma, sans-serif`;
    ctx.fillStyle = codeCfg.color;
    ctx.textAlign = 'left';
    ctx.direction = 'ltr';
    ctx.textBaseline = 'top';
    ctx.fillText(`Verify: ${vars.code}`, (codeCfg.x / 100) * W, (codeCfg.y / 100) * H);
  }

  // QR code
  const qrCfg = template.layout.qr;
  if (qrCfg.show && vars.code) {
    try {
      const url = verifyCertificateUrl(vars.code);
      const { default: QRCode } = await import('qrcode');
      const qrDataUrl = await QRCode.toDataURL(url, { width: 400, margin: 1 });
      const qrImg = await loadImage(qrDataUrl);
      const size = (qrCfg.size / 100) * W;
      const qx = (qrCfg.x / 100) * W;
      const qy = (qrCfg.y / 100) * H;
      // white padding behind QR
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(qx - 8, qy - 8, size + 16, size + 16);
      ctx.drawImage(qrImg, qx, qy, size, size);
    } catch {
      /* QR is best-effort */
    }
  }

  return canvas;
}

// ─── Export helpers ──────────────────────────────────────────────────────────

export function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG export failed'))), 'image/png'),
  );
}

export async function canvasToPdfBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  const { PDFDocument } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  const pngBytes = await canvasToPngBlob(canvas).then((b) => b.arrayBuffer());
  const img = await pdf.embedPng(pngBytes);
  const landscape = canvas.width > canvas.height;
  const page = pdf.addPage([841.89, 595.28]); // A4 landscape in points
  if (!landscape) {
    // portrait: swap
    page.setSize(595.28, 841.89);
  }
  page.drawImage(img, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() });
  const bytes = await pdf.save();
  return new Blob([bytes.slice().buffer as ArrayBuffer], { type: 'application/pdf' });
}

/** Build a multi-page PDF from several canvases. */
export async function canvasesToPdfBlob(
  canvases: Iterable<HTMLCanvasElement> | AsyncIterable<HTMLCanvasElement>,
): Promise<Blob> {
  const { PDFDocument } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  for await (const canvas of canvases) {
    const pngBytes = await canvasToPngBlob(canvas).then((b) => b.arrayBuffer());
    const img = await pdf.embedPng(pngBytes);
    const landscape = canvas.width > canvas.height;
    const page = pdf.addPage(landscape ? [841.89, 595.28] : [595.28, 841.89]);
    page.drawImage(img, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() });
  }
  const bytes = await pdf.save();
  return new Blob([bytes.slice().buffer as ArrayBuffer], { type: 'application/pdf' });
}

export interface BatchItem {
  canvas: HTMLCanvasElement;
  filename: string;
}

/** ZIP of individual PDFs */
export async function batchToZip(
  items: Iterable<BatchItem> | AsyncIterable<BatchItem>,
): Promise<Blob> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  for await (const item of items) {
    const pdfBlob = await canvasToPdfBlob(item.canvas);
    zip.file(safeFilename(item.filename), new Uint8Array(await pdfBlob.arrayBuffer()));
  }
  return zip.generateAsync({ type: 'blob' });
}

/** ZIP of individual PNGs */
export async function batchToPngZip(
  items: Iterable<BatchItem> | AsyncIterable<BatchItem>,
): Promise<Blob> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  for await (const item of items) {
    const png = await canvasToPngBlob(item.canvas);
    zip.file(safeFilename(item.filename), png);
  }
  return zip.generateAsync({ type: 'blob' });
}

export function certificateFilename(personName: string, activityTitle: string, code: string): string {
  return `گواهی-${safeFilename(personName)}-${safeFilename(activityTitle)}-${code}.pdf`;
}
