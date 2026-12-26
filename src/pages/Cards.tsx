import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Ban, CreditCard, Download, FileArchive, Plus } from 'lucide-react';
import { Badge, Button, Card, ConfirmDialog, EmptyState, Field, Input, Modal, Select, Spinner, toast } from '../components/ui';
import { issueCard, listCards, listCommittees, listMembers, updateCard } from '../lib/db';
import type { Committee, Member, MembershipCard } from '../lib/types';
import { addDaysIso, downloadBlob, safeFilename, toFaDigits, toJalali } from '../lib/utils';
import { CARD_PDF_HEIGHT, CARD_PDF_WIDTH, cardToPdfBlob, renderCard } from '../lib/card';
import { batchToPngZip, canvasToPngBlob } from '../lib/certificate';
import { useAuthStore } from '../store/authStore';
import { can, canManageMember, committeeIdsOf, sharesProfileCommittee } from '../lib/permissions';

export default function Cards() {
  const { profile } = useAuthStore();
  const canIssue = can(profile, 'cards.issue')
    && (profile?.role !== 'committee_head' || committeeIdsOf(profile).length > 0);
  const [cards, setCards] = useState<MembershipCard[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [committeesById, setCommitteesById] = useState<Map<string, Committee>>(new Map());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [issueOpen, setIssueOpen] = useState(false);
  const [issueForm, setIssueForm] = useState({ member_id: '', committee_id: '', expiry: '' });
  const [revokeTarget, setRevokeTarget] = useState<MembershipCard | null>(null);
  const [searchParams] = useSearchParams();
  const handledQueryMember = useRef<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [c, m, committees] = await Promise.all([listCards(), listMembers(), listCommittees()]);
      setCards(c);
      setMembers(m);
      setCommitteesById(new Map(committees.map((x) => [x.id, x])));
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در بارگذاری', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const visibleCards = useMemo(() => {
    if (profile?.role === 'member') return cards.filter((c) => c.member_id === profile.member_id);
    if (profile?.role === 'committee_head') {
      const profileSectionIds = committeeIdsOf(profile);
      return cards.filter((card) => {
        const member = members.find((item) => item.id === card.member_id);
        if (!member) return false;
        if (member.id === profile.member_id) return true;
        if (!sharesProfileCommittee(profile, member)) return false;
        if (card.committee_id) return profileSectionIds.includes(card.committee_id);
        // Legacy general cards keep their member-level scope.
        return true;
      });
    }
    return cards;
  }, [cards, members, profile]);

  const memberOf = (card: MembershipCard) => members.find((m) => m.id === card.member_id);

  const sectionsOf = (member: Member): Committee[] => committeeIdsOf(member)
    .map((id) => committeesById.get(id))
    .filter((committee): committee is Committee => Boolean(committee));

  const hasActiveCard = (memberId: string, committeeId: string | null): boolean => cards.some((card) =>
    card.member_id === memberId && card.status === 'active' && (card.committee_id ?? null) === committeeId);

  const manageableSectionsOf = (member: Member): Committee[] => {
    const sections = sectionsOf(member);
    if (profile?.role !== 'committee_head') return sections;
    const profileSectionIds = committeeIdsOf(profile);
    return sections.filter((section) => profileSectionIds.includes(section.id));
  };
  const issuableSections = (member: Member): Committee[] => manageableSectionsOf(member);
  const availableSections = (member: Member): Committee[] => issuableSections(member)
    .filter((committee) => !hasActiveCard(member.id, committee.id));
  const canManageCard = (card: MembershipCard): boolean => {
    const member = memberOf(card);
    if (!canIssue || !member || !canManageMember(profile, member)) return false;
    return profile?.role !== 'committee_head'
      || !card.committee_id
      || committeeIdsOf(profile).includes(card.committee_id);
  };

  const cardSectionName = (card: MembershipCard): string => {
    const committee = card.committee_id ? committeesById.get(card.committee_id) : undefined;
    if (committee) return `${committee.name} — ${committee.name_fa}`;
    if (card.committee_id) return 'بخش نامعتبر';
    const member = memberOf(card);
    return member && sectionsOf(member).length > 0
      ? `عمومی (${sectionsOf(member).map((section) => section.name).join('، ')})`
      : 'عمومی';
  };

  const renderOne = async (card: MembershipCard) => {
    const member = memberOf(card);
    if (!member) throw new Error('عضو یافت نشد');
    const memberCommittees = sectionsOf(member);
    const cardCommittee = card.committee_id ? committeesById.get(card.committee_id) : undefined;
    // A section card uses only that section's branding. Null is retained for
    // legacy general cards and shows all of the member's sections.
    const displayedCommittees = card.committee_id
      ? (cardCommittee ? [cardCommittee] : [])
      : memberCommittees;
    const primaryCommittee = displayedCommittees[0];
    return renderCard({
      member,
      committeeName: displayedCommittees.map((committee) => committee.name).join('، ') || 'UMSA',
      committeeNameFa: displayedCommittees.map((committee) => committee.name_fa).join('، '),
      committeeColor: primaryCommittee?.color,
      cardCode: card.code,
      expiryDate: card.expiry_date,
    });
  };

  const downloadPdf = async (card: MembershipCard) => {
    setBusy(card.id);
    try {
      const canvas = await renderOne(card);
      const member = memberOf(card);
      downloadBlob(await cardToPdfBlob(canvas), `کارت-عضویت-${safeFilename(member ? `${member.first_name}-${member.last_name}` : card.code)}.pdf`);
      toast('کارت دانلود شد');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در ساخت کارت', 'error');
    } finally {
      setBusy(null);
    }
  };

  const downloadPng = async (card: MembershipCard) => {
    setBusy(card.id);
    try {
      const canvas = await renderOne(card);
      const member = memberOf(card);
      downloadBlob(await canvasToPngBlob(canvas), `کارت-عضویت-${safeFilename(member ? `${member.first_name}-${member.last_name}` : card.code)}.png`);
      toast('تصویر کارت دانلود شد');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در ساخت کارت', 'error');
    } finally {
      setBusy(null);
    }
  };

  const downloadBatchPdf = async () => {
    const chosen = visibleCards.filter((c) => selected.has(c.id));
    if (chosen.length === 0) {
      toast('کارتی انتخاب نشده است', 'error');
      return;
    }
    setBusy('batch');
    try {
      const { PDFDocument } = await import('pdf-lib');
      const pdf = await PDFDocument.create();
      for (const card of chosen) {
        const canvas = await renderOne(card);
        const png = await canvasToPngBlob(canvas).then((b) => b.arrayBuffer());
        const img = await pdf.embedPng(png);
        const page = pdf.addPage([CARD_PDF_WIDTH, CARD_PDF_HEIGHT]);
        page.drawImage(img, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() });
      }
      const bytes = await pdf.save();
      downloadBlob(new Blob([bytes.slice().buffer as ArrayBuffer], { type: 'application/pdf' }), 'umsa-membership-cards.pdf');
      toast(`${toFaDigits(chosen.length)} کارت آماده شد`);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در ساخت فایل گروهی', 'error');
    } finally {
      setBusy(null);
    }
  };

  const downloadBatchImages = async () => {
    const chosen = visibleCards.filter((c) => selected.has(c.id));
    if (chosen.length === 0) {
      toast('کارتی انتخاب نشده است', 'error');
      return;
    }
    setBusy('batch');
    try {
      const items = [];
      for (const card of chosen) {
        const canvas = await renderOne(card);
        const member = memberOf(card);
        items.push({
          canvas,
          filename: `کارت-عضویت-${safeFilename(member ? `${member.first_name}-${member.last_name}` : card.code)}.png`,
        });
      }
      downloadBlob(await batchToPngZip(items), 'umsa-membership-cards-images.zip');
      toast(`${toFaDigits(chosen.length)} تصویر کارت آماده شد`);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در ساخت فایل گروهی', 'error');
    } finally {
      setBusy(null);
    }
  };

  const doIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    const member = visibleMembers.find((m) => m.id === issueForm.member_id);
    if (!canIssue || !member || !canManageMember(profile, member)) {
      toast('عضو را در محدوده دسترسی خود انتخاب کنید', 'error');
      return;
    }
    const allMemberSections = sectionsOf(member);
    const memberSections = manageableSectionsOf(member);
    const selectedSection = issueForm.committee_id || null;
    if (allMemberSections.length > 0 && (!selectedSection || !memberSections.some((section) => section.id === selectedSection))) {
      toast('کمیته، کارگروه یا نشریه موردنظر را انتخاب کنید یا به آن دسترسی نداشته باشید', 'error');
      return;
    }
    if (allMemberSections.length === 0 && selectedSection) {
      toast('این عضو به هیچ کمیته یا بخش دیگری متصل نیست', 'error');
      return;
    }
    setBusy('issue');
    try {
      const card = await issueCard(member.id, issueForm.expiry || addDaysIso(365), selectedSection);
      const sectionName = selectedSection ? committeesById.get(selectedSection)?.name : 'عمومی';
      toast(`کارت ${sectionName} برای ${member.first_name} ${member.last_name} صادر شد (${card.code})`);
      setIssueOpen(false);
      setIssueForm({ member_id: '', committee_id: '', expiry: '' });
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در صدور کارت', 'error');
    } finally {
      setBusy(null);
    }
  };

  const doRevoke = async () => {
    const member = revokeTarget ? memberOf(revokeTarget) : undefined;
    if (!revokeTarget || !member || !canManageCard(revokeTarget)) return;
    try {
      await updateCard(revokeTarget.id, { status: 'revoked' });
      toast('کارت باطل شد');
      setRevokeTarget(null);
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا', 'error');
    }
  };

  const toggleSelect = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const visibleMembers = useMemo(() => {
    if (profile?.role === 'committee_head') {
      return members.filter((member) => member.id === profile.member_id || sharesProfileCommittee(profile, member));
    }
    if (profile?.role === 'member') return members.filter((m) => m.id === profile.member_id);
    return members;
  }, [members, profile]);

  const membersWithIssuableCards = useMemo(
    () => visibleMembers.filter((member) => {
      if (!canManageMember(profile, member)) return false;
      const allSections = sectionsOf(member);
      const sections = issuableSections(member);
      if (allSections.length > 0 && sections.length === 0) return false;
      if (sections.length === 0) return !hasActiveCard(member.id, null);
      // Active sections remain selectable so their expiry date can be renewed
      // without creating a second active card for the same member/section.
      return true;
    }),
    [visibleMembers, cards, committeesById, profile],
  );

  const openIssue = (memberId = '') => {
    const member = visibleMembers.find((item) => item.id === memberId);
    const sections = member ? issuableSections(member) : [];
    const available = member ? availableSections(member) : [];
    setIssueForm({
      member_id: memberId,
      committee_id: member && sectionsOf(member).length === 0 ? '' : (available[0] ?? sections[0])?.id ?? '',
      expiry: '',
    });
    setIssueOpen(true);
  };

  // Profile pages can link here with ?member=<id> to choose a specific
  // committee/workgroup/publication instead of issuing only one generic card.
  useEffect(() => {
    const memberId = searchParams.get('member');
    if (!memberId || loading || handledQueryMember.current === memberId) return;
    handledQueryMember.current = memberId;
    if (visibleMembers.some((member) => member.id === memberId)) openIssue(memberId);
  }, [searchParams, loading, visibleMembers]);

  const issueMember = visibleMembers.find((member) => member.id === issueForm.member_id);
  const issueMemberHasSections = issueMember ? sectionsOf(issueMember).length > 0 : false;
  const issueAvailableSections = issueMember ? issuableSections(issueMember) : [];

  if (loading) return <div className="flex justify-center py-20"><Spinner /></div>;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-umsa-navy">کارت‌های عضویت</h1>
          <p className="mt-1 text-sm text-slate-500">{toFaDigits(visibleCards.length)} کارت — {toFaDigits(selected.size)} انتخاب‌شده</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={downloadBatchPdf} loading={busy === 'batch'} disabled={selected.size === 0}>
            <FileArchive className="h-4 w-4" /> دانلود گروهی PDF
          </Button>
          <Button variant="secondary" onClick={downloadBatchImages} loading={busy === 'batch'} disabled={selected.size === 0}>
            <Download className="h-4 w-4" /> تصاویر گروهی ZIP
          </Button>
          {canIssue && <Button onClick={() => openIssue()}><Plus className="h-4 w-4" /> صدور کارت</Button>}
        </div>
      </div>

      {visibleCards.length === 0 ? (
        <EmptyState
          title="کارتی صادر نشده است"
          description="برای هر عضو و هر کمیته، کارگروه یا نشریه یک کارت جداگانه با QR Code اختصاصی صادر کنید."
          action={canIssue ? <Button onClick={() => openIssue()}><Plus className="h-4 w-4" /> صدور کارت</Button> : undefined}
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[850px] text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50 text-right text-xs text-slate-500">
                  <th className="px-4 py-3">
                    <input
                      type="checkbox"
                      checked={selected.size === visibleCards.length && visibleCards.length > 0}
                      onChange={() => setSelected(selected.size === visibleCards.length ? new Set() : new Set(visibleCards.map((c) => c.id)))}
                      className="h-4 w-4 accent-umsa-teal"
                    />
                  </th>
                  <th className="px-4 py-3 font-medium">عضو</th>
                  <th className="px-4 py-3 font-medium">کمیته / کارگروه / نشریه</th>
                  <th className="px-4 py-3 font-medium">کد کارت</th>
                  <th className="px-4 py-3 font-medium">تاریخ صدور</th>
                  <th className="px-4 py-3 font-medium">اعتبار تا</th>
                  <th className="px-4 py-3 font-medium">وضعیت</th>
                  <th className="px-4 py-3 font-medium">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {visibleCards.map((c) => {
                  const member = memberOf(c);
                  return (
                    <tr key={c.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <input type="checkbox" checked={selected.has(c.id)} onChange={() => toggleSelect(c.id)} className="h-4 w-4 accent-umsa-teal" />
                      </td>
                      <td className="px-4 py-3 font-bold text-slate-800">
                        {member ? `${member.first_name} ${member.last_name}` : '—'}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">{cardSectionName(c)}</td>
                      <td className="px-4 py-3 font-mono text-xs text-umsa-tealDark" dir="ltr">{c.code}</td>
                      <td className="px-4 py-3 text-slate-600">{toJalali(c.issued_at)}</td>
                      <td className="px-4 py-3 text-slate-600">{toJalali(c.expiry_date)}</td>
                      <td className="px-4 py-3">
                        <Badge color={c.status === 'active' ? '#059669' : c.status === 'revoked' ? '#dc2626' : '#d97706'}>
                          {c.status === 'active' ? 'فعال' : c.status === 'revoked' ? 'باطل‌شده' : 'منقضی'}
                        </Badge>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex gap-1">
                          <button onClick={() => downloadPdf(c)} disabled={busy === c.id} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-umsa-teal" title="دانلود PDF">
                            <Download className="h-4 w-4" />
                          </button>
                          <button onClick={() => downloadPng(c)} disabled={busy === c.id} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-umsa-teal" title="دانلود تصویر">
                            <CreditCard className="h-4 w-4" />
                          </button>
                          {canManageCard(c) && c.status === 'active' && (
                            <button onClick={() => setRevokeTarget(c)} className="rounded-lg p-2 text-slate-500 hover:bg-red-50 hover:text-red-600" title="ابطال">
                              <Ban className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal open={issueOpen} onClose={() => setIssueOpen(false)} title="صدور کارت عضویت برای هر بخش">
        <form onSubmit={doIssue} className="space-y-4">
          <Field label="عضو *">
            <Select
              value={issueForm.member_id}
              onChange={(e) => {
                const memberId = e.target.value;
                const member = visibleMembers.find((item) => item.id === memberId);
                const sections = member ? issuableSections(member) : [];
                const available = member ? availableSections(member) : [];
                setIssueForm({
                  ...issueForm,
                  member_id: memberId,
                  committee_id: member && sectionsOf(member).length === 0 ? '' : (available[0] ?? sections[0])?.id ?? '',
                });
              }}
              required
            >
              <option value="">انتخاب کنید</option>
              {membersWithIssuableCards.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.first_name} {member.last_name} — {member.membership_number}
                </option>
              ))}
            </Select>
          </Field>
          {issueMember && (
            <Field
              label="کمیته / کارگروه / نشریه *"
              hint="هر بخش کارت مستقل خود را دارد؛ با صدور کارت دیگر بخش‌ها، کارت این بخش تغییر نمی‌کند."
            >
              <Select
                value={issueForm.committee_id}
                onChange={(e) => setIssueForm({ ...issueForm, committee_id: e.target.value })}
                required={issueMemberHasSections}
              >
                {!issueMemberHasSections && <option value="">کارت عمومی</option>}
                {issueAvailableSections.map((section) => (
                  <option key={section.id} value={section.id}>
                    {section.name} — {section.name_fa}{hasActiveCard(issueMember.id, section.id) ? ' (کارت فعال؛ تمدید تاریخ)' : ''}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {issueMember && issueMemberHasSections && issueAvailableSections.length === 0 && (
            <p className="text-sm text-amber-700">برای بخش‌های در دسترس این عضو کارت فعال وجود دارد یا دسترسی به بخش‌ها محدود است.</p>
          )}
          <Field label="تاریخ اعتبار (خالی = یک سال)">
            <Input type="date" value={issueForm.expiry} onChange={(e) => setIssueForm({ ...issueForm, expiry: e.target.value })} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setIssueOpen(false)}>انصراف</Button>
            <Button type="submit" loading={busy === 'issue'} disabled={Boolean(issueMember && issueMemberHasSections && issueAvailableSections.length === 0)}>صدور کارت</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={!!revokeTarget}
        onClose={() => setRevokeTarget(null)}
        onConfirm={doRevoke}
        title="ابطال کارت"
        message="این کارت عضویت باطل شود؟ پس از ابطال، صفحه استعلام آن نامعتبر خواهد بود."
        confirmLabel="ابطال"
      />
    </div>
  );
}
