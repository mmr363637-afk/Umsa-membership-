import type {
  CertificateTemplate,
  DbState,
  TextBlock,
} from './types';
import { genCode, todayIso, uid } from './utils';

function block(partial: Partial<TextBlock> & { text: string }): TextBlock {
  return {
    id: uid(),
    x: 8,
    y: 20,
    width: 84,
    font_size: 34,
    font_family: 'vazir',
    color: '#1d3557',
    bold: false,
    italic: false,
    align: 'right',
    line_height: 1.7,
    ...partial,
  };
}

export function defaultTemplates(): CertificateTemplate[] {
  const now = new Date().toISOString();
  const participation: CertificateTemplate = {
    id: uid(),
    name: 'گواهی حضور (پیش‌فرض UMSA)',
    type: 'participant',
    background_url: '',
    is_default: true,
    created_at: now,
    layout: {
      orientation: 'landscape',
      show_logos: true,
      qr: { x: 88, y: 78, size: 9, show: true },
      code: { x: 4, y: 90, show: true, font_size: 22, color: '#0b7285' },
      blocks: [
        block({ text: 'گواهی حضور', x: 6, y: 16, width: 60, font_size: 84, bold: true, color: '#0b7285', align: 'right' }),
        block({ text: 'بدین‌وسیله گواهی می‌شود:', x: 6, y: 30, width: 60, font_size: 36, color: '#1d3557' }),
        block({ text: '{{full_name}}', x: 6, y: 36, width: 70, font_size: 88, font_family: 'script', color: '#0e8fa8', align: 'right' }),
        block({
          text: 'در کارگاه «{{activity_title}}» که در تاریخ {{date}} در {{location}} توسط انجمن علمی دانشجویان پزشکی ارومیه (UMSA) برگزار شد، با موفقیت حضور یافته و دوره را به پایان رسانده است.',
          x: 6, y: 52, width: 80, font_size: 32, color: '#1d3557',
        }),
        block({
          text: 'این کارگاه با هدف ارتقای مهارت‌های بالینی و آموزش عملی شرکت‌کنندگان برگزار شد و ایشان با حضور فعال در جلسات نظری و عملی، شایستگی‌های لازم را کسب کردند.',
          x: 6, y: 64, width: 80, font_size: 30, color: '#334155',
        }),
        block({ text: 'دبیر انجمن', x: 10, y: 84, width: 24, font_size: 30, bold: true, color: '#0b7285', align: 'center' }),
        block({ text: 'معاون فرهنگی و دانشجویی', x: 40, y: 84, width: 30, font_size: 30, bold: true, color: '#0b7285', align: 'center' }),
      ],
    },
  };

  const executive: CertificateTemplate = {
    id: uid(),
    name: 'گواهی همکاری اجرایی (پیش‌فرض UMSA)',
    type: 'executive',
    background_url: '',
    is_default: true,
    created_at: now,
    layout: {
      orientation: 'landscape',
      show_logos: true,
      qr: { x: 88, y: 78, size: 9, show: true },
      code: { x: 4, y: 90, show: true, font_size: 22, color: '#0b7285' },
      blocks: [
        block({ text: 'گواهی همکاری اجرایی', x: 6, y: 16, width: 70, font_size: 76, bold: true, color: '#0b7285' }),
        block({ text: 'بدین‌وسیله گواهی می‌شود:', x: 6, y: 30, width: 60, font_size: 36, color: '#1d3557' }),
        block({ text: '{{full_name}}', x: 6, y: 36, width: 70, font_size: 88, font_family: 'script', color: '#0e8fa8' }),
        block({
          text: 'به پاس همکاری ارزشمند در برنامه‌ریزی، هماهنگی و اجرای موفق کارگاه «{{activity_title}}» که در تاریخ {{date}} در {{location}} توسط انجمن علمی دانشجویان پزشکی ارومیه (UMSA) برگزار شد، این گواهی به ایشان اعطا می‌گردد.',
          x: 6, y: 52, width: 80, font_size: 32, color: '#1d3557',
        }),
        block({
          text: 'تلاش، کار تیمی و سازماندهی مؤثر ایشان نقش مهمی در برگزاری موفق برنامه و ایجاد محیط آموزشی پربار ایفا کرد. از تعهد و تلاش ایشان در راستای آموزش پزشکی و توسعه دانشجویان صمیمانه قدردانی می‌شود.',
          x: 6, y: 66, width: 80, font_size: 30, color: '#334155',
        }),
        block({ text: 'دبیر انجمن', x: 10, y: 84, width: 24, font_size: 30, bold: true, color: '#0b7285', align: 'center' }),
        block({ text: 'معاون فرهنگی و دانشجویی', x: 40, y: 84, width: 30, font_size: 30, bold: true, color: '#0b7285', align: 'center' }),
      ],
    },
  };

  const instructor: CertificateTemplate = {
    id: uid(),
    name: 'گواهی تدریس (پیش‌فرض UMSA)',
    type: 'instructor',
    background_url: '',
    is_default: true,
    created_at: now,
    layout: {
      orientation: 'landscape',
      show_logos: true,
      qr: { x: 88, y: 78, size: 9, show: true },
      code: { x: 4, y: 90, show: true, font_size: 22, color: '#0b7285' },
      blocks: [
        block({ text: 'گواهی تدریس', x: 6, y: 16, width: 60, font_size: 84, bold: true, color: '#0b7285' }),
        block({ text: 'بدین‌وسیله گواهی می‌شود:', x: 6, y: 30, width: 60, font_size: 36, color: '#1d3557' }),
        block({ text: '{{full_name}}', x: 6, y: 36, width: 70, font_size: 88, font_family: 'script', color: '#0e8fa8' }),
        block({
          text: 'به پاس تدریس و آموزش در کارگاه «{{activity_title}}» که در تاریخ {{date}} در {{location}} توسط انجمن علمی دانشجویان پزشکی ارومیه (UMSA) برگزار شد، این گواهی به ایشان اعطا می‌گردد.',
          x: 6, y: 52, width: 80, font_size: 32, color: '#1d3557',
        }),
        block({
          text: 'آموزش جامع نظری و عملی ایشان نقش بسزایی در موفقیت برنامه داشت. از تخصص، حرفه‌ای‌گرایی و تعهد ایشان به آموزش مبتنی بر شواهد صمیمانه قدردانی می‌شود.',
          x: 6, y: 66, width: 80, font_size: 30, color: '#334155',
        }),
        block({ text: 'دبیر انجمن', x: 10, y: 84, width: 24, font_size: 30, bold: true, color: '#0b7285', align: 'center' }),
        block({ text: 'معاون فرهنگی و دانشجویی', x: 40, y: 84, width: 30, font_size: 30, bold: true, color: '#0b7285', align: 'center' }),
      ],
    },
  };

  return [participation, executive, instructor];
}

