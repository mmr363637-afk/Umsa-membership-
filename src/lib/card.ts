// ─── Membership card rendering ───────────────────────────────────────────────
// Credit-card ratio (85.6 × 54 mm), rendered on canvas → PNG / PDF.

import type { Member } from './types';
import { assetUrl, committeeLogoUrl } from './assets';
import { loadImage, toJalaliShort } from './utils';
import { verifyMemberUrl } from './supabase';
import { canvasToPngBlob } from './certificate';

export const CARD_W = 1700;
export const CARD_H = 1070;
export const CARD_PDF_WIDTH = (85.6 / 25.4) * 72;
export const CARD_PDF_HEIGHT = (54 / 25.4) * 72;

const TEAL = '#0E8FA8';
const TEAL_DARK = '#0B7285';
const NAVY = '#16324F';
const CORAL = '#E76F51';

async function ensureFonts() {
  try {
    await Promise.all([
      document.fonts.load('400 40px Vazirmatn'),
      document.fonts.load('700 40px Vazirmatn'),
      document.fonts.load('900 40px Vazirmatn'),
    ]);
    await document.fonts.ready;
  } catch {
    /* ignore */
  }
}

export interface CardData {
  member: Member;
  committeeName: string;
  cardCode: string;
  expiryDate: string; // ISO
}

