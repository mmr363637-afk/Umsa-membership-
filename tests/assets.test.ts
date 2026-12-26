import { describe, expect, it } from 'vitest';
import { committeeBrand, committeeCode, committeeLogoUrl } from '../src/lib/assets';
import { buildSeedState } from '../src/lib/seed';

describe('official committee artwork', () => {
  it('resolves stored codes and Drive labels to distinct candidate PNGs', () => {
    const codes = ['SCOME', 'SCOPH', 'SCORA', 'SCORP', 'SCOR', 'PR', 'SPARKS', 'CAPACITY', 'AVECINA'];
    const urls = codes.map((code) => committeeLogoUrl(code));
    expect(urls.every(Boolean)).toBe(true);
    expect(new Set(urls).size).toBe(codes.length);
    expect(committeeLogoUrl('SCOME — آموزش پزشکی')).toContain('/logos/committees/scome.png');
    expect(committeeLogoUrl('SPARK — UMSA Working Group')).toContain('/logos/committees/sparks.png');
    expect(committeeLogoUrl('CAPACITY BUILDING — UMSA Working Group')).toContain('/logos/committees/capacity.png');
    expect(committeeLogoUrl('PUBLIC RELATIONS — UMSA Working Group')).toContain('/logos/committees/pr.png');
    // These four mappings are the owner-confirmed ones; the other candidate
    // mappings remain subject to explicit confirmation. PUB is only a legacy alias.
    expect(committeeLogoUrl('SCOPH')).toContain('/logos/committees/scoph.png');
    expect(committeeLogoUrl('SCORA')).toContain('/logos/committees/scora.png');
    expect(committeeLogoUrl('SCORP')).toContain('/logos/committees/scorp.png');
    expect(committeeLogoUrl('AVECINA')).toContain('/logos/committees/avecina.png');
    expect(committeeLogoUrl('PUB')).toContain('/logos/committees/avecina.png');
    expect(committeeCode('PUB')).toBe('AVECINA');
  });

  it('uses the reference SCOME palette and a safe custom fallback', () => {
    expect(committeeBrand('SCOME').body).toBe('#797DD5');
    expect(committeeBrand('SCOPH').color).toBe('#F67C3D');
    expect(committeeBrand('UNKNOWN', '#123456').header).toBe('#123456');
    expect(committeeCode('not a registered section')).toBeNull();
  });

  it('uses the corrected SCORA, SCORP and SCOR names', () => {
    const state = buildSeedState();
    const byCode = (code: string) => state.committees.find((committee) => committee.name === code);
    expect(byCode('SCORA')?.name_fa).toBe('سلامت جنسی');
    expect(byCode('SCORP')?.name_fa).toBe('صلح');
    expect(byCode('SCOR')?.name_fa).toBe('پژوهش');
    expect(byCode('SCORA')?.description).toContain('Standing Committee on Sexual and Reproductive Health');
    expect(byCode('SCORP')?.description).toContain('Standing Committee on Human Rights and Peace');
    expect(byCode('SCOR')?.description).toContain('Standing Committee on Research Exchange');
    expect(committeeBrand('SCORA').subtitle).toBe('Sexual & reproductive health');
    expect(committeeBrand('SCORP').subtitle).toBe('Human rights & peace');
    expect(committeeBrand('SCOR').subtitle).toBe('Research exchange');
  });

  it('keeps SPARK and Capacity Building as separate demo sections', () => {
    const state = buildSeedState();
    const sparks = state.committees.find((committee) => committee.name === 'SPARKS');
    const capacity = state.committees.find((committee) => committee.name === 'CAPACITY');
    expect(sparks).toBeDefined();
    expect(capacity).toBeDefined();
    expect(sparks?.id).not.toBe(capacity?.id);
    expect(sparks?.name_fa).not.toBe(capacity?.name_fa);
  });
});
