import { useEffect, useMemo, useState } from 'react';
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
  const [issueForm, setIssueForm] = useState({ member_id: '', expiry: '' });
  const [revokeTarget, setRevokeTarget] = useState<MembershipCard | null>(null);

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
      return cards.filter((card) => {
        const member = members.find((item) => item.id === card.member_id);
        return member ? member.id === profile.member_id || sharesProfileCommittee(profile, member) : false;
      });
    }
    return cards;
  }, [cards, members, profile]);

  const memberOf = (card: MembershipCard) => members.find((m) => m.id === card.member_id);

  const renderOne = async (card: MembershipCard) => {
    const member = memberOf(card);
    if (!member) throw new Error('عضو یافت نشد');
    const memberCommittees = committeeIdsOf(member)
      .map((id) => committeesById.get(id))
      .filter((committee): committee is Committee => Boolean(committee));
    const primaryCommittee = memberCommittees[0];
    return renderCard({
      member,
      committeeName: memberCommittees.map((committee) => committee.name).join('، '),
      committeeNameFa: memberCommittees.map((committee) => committee.name_fa).join('، '),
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
    setBusy('issue');
    try {
      await issueCard(member.id, issueForm.expiry || addDaysIso(365));
      toast('کارت عضویت صادر شد');
      setIssueOpen(false);
      setIssueForm({ member_id: '', expiry: '' });
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در صدور کارت', 'error');
    } finally {
      setBusy(null);
    }
  };

  const doRevoke = async () => {
    const member = revokeTarget ? memberOf(revokeTarget) : undefined;
    if (!revokeTarget || !member || !canIssue || !canManageMember(profile, member)) return;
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

  const membersWithoutCard = useMemo(
    () => visibleMembers.filter((m) => !cards.some((c) => c.member_id === m.id && c.status === 'active')),
    [visibleMembers, cards],
  );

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
          {canIssue && <Button onClick={() => setIssueOpen(true)}><Plus className="h-4 w-4" /> صدور کارت</Button>}
        </div>
      </div>

      {visibleCards.length === 0 ? (
        <EmptyState
          title="کارتی صادر نشده است"
          description="برای هر عضو یک کارت عضویت دیجیتال با QR Code اختصاصی صادر کنید."
          action={canIssue ? <Button onClick={() => setIssueOpen(true)}><Plus className="h-4 w-4" /> صدور کارت</Button> : undefined}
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
                          {canIssue && c.status === 'active' && (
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

      <Modal open={issueOpen} onClose={() => setIssueOpen(false)} title="صدور کارت عضویت">
        <form onSubmit={doIssue} className="space-y-4">
          <Field label="عضو *">
            <Select value={issueForm.member_id} onChange={(e) => setIssueForm({ ...issueForm, member_id: e.target.value })} required>
              <option value="">انتخاب کنید</option>
              {membersWithoutCard.map((m) => (
                <option key={m.id} value={m.id}>{m.first_name} {m.last_name} — {m.membership_number}</option>
              ))}
            </Select>
          </Field>
          <Field label="تاریخ اعتبار (خالی = یک سال)">
            <Input type="date" value={issueForm.expiry} onChange={(e) => setIssueForm({ ...issueForm, expiry: e.target.value })} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setIssueOpen(false)}>انصراف</Button>
            <Button type="submit" loading={busy === 'issue'}>صدور کارت</Button>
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