export const DEMO_COMMITTEES = [
  { name: 'SCOME', name_fa: 'آموزش پزشکی', color: '#0e8fa8', description: 'کمیته آموزش پزشکی (Standing Committee on Medical Education)' },
  { name: 'SCOPH', name_fa: 'سلامت عمومی', color: '#2a9d8f', description: 'کمیته سلامت عمومی (Standing Committee on Public Health)' },
  { name: 'SCORA', name_fa: 'حقوق بشر و صلح', color: '#e76f51', description: 'کمیته حقوق بشر و صلح (Standing Committee on Human Rights and Peace)' },
  { name: 'SCORP', name_fa: 'پژوهش', color: '#7c5cbf', description: 'کمیته پژوهش (Standing Committee on Research Exchange)' },
  { name: 'SCOR', name_fa: 'سلامت جنسی و باروری', color: '#e63946', description: 'کمیته سلامت جنسی و باروری (Standing Committee on Sexual and Reproductive Health)' },
  { name: 'PR', name_fa: 'روابط عمومی', color: '#f4a261', description: 'بخش روابط عمومی انجمن' },
  { name: 'SPARKS', name_fa: 'ظرفیت‌سازی', color: '#264653', description: 'بخش ظرفیت‌سازی (Sparks)' },
  { name: 'PUB', name_fa: 'نشریه انجمن', color: '#1d3557', description: 'نشریه علمی انجمن' },
];

