// ─── Membership card rendering ───────────────────────────────────────────────
// Portrait 4:5 canvas following the supplied UMSA/SCOME reference card.
// The same canvas is used for single and batch PNG/PDF exports.

import type { Member } from './types';
import { assetUrl, committeeBrand, committeeCode, committeeLogoUrl } from './assets';
import { loadImage, toJalaliShort } from './utils';
import { verifyMemberUrl } from './supabase';
import { canvasToPngBlob } from './certificate';

export const CARD_W = 1400;
export const CARD_H = 1750;
const BASE_W = 900;
const BASE_H = 1125;

// Keep the reference's 4:5 ratio while retaining the existing card width.
export const CARD_PDF_WIDTH = (85.6 / 25.4) * 72;
export const CARD_PDF_HEIGHT = CARD_PDF_WIDTH * (CARD_H / CARD_W);

const NAVY = '#16324F';
const INK = '#111827';
const FONT = 'Vazirmatn, Tahoma, sans-serif';
const LATIN_FONT = 'Arial, Vazirmatn, Tahoma, sans-serif';

async function ensureFonts() {
  try {
    await Promise.all([
      document.fonts.load('400 40px Vazirmatn'),
      document.fonts.load('700 40px Vazirmatn'),
      document.fonts.load('900 40px Vazirmatn'),
    ]);
    await document.fonts.ready;
  } catch {
    /* System fonts remain a usable fallback. */
  }
}

export interface CardData {
  member: Member;
  /** Committee/workgroup/publication code, or a CODE — Persian name label. */
  committeeName: string;
  /** Optional Persian name, kept separate for clean canvas bidi rendering. */
  committeeNameFa?: string;
  /** Stored committee color is used only for an unregistered custom section. */
  committeeColor?: string;
  cardCode: string;
  expiryDate: string; // ISO
}

