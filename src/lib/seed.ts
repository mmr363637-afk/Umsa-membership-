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
  const green = '#025b40';
  const blue = '#004aad';

  // Coordinates follow the supplied English certificate sample. The header
  // graphics contain no baked-in date or personal information; date, letter
  // number and recipient name remain dynamic canvas text.
  const secretaryBlocks = (): TextBlock[] => [
    // The sample identifies Mahdi Mohammad Rahimi as secretary.
    block({ text: 'Mahdi Mohammad Rahimi', x: 10.2, y: 87, width: 22, font_size: 32, font_family: 'sans', bold: true, color: blue, align: 'center' }),
    block({ text: 'Secretary of the UMSA', x: 10.2, y: 89.7, width: 22, font_size: 30, font_family: 'sans', color: blue, align: 'center' }),
  ];
  const deputyBlocks = (instructor: boolean): TextBlock[] => instructor ? [
    // The instructor sample contains only the cultural deputy block.
    block({ text: 'Dr. Jamile amirzadeh', x: 23.5, y: 83.1, width: 25, font_size: 42, font_family: 'sans', bold: true, color: blue, align: 'center' }),
    block({ text: 'Vice President for Culture and', x: 23.5, y: 87.25, width: 25, font_size: 30, font_family: 'sans', color: blue, align: 'center' }),
    block({ text: 'Student Affairs', x: 23.5, y: 89.75, width: 25, font_size: 30, font_family: 'sans', color: blue, align: 'center' }),
  ] : [
    // Dr. Jamile amirzadeh has a printed signature line, not a fabricated signature.
    block({ text: 'Dr. Jamile amirzadeh', x: 45.5, y: 85.3, width: 25, font_size: 42, font_family: 'sans', bold: true, color: blue, align: 'center' }),
    block({ text: 'Vice President for Culture and', x: 45.5, y: 89.5, width: 25, font_size: 30, font_family: 'sans', color: blue, align: 'center' }),
    block({ text: 'Student Affairs', x: 45.5, y: 92.1, width: 25, font_size: 30, font_family: 'sans', color: blue, align: 'center' }),
  ];
  const commonBlocks = (body: TextBlock[], type: 'participant' | 'executive' | 'instructor'): TextBlock[] => [
    block({ text: '{{letter_number}}', x: 12, y: 9.2, width: 30, font_size: 44, font_family: 'sans', bold: true, color: '#000000', align: 'left' }),
    block({ text: 'CERTIFICATE', x: 7, y: 19.5, width: 50, font_size: 124, font_family: 'serif', bold: true, color: green, align: 'left' }),
    block({ text: 'O F   P A R T I C I P A T I O N', x: 7, y: 28.2, width: 55, font_size: 60, font_family: 'sans', color: green, align: 'left' }),
    block({ text: 'This is to certify that :', x: 7, y: 35.5, width: 50, font_size: 42, font_family: 'sans', color: green, align: 'left' }),
    // Center the recipient across the same body column as the certificate
    // text and leave enough vertical space below the introductory line.
    block({ text: '{{full_name_en}}', x: 3.3, y: 43.5, width: 84, font_size: 96, font_family: 'script', color: blue, align: 'center', line_height: 1.25 }),
    ...body,
    ...(type === 'instructor' ? [] : secretaryBlocks()),
    ...deputyBlocks(type === 'instructor'),
  ];
  const bodyBlock = (text: string, y: number): TextBlock => block({
    text, x: 3.3, y, width: 84, font_size: 32, font_family: 'sans', color: green, align: 'left', line_height: 1.64,
  });
  const makeTemplate = (
    type: 'participant' | 'executive' | 'instructor',
    name: string,
    body: TextBlock[],
  ): CertificateTemplate => ({
    id: uid(), name, type, background_url: '', is_default: true, created_at: now,
    layout: {
      orientation: 'landscape', show_logos: true,
      qr: { x: 88, y: 78, size: 9, show: true },
      code: { x: 4, y: 93, show: true, font_size: 20, color: '#0b7285' },
      blocks: commonBlocks(body, type),
    },
  });

  return [
    makeTemplate('participant', 'گواهی حضور (پیش‌فرض UMSA)', [
      bodyBlock('has successfully participated in the {{activity_title}}, organized by UMSA.', 52),
      bodyBlock('This workshop provided comprehensive theoretical and practical training on the components, organization, and clinical applications of the emergency crash cart. Participants gained essential knowledge of emergency medications, airway management equipment, resuscitation supplies, and the appropriate use of critical care tools during medical emergencies. Through active participation, they developed a stronger understanding of emergency preparedness and patient management in critical situations.', 62),
      bodyBlock('We commend their dedication to professional development, clinical competence, and excellence in patient care.', 78.45),
    ]),
    makeTemplate('executive', 'گواهی همکاری اجرایی (پیش‌فرض UMSA)', [
      bodyBlock('This certificate is presented in appreciation of valuable contributions to the planning, coordination, and successful execution of the {{activity_title}}, organized by UMSA.', 52),
      bodyBlock('Through dedication, teamwork, and effective organization, the recipient played an important role in facilitating both the educational and practical components of the workshop. Their efforts contributed significantly to creating a productive learning environment and ensuring the successful delivery of the program.', 62),
      bodyBlock('We sincerely appreciate their commitment to medical education, student development, and academic excellence.', 75.18),
    ]),
    makeTemplate('instructor', 'گواهی تدریس (پیش‌فرض UMSA)', [
      bodyBlock('This certificate is proudly presented for serving as an instructor in the {{activity_title}}, organized by UMSA.', 52),
      bodyBlock('Through expert instruction, practical demonstration, and professional guidance, the instructor contributed significantly to participants\' understanding of emergency crash cart organization, emergency medications, resuscitation equipment, and essential clinical procedures used in critical care settings. Their knowledge, dedication, and commitment to high-quality medical education played a vital role in the success of this workshop.', 62),
      bodyBlock('We express our sincere appreciation for their valuable contribution to the training and development of future healthcare professionals.', 75.18),
    ]),
  ];
}