const DEMO_MEMBERS: Array<[string, string, string, string, string, string]> = [
  // first, last, student_number, membership_number, entry_year, position
  ['مهدی', 'محمد رحیمی', '۹۹۱۲۳۴۵', 'UMSA-001', '۱۳۹۹', 'دبیر انجمن'],
  ['منیره', 'خدایی', '۹۹۲۳۴۵۶', 'UMSA-002', '۱۳۹۹', 'عضو کمیته SCOME'],
  ['علی', 'رضایی', '۱۴۰۰۱۲۳۴', 'UMSA-003', '۱۴۰۰', 'مسئول کمیته SCOPH'],
  ['سارا', 'احمدی', '۱۴۰۰۲۳۴۵', 'UMSA-004', '۱۴۰۰', 'عضو کمیته SCOPH'],
  ['رضا', 'کریمی', '۱۴۰۱۱۲۳۴', 'UMSA-005', '۱۴۰۱', 'عضو کمیته SCORA'],
  ['فاطمه', 'موسوی', '۱۴۰۱۲۳۴۵', 'UMSA-006', '۱۴۰۱', 'عضو کمیته SCORP'],
  ['حسین', 'نظری', '۱۴۰۲۱۲۳۴', 'UMSA-007', '۱۴۰۲', 'عضو کمیته SCOR'],
  ['زهرا', 'حسینی', '۱۴۰۲۲۳۴۵', 'UMSA-008', '۱۴۰۲', 'مسئول روابط عمومی'],
  ['امیر', 'صادقی', '۱۴۰۳۱۲۳۴', 'UMSA-009', '۱۴۰۳', 'عضو کمیته SCOME'],
  ['مریم', 'جعفری', '۱۴۰۳۲۳۴۵', 'UMSA-010', '۱۴۰۳', 'عضو بخش نشریه'],
  ['داوود', 'عزیزی', '۹۸۱۲۳۴۵', 'UMSA-011', '۱۳۹۸', 'عضو کمیته SCORP'],
  ['نگار', 'شریفی', '۱۴۰۴۱۲۳۴', 'UMSA-012', '۱۴۰۴', 'عضو کمیته SPARKS'],
];