export async function renderCard(data: CardData): Promise<HTMLCanvasElement> {
  await ensureFonts();
  const W = CARD_W;
  const H = CARD_H;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  // Soft paper base with a crisp, high-contrast header.
  const r = 48;
  ctx.beginPath();
  ctx.roundRect(0, 0, W, H, r);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.save();
  ctx.clip();

  const grad = ctx.createLinearGradient(0, 0, W, 0);
  grad.addColorStop(0, NAVY);
  grad.addColorStop(0.62, TEAL_DARK);
  grad.addColorStop(1, TEAL);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H * 0.24);
  ctx.fillStyle = CORAL;
  ctx.fillRect(0, H * 0.24, W, 10);

  // Quiet geometric accents stay away from the readable fields and QR code.
  ctx.fillStyle = 'rgba(14,143,168,0.10)';
  ctx.beginPath();
  ctx.moveTo(0, H);
  ctx.lineTo(W * 0.25, H);
  ctx.lineTo(W * 0.08, H * 0.70);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(231,111,81,0.10)';
  ctx.beginPath();
  ctx.moveTo(W, H * 0.30);
  ctx.lineTo(W, H * 0.52);
  ctx.lineTo(W * 0.94, H * 0.41);
  ctx.closePath();
  ctx.fill();

  // header text
  ctx.fillStyle = '#ffffff';
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'top';
  ctx.font = '900 64px Vazirmatn, Tahoma, sans-serif';
  ctx.fillText('کارت عضویت', W * 0.96, H * 0.06);
  ctx.font = '400 34px Vazirmatn, Tahoma, sans-serif';
  ctx.fillText('انجمن علمی دانشجویان پزشکی ارومیه', W * 0.96, H * 0.155);

  // Logos sit on light plates so they remain legible on the dark header.
  const logoY = H * 0.035;
  const logoH = H * 0.15;
  ctx.fillStyle = 'rgba(255,255,255,0.94)';
  ctx.beginPath();
  ctx.roundRect(W * 0.035, logoY, W * 0.17, logoH, 20);
  ctx.fill();
  try {
    const umsa = await loadImage(assetUrl('/logos/umsa.png'));
    const lh = logoH * 0.72;
    const lw = (umsa.width / umsa.height) * lh;
    ctx.drawImage(umsa, W * 0.035 + (W * 0.17 - lw) / 2, logoY + (logoH - lh) / 2, lw, lh);
  } catch {
    /* optional */
  }
  const committeeLogo = committeeLogoUrl(data.committeeName);
  if (committeeLogo) {
    try {
      const logo = await loadImage(committeeLogo);
      ctx.drawImage(logo, W * 0.225, logoY, logoH, logoH);
    } catch {
      /* concept artwork is optional */
    }
  }

  // photo
  const px = W * 0.05;
  const py = H * 0.33;
  const pw = W * 0.2;
  const ph = H * 0.44;
  ctx.fillStyle = '#e6f4f7';
  ctx.beginPath();
  ctx.roundRect(px, py, pw, ph, 24);
  ctx.fill();
  let photoLoaded = false;
  if (data.member.avatar_url) {
    try {
      const img = await loadImage(data.member.avatar_url);
      ctx.save();
      try {
        ctx.beginPath();
        ctx.roundRect(px, py, pw, ph, 24);
        ctx.clip();
        const scale = Math.max(pw / img.width, ph / img.height);
        const dw = img.width * scale;
        const dh = img.height * scale;
        ctx.drawImage(img, px + (pw - dw) / 2, py + (ph - dh) / 2, dw, dh);
        photoLoaded = true;
      } finally {
        ctx.restore();
      }
    } catch {
      /* fall back to initials */
    }
  }
  if (!photoLoaded) {
    ctx.fillStyle = TEAL_DARK;
    ctx.font = '900 110px Vazirmatn, Tahoma, sans-serif';
    ctx.textAlign = 'center';
    ctx.direction = 'rtl';
    const initial = `${data.member.first_name?.[0] ?? ''}${data.member.last_name?.[0] ?? ''}`;
    ctx.fillText(initial, px + pw / 2, py + ph / 2 - 60);
  }

  // A subtle field panel separates member data from the decorative background.
  ctx.fillStyle = 'rgba(255,255,255,0.72)';
  ctx.beginPath();
  ctx.roundRect(W * 0.27, H * 0.30, W * 0.47, H * 0.60, 24);
  ctx.fill();

  // fields
  const fx = W * 0.30;
  let fy = H * 0.33;
  const rowH = H * 0.105;
  const field = (label: string, value: string, bold = false) => {
    ctx.textAlign = 'right';
    ctx.direction = 'rtl';
    ctx.font = '400 30px Vazirmatn, Tahoma, sans-serif';
    ctx.fillStyle = '#64748b';
    ctx.fillText(label, fx + W * 0.42, fy);
    ctx.font = `${bold ? '700' : '400'} 44px Vazirmatn, Tahoma, sans-serif`;
    ctx.fillStyle = NAVY;
    ctx.fillText(value || '—', fx + W * 0.42, fy + 38);
    fy += rowH;
  };

  field('نام و نام خانوادگی', `${data.member.first_name} ${data.member.last_name}`, true);
  field('شماره عضویت', data.member.membership_number || '—');
  field('ورودی', data.member.entry_year || '—');
  field('کمیته', data.committeeName || '—');
  field('سمت', data.member.position || '—');
  field('اعتبار تا', toJalaliShort(data.expiryDate));

  // QR code
  try {
    const url = verifyMemberUrl(data.cardCode);
    const { default: QRCode } = await import('qrcode');
    const qrDataUrl = await QRCode.toDataURL(url, { width: 360, margin: 1 });
    const qrImg = await loadImage(qrDataUrl);
    const qs = H * 0.3;
    const qx = W * 0.78;
    const qy = H * 0.62;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(qx - 10, qy - 10, qs + 20, qs + 20);
    ctx.drawImage(qrImg, qx, qy, qs, qs);
    ctx.fillStyle = '#64748b';
    ctx.font = '400 26px Vazirmatn, Tahoma, sans-serif';
    ctx.textAlign = 'center';
    ctx.direction = 'rtl';
    ctx.fillText('اسکن برای استعلام', qx + qs / 2, qy + qs + 22);
  } catch {
    /* QR best-effort */
  }

  ctx.restore();

  // border
  ctx.beginPath();
  ctx.roundRect(2, 2, W - 4, H - 4, r);
  ctx.strokeStyle = NAVY;
  ctx.lineWidth = 4;
  ctx.stroke();

  return canvas;
}

export async function cardToPdfBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  const { PDFDocument } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  const pngBytes = await canvasToPngBlob(canvas).then((b) => b.arrayBuffer());
  const img = await pdf.embedPng(pngBytes);
  const page = pdf.addPage([CARD_PDF_WIDTH, CARD_PDF_HEIGHT]); // 85.6 × 54 mm in points
  page.drawImage(img, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() });
  const bytes = await pdf.save();
  return new Blob([bytes.slice().buffer as ArrayBuffer], { type: 'application/pdf' });
}
