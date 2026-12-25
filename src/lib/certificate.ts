// ─── Certificate rendering engine ────────────────────────────────────────────
// Renders certificates on <canvas> (browser shapes Persian text correctly),
// then exports to PDF (pdf-lib) / PNG / ZIP (jszip).

import type { CertificateTemplate, TextBlock } from './types';
import { assetUrl } from './assets';
import { loadImage, safeFilename } from './utils';
import { verifyCertificateUrl } from './supabase';

export const CERT_W = 2480; // A4 landscape @ ~212dpi
export const CERT_H = 1754;

const TEAL = '#0e8fa8';
const RED = '#e63946';

export interface CertificateVariables {
  first_name: string;
  last_name: string;
  full_name: string;
  activity_title: string;
  date: string;
  issue_date: string;
  role: string;
  duration: string;
  committee: string;
  location: string;
  code: string;
  membership_number: string;
}

export function applyVariables(text: string, vars: CertificateVariables): string {
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key) => {
    const v = (vars as unknown as Record<string, string>)[key];
    return v ?? '';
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
  ctx.direction = /[\u0600-\u06FF]/.test(text) ? 'rtl' : 'ltr';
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

/** Draw the built-in UMSA certificate background (inspired by the official samples). */
async function drawUmsaBackground(ctx: CanvasRenderingContext2D, W: number, H: number, dateText: string) {
  // base
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);

  // top-left teal block with diagonal cut
  ctx.fillStyle = TEAL;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(W * 0.52, 0);
  ctx.lineTo(W * 0.36, H * 0.13);
  ctx.lineTo(0, H * 0.13);
  ctx.closePath();
  ctx.fill();

  // red line along the diagonal
  ctx.strokeStyle = RED;
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(W * 0.52, 0);
  ctx.lineTo(W * 0.36, H * 0.13);
  ctx.stroke();

  // top-right teal strip
  ctx.fillStyle = TEAL;
  ctx.fillRect(W * 0.62, 0, W * 0.38, H * 0.035);
  ctx.fillStyle = RED;
  ctx.fillRect(W * 0.62, H * 0.035, W * 0.38, 8);

  // bottom teal strip + red line
  ctx.fillStyle = TEAL;
  ctx.fillRect(0, H * 0.965, W, H * 0.035);
  ctx.fillStyle = RED;
  ctx.fillRect(0, H * 0.955, W, 8);

  // geometric shapes bottom-right
  const gx = W * 0.88;
  const gy = H * 0.62;
  const s = H * 0.34;
  ctx.fillStyle = '#0b7285';
  ctx.beginPath();
  ctx.moveTo(gx, gy);
  ctx.lineTo(gx + s * 0.55, gy + s * 0.2);
  ctx.lineTo(gx + s * 0.1, gy + s * 0.9);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#3db6c9';
  ctx.beginPath();
  ctx.moveTo(gx + s * 0.1, gy + s * 0.9);
  ctx.lineTo(gx + s * 0.55, gy + s * 0.2);
  ctx.lineTo(gx + s * 0.75, gy + s * 0.55);
  ctx.lineTo(gx + s * 0.3, gy + s);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#7fd1dd';
  ctx.beginPath();
  ctx.moveTo(gx + s * 0.55, gy + s * 0.2);
  ctx.lineTo(gx + s * 0.95, gy + s * 0.35);
  ctx.lineTo(gx + s * 0.75, gy + s * 0.55);
  ctx.closePath();
  ctx.fill();

  // date in teal block
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 ${Math.round(H * 0.032)}px Vazirmatn, Tahoma, sans-serif`;
  ctx.textAlign = 'left';
  ctx.direction = 'ltr';
  ctx.textBaseline = 'top';
  ctx.fillText(`DATE:${dateText}`, W * 0.04, H * 0.045);

  // logos top-right
  try {
    const [umsa, uni] = await Promise.all([
      loadImage(assetUrl('/logos/umsa.png')),
      loadImage(assetUrl('/logos/university.png')),
    ]);
    const lh = H * 0.085;
    const uw = (umsa.width / umsa.height) * lh;
    ctx.drawImage(umsa, W * 0.66, H * 0.045, uw, lh);
    const uh = H * 0.095;
    const unw = (uni.width / uni.height) * uh;
    ctx.drawImage(uni, W * 0.66 + uw + W * 0.015, H * 0.035, unw, uh);
  } catch {
    // logos are optional decoration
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
    await drawUmsaBackground(ctx, W, H, dateText);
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