export function buildSeedState(): DbState {
  const now = new Date().toISOString();
  const committees = DEMO_COMMITTEES.map((c) => ({
    id: uid(),
    ...c,
    is_active: true,
    created_at: now,
  }));

  const members = DEMO_MEMBERS.map(([first_name, last_name, student_number, membership_number, entry_year, position], i) => ({
    id: uid(),
    first_name,
    last_name,
    student_number,
    membership_number,
    entry_year,
    phone: `۰۹۱۲${String(3400000 + i * 137).padStart(7, '0')}`,
    email: '',
    avatar_url: '',
    committee_id: committees[i % committees.length].id,
    position,
    is_active: i !== 10, // one inactive member for demo
    bio: '',
    created_at: now,
    updated_at: now,
  }));

  const activities = [
    {
      id: uid(),
      title: 'کارگاه تزریقات بالینی',
      description: 'آموزش نظری و عملی تزریق عضلانی، وریدی و زیرجلدی، رگ‌گیری و مایع‌درمانی.',
      date: '2026-06-17',
      end_date: '2026-06-17',
      location: 'دانشکده پزشکی ارومیه',
      committee_id: committees[0].id,
      responsible_member_id: members[0].id,
      status: 'held' as const,
      duration_hours: '۸',
      created_by: null,
      created_at: now,
    },
    {
      id: uid(),
      title: 'کارگاه ترالی اورژانس و آمادگی احیا',
      description: 'آموزش کار با ترالی اورژانس و الگوریتم‌های احیای قلبی ریوی.',
      date: '2026-06-23',
      end_date: '2026-06-23',
      location: 'بیمارستان امام خمینی (ره) ارومیه',
      committee_id: committees[1].id,
      responsible_member_id: members[2].id,
      status: 'held' as const,
      duration_hours: '۶',
      created_by: null,
      created_at: now,
    },
    {
      id: uid(),
      title: 'کارگاه احیای پایه و پیشرفته (BLS & ALS)',
      description: 'آموزش احیای قلبی ریوی با کیفیت بالا و الگوریتم‌های پیشرفته.',
      date: '2026-06-23',
      end_date: '2026-06-23',
      location: 'دانشکده پزشکی ارومیه',
      committee_id: committees[0].id,
      responsible_member_id: members[0].id,
      status: 'held' as const,
      duration_hours: '۱۰',
      created_by: null,
      created_at: now,
    },
  ];

  const activity_people = [
    { id: uid(), activity_id: activities[0].id, member_id: members[1].id, person_name: 'منیره خدایی', person_type: 'participant' as const, role_note: '', attended: true, created_at: now },
    { id: uid(), activity_id: activities[0].id, member_id: members[0].id, person_name: 'مهدی محمد رحیمی', person_type: 'executive' as const, role_note: 'هماهنگی', attended: true, created_at: now },
    { id: uid(), activity_id: activities[1].id, member_id: members[0].id, person_name: 'مهدی محمد رحیمی', person_type: 'executive' as const, role_note: 'هماهنگی', attended: true, created_at: now },
    { id: uid(), activity_id: activities[2].id, member_id: null, person_name: 'Dr. Parivash Karimi', person_type: 'instructor' as const, role_note: 'مدرس کارگاه', attended: true, created_at: now },
  ];

  const templates = defaultTemplates();

  const certificates = [
    {
      id: uid(),
      code: genCode(),
      activity_id: activities[0].id,
      member_id: members[1].id,
      person_name: 'منیره خدایی',
      template_id: templates[0].id,
      recipient_type: 'participant' as const,
      role: 'شرکت‌کننده',
      issue_date: todayIso(),
      status: 'issued' as const,
      created_by: null,
      created_at: now,
    },
    {
      id: uid(),
      code: genCode(),
      activity_id: activities[1].id,
      member_id: members[0].id,
      person_name: 'مهدی محمد رحیمی',
      template_id: templates[1].id,
      recipient_type: 'executive' as const,
      role: 'عوامل اجرایی',
      issue_date: todayIso(),
      status: 'issued' as const,
      created_by: null,
      created_at: now,
    },
    {
      id: uid(),
      code: genCode(),
      activity_id: activities[2].id,
      member_id: null,
      person_name: 'Dr. Parivash Karimi',
      template_id: templates[2].id,
      recipient_type: 'instructor' as const,
      role: 'مدرس',
      issue_date: todayIso(),
      status: 'issued' as const,
      created_by: null,
      created_at: now,
    },
  ];

  const records = members.slice(0, 6).map((m, i) => ({
    id: uid(),
    member_id: m.id,
    activity_id: activities[i % activities.length].id,
    type: 'participant' as const,
    note: 'حضور در کارگاه',
    date: activities[i % activities.length].date,
    created_at: now,
  }));

  const cards = members.slice(0, 5).map((m) => ({
    id: uid(),
    member_id: m.id,
    code: genCode('CARD'),
    expiry_date: '2027-12-29',
    issued_at: now,
    status: 'active' as const,
  }));

  const profiles = [
    { id: uid(), email: 'admin@umsa.ir', full_name: 'مدیر کل', role: 'super_admin' as const, committee_id: null, member_id: members[0].id, is_active: true, created_at: now },
    { id: uid(), email: 'secretary@umsa.ir', full_name: 'دبیر انجمن', role: 'secretary' as const, committee_id: null, member_id: members[0].id, is_active: true, created_at: now },
    { id: uid(), email: 'pr@umsa.ir', full_name: 'روابط عمومی', role: 'pr' as const, committee_id: committees[5].id, member_id: members[7].id, is_active: true, created_at: now },
    { id: uid(), email: 'member@umsa.ir', full_name: 'منیره خدایی', role: 'member' as const, committee_id: committees[0].id, member_id: members[1].id, is_active: true, created_at: now },
  ];

  return { committees, members, activities, activity_people, templates, certificates, records, cards, profiles };
}

export const DEMO_PASSWORDS: Record<string, string> = {
  'admin@umsa.ir': 'admin123',
  'secretary@umsa.ir': 'secretary123',
  'pr@umsa.ir': 'pr123456',
  'member@umsa.ir': 'member123',
};