/** Prefer the editable Latin name on the Latin-labelled card; retain old rows. */
export function membershipCardDisplayName(member: Member): string {
  const englishName = [member.first_name_en, member.last_name_en]
    .filter((part): part is string => Boolean(part?.trim()))
    .join(' ')
    .trim();
  return englishName || `${member.first_name} ${member.last_name}`.trim();
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function polygon(ctx: CanvasRenderingContext2D, points: Array<[number, number]>) {
  ctx.beginPath();
  points.forEach(([x, y], index) => {
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.closePath();
}

function drawImageContain(ctx: CanvasRenderingContext2D, image: HTMLImageElement, x: number, y: number, w: number, h: number) {
  if (!image.width || !image.height) return;
  const scale = Math.min(w / image.width, h / image.height);
  const dw = image.width * scale;
  const dh = image.height * scale;
  ctx.drawImage(image, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}

function drawImageCover(ctx: CanvasRenderingContext2D, image: HTMLImageElement, x: number, y: number, w: number, h: number) {
  if (!image.width || !image.height) return;
  const scale = Math.max(w / image.width, h / image.height);
  const dw = image.width * scale;
  const dh = image.height * scale;
  ctx.drawImage(image, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}

function drawFittedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  size: number,
  weight: '400' | '700' | '900' = '400',
  family = LATIN_FONT,
  align: 'left' | 'center' | 'right' = 'center',
  direction: 'ltr' | 'rtl' = 'ltr',
  color = INK,
) {
  let value = text.trim() || '—';
  let fontSize = size;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'top';
  ctx.direction = direction;
  do {
    ctx.font = `${weight} ${fontSize}px ${family}`;
    if (ctx.measureText(value).width <= maxWidth || fontSize <= 12) break;
    fontSize -= 1;
  } while (fontSize > 12);
  if (ctx.measureText(value).width > maxWidth) {
    let shortened = value;
    while (shortened.length > 1 && ctx.measureText(`${shortened}…`).width > maxWidth) {
      shortened = shortened.slice(0, -1);
    }
    value = `${shortened}…`;
  }
  ctx.fillText(value, x, y);
}

async function optionalImage(src?: string | null): Promise<HTMLImageElement | null> {
  if (!src) return null;
  try {
    return await loadImage(src);
  } catch {
    return null;
  }
}

function hasPersian(value: string): boolean {
  return /[\u0600-\u06FF]/.test(value);
}

function drawBadge(ctx: CanvasRenderingContext2D, cx: number, cy: number, label: string, color: string) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Person outline.
  ctx.beginPath();
  ctx.arc(cx, cy - 34, 13, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - 25, cy + 1);
  ctx.quadraticCurveTo(cx - 23, cy - 20, cx, cy - 20);
  ctx.quadraticCurveTo(cx + 23, cy - 20, cx + 25, cy + 1);
  ctx.stroke();

  // Ribbon/badge outline, similar to the reference rather than a copied CEO mark.
  polygon(ctx, [
    [cx - 48, cy + 2], [cx - 35, cy + 12], [cx - 35, cy + 48],
    [cx - 48, cy + 40], [cx - 48, cy + 2],
  ]);
  ctx.stroke();
  polygon(ctx, [
    [cx + 48, cy + 2], [cx + 35, cy + 12], [cx + 35, cy + 48],
    [cx + 48, cy + 40], [cx + 48, cy + 2],
  ]);
  ctx.stroke();
  roundedRect(ctx, cx - 42, cy + 10, 84, 38, 3);
  ctx.stroke();
  drawFittedText(
    ctx,
    label,
    cx,
    cy + 18,
    78,
    17,
    '700',
    LATIN_FONT,
    'center',
    hasPersian(label) ? 'rtl' : 'ltr',
    color,
  );
  ctx.restore();
}

function drawContactLine(ctx: CanvasRenderingContext2D, label: string, value: string, y: number) {
  drawFittedText(ctx, `${label} : ${value || '—'}`, 450, y, 680, 25, '400', LATIN_FONT, 'center', 'ltr', '#111111');
}

function drawFooterLogo(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement | null,
  x: number,
  y: number,
  w: number,
  h: number,
  fallback: string,
) {
  roundedRect(ctx, x, y, w, h, 12);
  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  ctx.fill();
  if (image) {
    drawImageContain(ctx, image, x + 8, y + 8, w - 16, h - 16);
  } else {
    drawFittedText(ctx, fallback, x + w / 2, y + h / 2 - 10, w - 20, 18, '700', LATIN_FONT, 'center', 'ltr', NAVY);
  }
}

export async function renderCard(data: CardData): Promise<HTMLCanvasElement> {
  await ensureFonts();
  const fullName = membershipCardDisplayName(data.member);
  const canvas = document.createElement('canvas');
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext('2d')!;
  const brand = committeeBrand(data.committeeName, data.committeeColor);
  const code = committeeCode(data.committeeName) ?? 'UMSA';
  const displayCode = code === 'CAPACITY' ? 'CAPACITY BUILDING' : code === 'SPARKS' ? 'SPARK' : code;
  const [committeeLogo, umsaLogo, universityLogo, avatar] = await Promise.all([
    optionalImage(committeeLogoUrl(data.committeeName)),
    optionalImage(assetUrl('/logos/umsa.png')),
    optionalImage(assetUrl('/logos/university.png')),
    optionalImage(data.member.avatar_url),
  ]);

  ctx.save();
  ctx.scale(CARD_W / BASE_W, CARD_H / BASE_H);
  roundedRect(ctx, 0, 0, BASE_W, BASE_H, 24);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.clip();

  // Reference-inspired navy header and light body.
  ctx.fillStyle = brand.header;
  ctx.fillRect(0, 0, BASE_W, 200);
  ctx.fillStyle = brand.body;
  ctx.fillRect(0, 200, BASE_W, BASE_H - 200);

  // Angular side bands and the central hexagon reproduce the reference's
  // geometry without embedding any personal sample image.
  ctx.fillStyle = brand.header;
  polygon(ctx, [[0, 300], [260, 500], [260, 570], [0, 370]]);
  ctx.fill();
  polygon(ctx, [[900, 300], [640, 500], [640, 570], [900, 370]]);
  ctx.fill();
  ctx.save();
  ctx.globalAlpha = 0.45;
  ctx.strokeStyle = brand.color;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(0, 292);
  ctx.lineTo(252, 488);
  ctx.moveTo(900, 292);
  ctx.lineTo(648, 488);
  ctx.stroke();
  ctx.restore();

  // Official entity logo on a light plate keeps dark artwork legible.
  roundedRect(ctx, 45, 32, 195, 155, 18);
  ctx.fillStyle = 'rgba(255,255,255,0.94)';
  ctx.fill();
  if (committeeLogo) {
    drawImageContain(ctx, committeeLogo, 57, 44, 171, 131);
  } else {
    drawFittedText(ctx, displayCode.slice(0, 2), 142, 82, 160, 54, '900', LATIN_FONT, 'center', 'ltr', brand.color);
  }
  drawFittedText(ctx, displayCode, 275, 43, 580, 58, '900', LATIN_FONT, 'left', 'ltr', brand.headerText);
  drawFittedText(ctx, brand.subtitle, 278, 116, 570, 25, '700', LATIN_FONT, 'left', 'ltr', brand.headerText);
  if (data.committeeNameFa) {
    drawFittedText(ctx, data.committeeNameFa, 278, 153, 570, 19, '400', FONT, 'left', 'rtl', brand.headerText);
  }

  // Hexagonal photo frame.
  const outerHex: Array<[number, number]> = [[450, 200], [650, 320], [650, 525], [450, 655], [250, 525], [250, 320]];
  const middleHex: Array<[number, number]> = [[450, 215], [635, 330], [635, 515], [450, 640], [265, 515], [265, 330]];
  const photoHex: Array<[number, number]> = [[450, 235], [620, 340], [620, 505], [450, 620], [280, 505], [280, 340]];
  polygon(ctx, outerHex);
  ctx.fillStyle = brand.header;
  ctx.fill();
  polygon(ctx, middleHex);
  ctx.fillStyle = brand.body;
  ctx.fill();
  ctx.save();
  polygon(ctx, photoHex);
  ctx.clip();
  if (avatar) {
    drawImageCover(ctx, avatar, 280, 235, 340, 385);
  } else {
    ctx.fillStyle = brand.header;
    ctx.fillRect(270, 225, 360, 410);
    const initials = fullName.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('');
    drawFittedText(ctx, initials || 'UMSA', 450, 385, 230, 76, '900', FONT, 'center', hasPersian(initials) ? 'rtl' : 'ltr', '#FFFFFF');
  }
  ctx.restore();
  polygon(ctx, photoHex);
  ctx.strokeStyle = 'rgba(255,255,255,0.82)';
  ctx.lineWidth = 4;
  ctx.stroke();

  // Actual member position and entity code; no invented CEO/title is baked in.
  drawBadge(ctx, 90, 590, data.member.position || 'MEMBER', brand.header);
  drawBadge(ctx, 810, 590, code, brand.header);

  drawFittedText(
    ctx,
    fullName.toUpperCase(),
    450,
    675,
    680,
    43,
    '900',
    hasPersian(fullName) ? FONT : LATIN_FONT,
    'center',
    hasPersian(fullName) ? 'rtl' : 'ltr',
    '#111111',
  );

  // Contact fields follow the reference's ID/email/phone arrangement.
  drawContactLine(ctx, 'ID No', data.member.student_number || data.member.membership_number, 760);
  drawContactLine(ctx, 'E-mail', data.member.email, 815);
  drawContactLine(ctx, 'Phone', data.member.phone, 870);

  // Compact dynamic details retain membership, entry, entity and expiry data.
  roundedRect(ctx, 130, 910, 640, 62, 12);
  ctx.fillStyle = 'rgba(255,255,255,0.42)';
  ctx.fill();
  drawFittedText(ctx, `Membership No : ${data.member.membership_number || '—'}`, 145, 921, 285, 17, '400', LATIN_FONT, 'left', 'ltr', NAVY);
  drawFittedText(ctx, `Committee : ${code}`, 455, 921, 300, 17, '700', LATIN_FONT, 'left', 'ltr', NAVY);
  drawFittedText(ctx, `Entry year : ${data.member.entry_year || '—'}`, 145, 948, 285, 17, '400', LATIN_FONT, 'left', 'ltr', NAVY);
  drawFittedText(ctx, `Valid until : ${toJalaliShort(data.expiryDate)}`, 455, 948, 300, 17, '400', LATIN_FONT, 'left', 'ltr', NAVY);

  // Real association and university logos remain in the footer.
  drawFooterLogo(ctx, umsaLogo, 35, 1000, 155, 95, 'UMSA');
  drawFooterLogo(ctx, universityLogo, 710, 990, 155, 115, 'UNIVERSITY');

  // QR remains dynamic and points to the existing membership verification URL.
  try {
    const url = verifyMemberUrl(data.cardCode);
    const { default: QRCode } = await import('qrcode');
    const qrDataUrl = await QRCode.toDataURL(url, {
      width: 320,
      margin: 1,
      color: { dark: '#101828', light: '#FFFFFF' },
    });
    const qrImage = await loadImage(qrDataUrl);
    roundedRect(ctx, 390, 980, 120, 120, 10);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    drawImageContain(ctx, qrImage, 400, 985, 100, 100);
    drawFittedText(ctx, 'SCAN TO VERIFY', 450, 1098, 160, 9, '700', LATIN_FONT, 'center', 'ltr', NAVY);
  } catch {
    // A missing QR must not prevent PNG/PDF download of the rest of the card.
  }

  ctx.restore();

  ctx.save();
  ctx.scale(CARD_W / BASE_W, CARD_H / BASE_H);
  roundedRect(ctx, 2, 2, BASE_W - 4, BASE_H - 4, 22);
  ctx.strokeStyle = brand.header;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.restore();

  return canvas;
}

export async function cardToPdfBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  const { PDFDocument } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  const pngBytes = await canvasToPngBlob(canvas).then((b) => b.arrayBuffer());
  const img = await pdf.embedPng(pngBytes);
  const page = pdf.addPage([CARD_PDF_WIDTH, CARD_PDF_HEIGHT]); // 85.6 × 107 mm, portrait 4:5
  page.drawImage(img, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() });
  const bytes = await pdf.save();
  return new Blob([bytes.slice().buffer as ArrayBuffer], { type: 'application/pdf' });
}
