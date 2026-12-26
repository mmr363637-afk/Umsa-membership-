-- Correct the official English committee names without overwriting custom
-- committee rows or custom descriptions on already-correct rows.
update public.umsa_committees
set name_fa = 'سلامت جنسی',
    description = 'کمیته سلامت جنسی (Standing Committee on Sexual and Reproductive Health)'
where name = 'SCORA'
  and (
    name_fa = 'حقوق بشر و صلح'
    or description = 'کمیته حقوق بشر و صلح (Standing Committee on Human Rights and Peace)'
  );

update public.umsa_committees
set name_fa = 'صلح',
    description = 'کمیته صلح (Standing Committee on Human Rights and Peace)'
where name = 'SCORP'
  and (
    name_fa = 'پژوهش'
    or description = 'کمیته پژوهش (Standing Committee on Research Exchange)'
  );

update public.umsa_committees
set name_fa = 'پژوهش',
    description = 'کمیته پژوهش (Standing Committee on Research Exchange)'
where name = 'SCOR'
  and (
    name_fa = 'سلامت جنسی و باروری'
    or description = 'کمیته سلامت جنسی و باروری (Standing Committee on Sexual and Reproductive Health)'
  );
