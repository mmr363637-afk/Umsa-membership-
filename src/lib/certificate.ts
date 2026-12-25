// ─── Certificate rendering engine ────────────────────────────────────────────
// Renders certificates on <canvas> (browser shapes Persian text correctly),
// then exports to PDF (pdf-lib) / PNG / ZIP (jszip).

import type { CertificateTemplate, TextBlock } from './types';
import { assetUrl } from './assets';
import { loadImage, safeFilename } from './utils';
import { verifyCertificateUrl } from './supabase';

export const CERT_W = 2480; // A4 landscape @ ~212dpi
export const CERT_H = 1754;

const TEAL = '#0E8FA8';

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

/** Draw the built-in UMSA certificate background using the shared brand palette. */
async function drawUmsaBackground(ctx: CanvasRenderingContext2D, W: number, H: number, dateText: string) {
  const navy = '#16324F';
  const coral = '#E76F51';
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 0, W, H);

  // A compact header leaves the content area calm and readable.
  ctx.fillStyle = navy;
  ctx.fillRect(0, 0, W, H * 0.115);
  ctx.fillStyle = TEAL;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(W * 0.48, 0);
  ctx.lineTo(W * 0.36, H * 0.115);
  ctx.lineTo(0, H * 0.115);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = coral;
  ctx.fillRect(0, H * 0.115, W, 8);

  // Decorative geometry stays at the edge and never covers text or QR codes.
  ctx.fillStyle = 'rgba(14,143,168,0.07)';
  ctx.beginPath();
  ctx.moveTo(W * 0.94, H * 0.18);
  ctx.lineTo(W, H * 0.18);
  ctx.lineTo(W, H * 0.48);
  ctx.lineTo(W * 0.97, H * 0.39);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = TEAL;
  ctx.fillRect(W * 0.025, H * 0.20, 6, H * 0.60);

  ctx.fillStyle = navy;
  ctx.fillRect(0, H * 0.965, W, H * 0.035);
  ctx.fillStyle = TEAL;
  ctx.fillRect(0, H * 0.955, W, 8);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 ${Math.round(H * 0.032)}px Vazirmatn, Tahoma, sans-serif`;
  ctx.textAlign = 'left';
  ctx.direction = 'ltr';
  ctx.textBaseline = 'top';
  ctx.fillText(`DATE:${dateText}`, W * 0.04, H * 0.045);

  // Logo plates keep the official marks readable on the dark header.
  try {
    const [umsa, uni] = await Promise.all([
      loadImage(assetUrl('/logos/umsa.png')),
      loadImage(assetUrl('/logos/university.png')),
    ]);
    const lh = H * 0.072;
    const uh = H * 0.082;
    const uw = (umsa.width / umsa.height) * lh;
    const unw = (uni.width / uni.height) * uh;
    const gap = W * 0.012;
    const panelX = W * 0.64;
    const panelY = H * 0.022;
    const panelW = uw + unw + gap + W * 0.018;
    const panelH = H * 0.085;
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.beginPath();
    ctx.roundRect(panelX, panelY, panelW, panelH, 18);
    ctx.fill();
    ctx.drawImage(umsa, panelX + W * 0.009, panelY + (panelH - lh) / 2, uw, lh);
    ctx.drawImage(uni, panelX + uw + gap + W * 0.009, panelY + (panelH - uh) / 2, unw, uh);
  } catch {
    // Logos are optional decoration; the certificate remains usable without them.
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
