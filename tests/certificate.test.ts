import { describe, expect, it } from 'vitest';
import { applyVariables, type CertificateVariables } from '../src/lib/certificate';
import { defaultTemplates } from '../src/lib/seed';

const vars: CertificateVariables = {
  first_name: 'Mahdi',
  last_name: 'Mohammad Rahimi',
  full_name: 'Mahdi Mohammad Rahimi',
  activity_title: 'Emergency Crash Cart & Resuscitation Preparedness Workshop',
  date: '23/06/2026',
  issue_date: '23/06/2026',
  role: 'Participant',
  duration: '8',
  committee: 'SCOME',
  location: 'Urmia',
  code: 'UMSA-TEST',
  letter_number: '49055',
  membership_number: 'UMSA-001',
};

describe('certificate branding', () => {
  it('keeps the letter number independent from the verification code', () => {
    expect(applyVariables('{{letter_number}} | {{code}}', vars)).toBe('49055 | UMSA-TEST');
  });

  it('provides English default templates with the sample signature arrangement', () => {
    const templates = defaultTemplates();
    expect(templates).toHaveLength(3);
    for (const template of templates) {
      const texts = template.layout.blocks.map((b) => b.text);
      expect(texts).toContain('CERTIFICATE');
      expect(texts).toContain('{{letter_number}}');
      expect(texts).toContain('Dr. Jamile amirzadeh');
      expect(texts).not.toContain('133/45/403');
      expect(template.layout.blocks).toHaveLength(template.type === 'instructor' ? 11 : 13);
      if (template.type === 'instructor') {
        expect(texts).not.toContain('Mahdi Mohammad Rahimi');
        expect(texts).not.toContain('Secretary of the UMSA');
      } else {
        expect(texts).toContain('Mahdi Mohammad Rahimi');
        expect(texts).toContain('Secretary of the UMSA');
      }
      for (const block of template.layout.blocks) {
        expect(block.text).not.toMatch(/[\u0600-\u06FF]/);
      }
    }
  });

  it('uses the editable English recipient and never falls back to Persian in English variables', () => {
    const englishVars = {
      ...vars,
      first_name: 'مهدی',
      last_name: 'محمد رحیمی',
      full_name: 'مهدی محمد رحیمی',
      first_name_en: 'Mahdi',
      last_name_en: 'Mohammad Rahimi',
      full_name_en: 'Mahdi Mohammad Rahimi',
    };
    expect(applyVariables('{{full_name_en}}', englishVars)).toBe('Mahdi Mohammad Rahimi');
    expect(applyVariables('{{full_name_en}}', { ...englishVars, full_name_en: '' })).toBe('');
    expect(applyVariables('{{full_name_en}}', { ...vars, full_name: 'Legacy Latin Name' })).toBe('Legacy Latin Name');
  });

  it('centers the recipient below the introduction without overlapping the body', () => {
    for (const template of defaultTemplates()) {
      const recipient = template.layout.blocks.find((block) => block.text === '{{full_name_en}}');
      expect(recipient).toBeDefined();
      expect(recipient).toMatchObject({ x: 3.3, y: 45, width: 84, font_size: 84, align: 'center' });
      expect(recipient!.y).toBeGreaterThan(37.5);
      const firstBody = template.layout.blocks.find((block) => block.text.startsWith('has successfully')
        || block.text.startsWith('This certificate is presented')
        || block.text.startsWith('This certificate is proudly'));
      const recipientBottom = recipient!.y + recipient!.font_size * recipient!.line_height / 1754 * 100;
      expect(recipientBottom).toBeLessThan(firstBody!.y);
    }
  });
});
