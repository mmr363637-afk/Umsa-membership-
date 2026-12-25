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
});
