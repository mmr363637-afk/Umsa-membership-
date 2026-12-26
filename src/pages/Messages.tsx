import { useEffect, useMemo, useState } from 'react';
import { Check, CreditCard, MessageSquare, Plus, Send, X } from 'lucide-react';
import {
  Badge, Button, Card, CardHeader, EmptyState, Field, Modal, Select, Spinner, Textarea, toast,
} from '../components/ui';
import {
  createCardRequest, createMessage, listCards, listCardRequests, listCommittees, listMembers, listMessages, reviewCardRequest,
} from '../lib/db';
import type { AdminMessage, CardRequest, CardRequestStatus, Committee, Member, MembershipCard } from '../lib/types';
import { can, canManageMember, committeeIdsOf, sharesProfileCommittee } from '../lib/permissions';
import { toFaDigits, toJalali } from '../lib/utils';
import { useAuthStore } from '../store/authStore';

const STATUS_LABELS: Record<CardRequestStatus, string> = {
  pending: 'در انتظار بررسی',
  approved: 'تأییدشده',
  rejected: 'ردشده',
};

const STATUS_COLORS: Record<CardRequestStatus, string> = {
  pending: '#d97706',
  approved: '#059669',
  rejected: '#dc2626',
};

export default function Messages() {
  const { profile } = useAuthStore();
  const [requests, setRequests] = useState<CardRequest[]>([]);
  const [messages, setMessages] = useState<AdminMessage[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [committees, setCommittees] = useState<Committee[]>([]);
  const [cards, setCards] = useState<MembershipCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedMemberId, setSelectedMemberId] = useState('');
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [reviewBusy, setReviewBusy] = useState<string | null>(null);
  const [requestOpen, setRequestOpen] = useState(false);
  const [requestCommitteeId, setRequestCommitteeId] = useState('');
  const [requestNote, setRequestNote] = useState('');
  const [requestSaving, setRequestSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const [requestRows, messageRows, memberRows, committeeRows, cardRows] = await Promise.all([
        listCardRequests(), listMessages(), listMembers(), listCommittees(), listCards(),
      ]);
      setRequests(requestRows);
      setMessages(messageRows);
      setMembers(memberRows);
      setCommittees(committeeRows);
      setCards(cardRows);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در بارگذاری پیام‌ها', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const visibleMembers = useMemo(() => {
    if (profile?.role === 'member') return members.filter((member) => member.id === profile.member_id);
    const scoped = profile?.role === 'committee_head'
      ? members.filter((member) => sharesProfileCommittee(profile, member))
      : members;
    const ownMember = members.find((member) => member.id === profile?.member_id);
    if (ownMember && !scoped.some((member) => member.id === ownMember.id)) return [ownMember, ...scoped];
    return scoped;
  }, [members, profile]);

  const visibleMemberIds = useMemo(() => new Set(visibleMembers.map((member) => member.id)), [visibleMembers]);
  const visibleRequests = useMemo(() => requests
    .filter((request) => visibleMemberIds.has(request.member_id))
    .sort((a, b) => b.created_at.localeCompare(a.created_at)), [requests, visibleMemberIds]);
  const visibleMessages = useMemo(() => messages
    .filter((message) => visibleMemberIds.has(message.member_id))
    .sort((a, b) => a.created_at.localeCompare(b.created_at)), [messages, visibleMemberIds]);

  const activeMemberId = visibleMembers.some((member) => member.id === selectedMemberId)
    ? selectedMemberId
    : visibleMembers[0]?.id ?? profile?.member_id ?? '';
  const activeMember = visibleMembers.find((member) => member.id === activeMemberId);
  const conversation = visibleMessages.filter((message) => message.member_id === activeMemberId);
  const memberName = (memberId: string) => {
    const member = members.find((item) => item.id === memberId);
    return member ? `${member.first_name} ${member.last_name}` : 'عضو';
  };
  const canReviewCardRequest = (request: CardRequest): boolean => {
    const member = members.find((item) => item.id === request.member_id);
    if (!member || !canManageMember(profile, member) || !can(profile, 'cards.issue')) return false;
    return profile?.role !== 'committee_head'
      || !request.committee_id
      || committeeIdsOf(profile).includes(request.committee_id);
  };

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !activeMemberId || !body.trim()) return;
    setSending(true);
    try {
      await createMessage({ member_id: activeMemberId, sender_profile_id: profile.id, body });
      setBody('');
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در ارسال پیام', 'error');
    } finally {
      setSending(false);
    }
  };

  const review = async (request: CardRequest, status: 'approved' | 'rejected') => {
    if (!canReviewCardRequest(request)) return;
    setReviewBusy(request.id);
    try {
      await reviewCardRequest(request.id, status);
      toast(status === 'approved' ? 'درخواست کارت تأیید شد' : 'درخواست کارت رد شد');
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در بررسی درخواست', 'error');
    } finally {
      setReviewBusy(null);
    }
  };

  const ownMember = members.find((member) => member.id === profile?.member_id);
  const ownSections = committeeIdsOf(ownMember)
    .map((committeeId) => committees.find((committee) => committee.id === committeeId))
    .filter((committee): committee is Committee => Boolean(committee));
  const ownCards = cards.filter((card) => card.member_id === profile?.member_id);
  const sectionHasActiveCard = (committeeId: string) => ownCards.some((card) =>
    card.committee_id === committeeId && card.status === 'active');
  const availableOwnSections = ownSections.filter((committee) => !sectionHasActiveCard(committee.id));
  const openRequest = () => {
    setRequestCommitteeId(availableOwnSections[0]?.id ?? ownSections[0]?.id ?? '');
    setRequestOpen(true);
  };

  const submitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile?.member_id) return;
    if (ownSections.length > 0 && !requestCommitteeId) {
      toast('بخش موردنظر برای کارت را انتخاب کنید', 'error');
      return;
    }
    setRequestSaving(true);
    try {
      await createCardRequest({
        member_id: profile.member_id,
        committee_id: ownSections.length > 0 ? requestCommitteeId : null,
        note: requestNote,
      });
      toast('درخواست کارت عضویت ثبت شد.');
      setRequestOpen(false);
      setRequestCommitteeId('');
      setRequestNote('');
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'خطا در ثبت درخواست', 'error');
    } finally {
      setRequestSaving(false);
    }
  };

  if (loading) return <div className="flex justify-center py-20"><Spinner /></div>;

  const hasLinkedMember = Boolean(profile?.member_id);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-umsa-navy">پیام‌ها و درخواست‌ها</h1>
          <p className="mt-1 text-sm text-slate-500">درخواست کارت عضویت و گفت‌وگوی یک‌به‌یک با مدیر انجمن</p>
        </div>
        {hasLinkedMember && <Button onClick={openRequest}><Plus className="h-4 w-4" /> درخواست کارت جدید</Button>}
      </div>

      <Card>
        <CardHeader title={`درخواست‌های کارت عضویت (${toFaDigits(visibleRequests.length)})`} />
        {visibleRequests.length === 0 ? (
          <EmptyState title="درخواستی ثبت نشده است" description={hasLinkedMember ? 'از دکمهٔ درخواست کارت جدید برای ثبت درخواست خود استفاده کنید.' : 'درخواست‌های اعضای این محدوده اینجا نمایش داده می‌شوند.'} />
        ) : (
          <div className="divide-y divide-slate-100">
            {visibleRequests.map((request) => {
              const canReview = canReviewCardRequest(request);
              return (
                <div key={request.id} className="flex flex-wrap items-start justify-between gap-3 px-5 py-4">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-800">{memberName(request.member_id)}</span>
                      <Badge color={STATUS_COLORS[request.status]}>{STATUS_LABELS[request.status]}</Badge>
                      {request.committee_id && (
                        <Badge color="#0e8fa8">
                          {committees.find((committee) => committee.id === request.committee_id)?.name ?? 'بخش نامعتبر'}
                        </Badge>
                      )}
                    </div>
                    <div className="mt-1 text-xs text-slate-400">{toJalali(request.created_at)}</div>
                    {request.note && <p className="mt-2 text-sm leading-6 text-slate-600">{request.note}</p>}
                    {request.status !== 'pending' && <p className="mt-1 text-xs text-slate-400">بررسی‌شده در {request.reviewed_at ? toJalali(request.reviewed_at) : '—'}</p>}
                  </div>
                  {request.status === 'pending' && canReview && (
                    <div className="flex gap-2">
                      <Button size="sm" loading={reviewBusy === request.id} onClick={() => review(request, 'approved')}><Check className="h-4 w-4" /> تأیید</Button>
                      <Button size="sm" variant="secondary" loading={reviewBusy === request.id} onClick={() => review(request, 'rejected')} className="text-red-600"><X className="h-4 w-4" /> رد</Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <div className="grid gap-6 xl:grid-cols-[280px_minmax(0,1fr)]">
        <Card className="h-fit">
          <CardHeader title="گفت‌وگوها" />
          <div className="max-h-[520px] overflow-y-auto p-2">
            {visibleMembers.length === 0 ? (
              <p className="p-4 text-sm text-slate-400">عضو قابل نمایش نیست.</p>
            ) : visibleMembers.map((member) => {
              const count = visibleMessages.filter((message) => message.member_id === member.id).length;
              return (
                <button
                  key={member.id}
                  onClick={() => setSelectedMemberId(member.id)}
                  className={`mb-1 flex w-full items-center justify-between rounded-lg px-3 py-3 text-right text-sm transition-colors ${member.id === activeMemberId ? 'bg-umsa-tealLight text-umsa-tealDark' : 'text-slate-600 hover:bg-slate-50'}`}
                >
                  <span className="truncate font-medium">{member.first_name} {member.last_name}</span>
                  {count > 0 && <span className="mr-2 rounded-full bg-white px-2 py-0.5 text-xs">{toFaDigits(count)}</span>}
                </button>
              );
            })}
          </div>
        </Card>

        <Card className="flex min-h-[430px] flex-col">
          <CardHeader
            title={activeMember ? `گفت‌وگو با ${activeMember.first_name} ${activeMember.last_name}` : 'گفت‌وگو با مدیر'}
            action={<MessageSquare className="h-5 w-5 text-slate-400" />}
          />
          <div className="flex-1 space-y-3 overflow-y-auto px-5 py-5" style={{ maxHeight: 520 }}>
            {conversation.length === 0 ? (
              <div className="flex h-full min-h-44 items-center justify-center text-center text-sm text-slate-400">
                هنوز پیامی ثبت نشده است. پیام خود را برای مدیر انجمن بنویسید.
              </div>
            ) : conversation.map((message) => {
              const mine = message.sender_profile_id === profile?.id;
              return (
                <div key={message.id} className={`flex ${mine ? 'justify-start' : 'justify-end'}`}>
                  <div className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-6 ${mine ? 'bg-umsa-tealLight text-umsa-tealDark' : 'bg-slate-100 text-slate-700'}`}>
                    <div className="whitespace-pre-wrap break-words">{message.body}</div>
                    <div className={`mt-1 text-[11px] ${mine ? 'text-umsa-teal' : 'text-slate-400'}`}>{toJalali(message.created_at)}</div>
                  </div>
                </div>
              );
            })}
          </div>
          {activeMember && can(profile, 'messages.send') && (
            <form onSubmit={send} className="border-t border-slate-100 p-4">
              <Field label="پیام جدید">
                <Textarea
                  required
                  maxLength={2000}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder="پیام خود را بنویسید…"
                  className="min-h-[76px]"
                />
              </Field>
              <div className="mt-3 flex justify-end">
                <Button type="submit" loading={sending} disabled={!body.trim()}><Send className="h-4 w-4" /> ارسال پیام</Button>
              </div>
            </form>
          )}
        </Card>
      </div>

      <Modal open={requestOpen} onClose={() => setRequestOpen(false)} title="درخواست کارت عضویت">
        <form onSubmit={submitRequest} className="space-y-4">
          <div className="flex items-center gap-2 text-sm text-slate-600"><CreditCard className="h-5 w-5 text-umsa-teal" /> درخواست شما برای بررسی مدیر ارسال می‌شود.</div>
          <Field
            label="کمیته / کارگروه / نشریه *"
            hint="هر بخش درخواست کارت مستقل خود را دارد."
          >
            <Select
              required={ownSections.length > 0}
              value={requestCommitteeId}
              onChange={(event) => setRequestCommitteeId(event.target.value)}
            >
              {ownSections.length === 0 && <option value="">کارت عمومی</option>}
              {ownSections.map((committee) => (
                <option key={committee.id} value={committee.id} disabled={sectionHasActiveCard(committee.id)}>
                  {committee.name} — {committee.name_fa}{sectionHasActiveCard(committee.id) ? ' (کارت فعال دارد)' : ''}
                </option>
              ))}
            </Select>
          </Field>
          {ownSections.length > 0 && availableOwnSections.length === 0 && (
            <p className="text-sm text-amber-700">برای همه بخش‌های شما کارت فعال وجود دارد.</p>
          )}
          <Field label="توضیح برای مدیر (اختیاری)">
            <Textarea maxLength={1000} value={requestNote} onChange={(e) => setRequestNote(e.target.value)} placeholder="مثال: برای شرکت در برنامه‌ی بعدی به کارت نیاز دارم" />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setRequestOpen(false)}>انصراف</Button>
            <Button type="submit" loading={requestSaving} disabled={ownSections.length > 0 && availableOwnSections.length === 0}>ثبت درخواست</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
