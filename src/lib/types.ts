// ─── UMSA core types ─────────────────────────────────────────────────────────

export type Role = 'super_admin' | 'secretary' | 'committee_head' | 'pr' | 'member';

export const ROLE_LABELS: Record<Role, string> = {
  super_admin: 'مدیر کل',
  secretary: 'دبیر انجمن',
  committee_head: 'مسئول کمیته',
  pr: 'روابط عمومی',
  member: 'عضو عادی',
};

export type RecipientType = 'participant' | 'executive' | 'instructor';

export const RECIPIENT_TYPE_LABELS: Record<RecipientType, string> = {
  participant: 'شرکت‌کننده',
  executive: 'عوامل اجرایی',
  instructor: 'مدرس',
};

export type ActivityStatus = 'planned' | 'held' | 'cancelled';

export const ACTIVITY_STATUS_LABELS: Record<ActivityStatus, string> = {
  planned: 'برنامه‌ریزی‌شده',
  held: 'برگزارشده',
  cancelled: 'لغوشده',
};

export interface Committee {
  id: string;
  name: string; // e.g. SCOME
  name_fa: string; // e.g. کمیته آموزش پزشکی
  description: string;
  color: string;
  is_active: boolean;
  created_at: string;
}

export interface Member {
  id: string;
  first_name: string;
  last_name: string;
  /** Latin names used on English certificates and membership cards. */
  first_name_en?: string;
  last_name_en?: string;
  student_number: string;
  membership_number: string;
  entry_year: string;
  phone: string;
  email: string;
  avatar_url: string;
  committee_id: string | null;
  /** All committees/working groups for this member. Older rows may only have committee_id. */
  committee_ids?: string[];
  position: string;
  is_active: boolean;
  bio: string;
  created_at: string;
  updated_at: string;
}

export interface Activity {
  id: string;
  title: string;
  description: string;
  date: string; // ISO date
  end_date: string;
  location: string;
  committee_id: string | null;
  responsible_member_id: string | null;
  status: ActivityStatus;
  duration_hours: string;
  /** Private activity archive images; empty for older records. */
  photo_urls?: string[];
  created_by: string | null;
  created_at: string;
}

export interface ActivityPerson {
  id: string;
  activity_id: string;
  member_id: string | null;
  person_name: string;
  person_type: RecipientType;
  role_note: string;
  attended: boolean;
  created_at: string;
}

export type EvaluationCriterionKind = 'standard' | 'idea' | 'attendance' | 'bonus';

export const EVALUATION_KIND_LABELS: Record<EvaluationCriterionKind, string> = {
  standard: 'معیار عادی',
  idea: 'ایده / پیشنهاد',
  attendance: 'حضور و شرکت',
  bonus: 'امتیاز مازاد',
};

export interface EvaluationCriterion {
  id: string;
  activity_id: string;
  name: string;
  max_score: number;
  kind: EvaluationCriterionKind;
  sort_order: number;
  created_by?: string | null;
  updated_by?: string | null;
  created_at: string;
  updated_at: string;
}

export interface EvaluationScore {
  id: string;
  activity_id: string;
  criterion_id: string;
  member_id: string;
  score: number;
  note: string;
  evaluated_by: string | null;
  created_at: string;
  updated_at: string;
  member_name?: string;
}

export interface EvaluationMember {
  id: string;
  name: string;
}

export interface EvaluationTop10Entry {
  member_id: string;
  member_name: string;
  total_score: number;
  rank: number;
  /** Number of activities contributing to an all-time score. */
  activity_count?: number;
}

export interface EvaluationActivityTotal {
  activity_id: string;
  activity_title: string;
  total_score: number;
}

export interface ActivityEvaluation {
  activity_id: string;
  can_manage: boolean;
  criteria: EvaluationCriterion[];
  members: EvaluationMember[];
  own_member: EvaluationMember | null;
  scores: EvaluationScore[];
  top10: EvaluationTop10Entry[];
  own_total: number;
  own_rank: number | null;
  max_total: number;
  /** All-time aggregate leaderboard across every activity. */
  overall_top10: EvaluationTop10Entry[];
  own_all_time_total: number;
  own_all_time_rank: number | null;
  /** The signed-in member's score in each activity, newest activity first. */
  own_activity_totals: EvaluationActivityTotal[];
}

export interface EvaluationScoreInput {
  criterion_id: string;
  member_id: string;
  /** Null or an empty value clears this cell. */
  score: number | null;
  note?: string;
}

export interface EvaluationCriterionInput {
  id?: string;
  name: string;
  max_score: number;
  kind: EvaluationCriterionKind;
  sort_order: number;
}

export interface TextBlock {
  id: string;
  text: string; // supports {{variables}}
  x: number; // percent of canvas width (0-100)
  y: number; // percent of canvas height (0-100)
  width: number; // percent of canvas width
  font_size: number; // px at base canvas scale
  font_family: string; // 'vazir' | 'script' | 'sans' | 'serif'
  color: string;
  bold: boolean;
  italic: boolean;
  align: 'left' | 'center' | 'right';
  line_height: number;
}

export interface TemplateLayout {
  orientation: 'landscape' | 'portrait';
  blocks: TextBlock[];
  qr: { x: number; y: number; size: number; show: boolean };
  code: { x: number; y: number; show: boolean; font_size: number; color: string };
  show_logos: boolean; // draw built-in UMSA header decoration
}