export const DEMO_COMMITTEES = [
  { name: 'SCOME', name_fa: 'آموزش پزشکی', color: '#101175', description: 'کمیته آموزش پزشکی (Standing Committee on Medical Education)' },
  { name: 'SCOPH', name_fa: 'سلامت عمومی', color: '#F67C3D', description: 'کمیته سلامت عمومی (Standing Committee on Public Health)' },
  { name: 'SCORA', name_fa: 'حقوق بشر و صلح', color: '#BD222A', description: 'کمیته حقوق بشر و صلح (Standing Committee on Human Rights and Peace)' },
  { name: 'SCORP', name_fa: 'پژوهش', color: '#5F903F', description: 'کمیته پژوهش (Standing Committee on Research Exchange)' },
  { name: 'SCOR', name_fa: 'سلامت جنسی و باروری', color: '#1EC9E7', description: 'کمیته سلامت جنسی و باروری (Standing Committee on Sexual and Reproductive Health)' },
  { name: 'PR', name_fa: 'روابط عمومی', color: '#FF6B57', description: 'کارگروه روابط عمومی انجمن' },
  { name: 'SPARKS', name_fa: 'کارگروه SPARK', color: '#714DFF', description: 'کارگروه SPARK — UMSA Working Group' },
  { name: 'CAPACITY', name_fa: 'کارگروه ظرفیت‌سازی', color: '#1E9E6B', description: 'کارگروه Capacity Building — UMSA Working Group' },
  { name: 'AVECINA', name_fa: 'نشریه AVECINA', color: '#0B1C30', description: 'نشریه علمی انجمن (AVECINA)' },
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

const DEMO_ENGLISH_NAMES: Array<[string, string]> = [
  ['Mahdi', 'Mohammad Rahimi'],
  ['Monireh', 'Khodai'],
  ['Ali', 'Rezaei'],
  ['Sara', 'Ahmadi'],
  ['Reza', 'Karimi'],
  ['Fatemeh', 'Mousavi'],
  ['Hossein', 'Nazari'],
  ['Zahra', 'Hosseini'],
  ['Amir', 'Sadeghi'],
  ['Maryam', 'Jafari'],
  ['Davoud', 'Azizi'],
  ['Negar', 'Sharif'],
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
    first_name_en: DEMO_ENGLISH_NAMES[i]?.[0] ?? '',
    last_name_en: DEMO_ENGLISH_NAMES[i]?.[1] ?? '',
    student_number,
    membership_number,
    entry_year,
    phone: `۰۹۱۲${String(3400000 + i * 137).padStart(7, '0')}`,
    email: '',
    avatar_url: '',
    committee_id: committees[i % committees.length].id,
    committee_ids: i === 1
      ? [committees[i % committees.length].id, committees[(i + 1) % committees.length].id]
      : [committees[i % committees.length].id],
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
      letter_number: '49055',
      activity_id: activities[0].id,
      member_id: members[1].id,
      person_name: 'منیره خدایی',
      person_name_en: 'Monireh Khodai',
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
      letter_number: '49056',
      activity_id: activities[1].id,
      member_id: members[0].id,
      person_name: 'مهدی محمد رحیمی',
      person_name_en: 'Mahdi Mohammad Rahimi',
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
      letter_number: '49057',
      activity_id: activities[2].id,
      member_id: null,
      person_name: 'Dr. Parivash Karimi',
      person_name_en: 'Dr. Parivash Karimi',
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

  const cards = members.slice(0, 5).map((m, i) => ({
    id: uid(),
    member_id: m.id,
    committee_id: committees[i % committees.length].id,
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

  return {
    committees, members, activities, activity_people,
    evaluation_criteria: [], evaluation_scores: [], templates, certificates,
    records, cards, profiles, card_requests: [], messages: [],
  };
}

export const DEMO_PASSWORDS: Record<string, string> = {
  'admin@umsa.ir': 'admin123',
  'secretary@umsa.ir': 'secretary123',
  'pr@umsa.ir': 'pr123456',
  'member@umsa.ir': 'member123',
};