export interface CertificateTemplate {
  id: string;
  name: string;
  type: RecipientType | 'custom';
  background_url: string; // '' = built-in UMSA design
  layout: TemplateLayout;
  is_default: boolean;
  created_at: string;
}

export interface Certificate {
  id: string;
  code: string; // verification code (unique), used by QR; not the letter number
  letter_number: string; // official letter number printed at the top of the certificate
  activity_id: string | null;
  member_id: string | null;
  person_name: string;
  /** Optional Latin snapshot used by English certificate templates. */
  person_name_en?: string;
  template_id: string | null;
  recipient_type: RecipientType;
  role: string;
  issue_date: string;
  status: 'issued' | 'void';
  created_by: string | null;
  created_at: string;
}

export interface MemberRecord {
  id: string;
  member_id: string;
  activity_id: string | null;
  type: RecipientType | 'note';
  note: string;
  date: string;
  created_at: string;
}

export interface MembershipCard {
  id: string;
  member_id: string;
  /** Section-specific card; null denotes a legacy all-section card. */
  committee_id?: string | null;
  code: string;
  expiry_date: string;
  issued_at: string;
  status: 'active' | 'expired' | 'revoked';
}

export type CardRequestStatus = 'pending' | 'approved' | 'rejected';

export interface CardRequest {
  id: string;
  member_id: string;
  /** Section requested by the member; null is the legacy general request. */
  committee_id?: string | null;
  status: CardRequestStatus;
  note: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
}

export interface AdminMessage {
  id: string;
  member_id: string;
  sender_profile_id: string | null;
  body: string;
  created_at: string;
}

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  role: Role;
  committee_id: string | null;
  /** Committees in which a committee head can operate; legacy rows may only have committee_id. */
  committee_ids?: string[];
  member_id: string | null;
  is_active: boolean;
  created_at: string;
}

export interface PublicCertificate {
  code: string;
  person_name: string;
  recipient_type: RecipientType;
  role: string;
  issue_date: string;
  status: 'issued' | 'void';
  activity_title: string | null;
  committee_name: string | null;
}

export interface PublicMembership {
  code: string;
  status: MembershipCard['status'];
  expiry_date: string;
  first_name: string;
  last_name: string;
  membership_number: string;
  entry_year: string;
  committee_name: string | null;
  position: string;
  member_active: boolean;
}

export interface DbState {
  committees: Committee[];
  members: Member[];
  activities: Activity[];
  activity_people: ActivityPerson[];
  evaluation_criteria: EvaluationCriterion[];
  evaluation_scores: EvaluationScore[];
  templates: CertificateTemplate[];
  certificates: Certificate[];
  records: MemberRecord[];
  cards: MembershipCard[];
  profiles: Profile[];
  card_requests: CardRequest[];
  messages: AdminMessage[];
}

export type SelfMemberPatch = Partial<Pick<
  Member,
  'first_name' | 'last_name' | 'first_name_en' | 'last_name_en' | 'student_number' | 'entry_year' | 'phone' | 'email' | 'avatar_url' | 'bio'
>>;

export type NewMember = Omit<Member, 'id' | 'created_at' | 'updated_at'>;
export type NewActivity = Omit<Activity, 'id' | 'created_at'>;
export type NewTemplate = Omit<CertificateTemplate, 'id' | 'created_at'>;
export type NewCertificate = Omit<Certificate, 'id' | 'created_at'>;
export type NewActivityPerson = Omit<ActivityPerson, 'id' | 'created_at'>;
export type NewEvaluationCriterion = Omit<EvaluationCriterion, 'id' | 'created_at' | 'updated_at' | 'created_by' | 'updated_by'>;
export type NewRecord = Omit<MemberRecord, 'id' | 'created_at'>;
export type NewCard = Omit<MembershipCard, 'id' | 'issued_at'>;
export type NewCardRequest = Omit<CardRequest, 'id' | 'status' | 'reviewed_by' | 'reviewed_at' | 'created_at'>;
export type NewAdminMessage = Omit<AdminMessage, 'id' | 'created_at'>;

// Variables available inside certificate template text blocks
export const CERTIFICATE_VARIABLES = [
  { key: 'first_name', label: 'نام' },
  { key: 'last_name', label: 'نام خانوادگی' },
  { key: 'full_name', label: 'نام کامل' },
  { key: 'first_name_en', label: 'نام انگلیسی' },
  { key: 'last_name_en', label: 'نام خانوادگی انگلیسی' },
  { key: 'full_name_en', label: 'نام کامل انگلیسی (گواهی)' },
  { key: 'activity_title', label: 'عنوان برنامه' },
  { key: 'date', label: 'تاریخ برگزاری' },
  { key: 'issue_date', label: 'تاریخ صدور' },
  { key: 'role', label: 'نقش (شرکت‌کننده / اجرایی / مدرس)' },
  { key: 'duration', label: 'مدت‌زمان (ساعت)' },
  { key: 'committee', label: 'کمیته برگزارکننده' },
  { key: 'location', label: 'محل برگزاری' },
  { key: 'code', label: 'کد اعتبارسنجی' },
  { key: 'letter_number', label: 'شمارهٔ نامه' },
  { key: 'membership_number', label: 'شماره عضویت' },
] as const;
