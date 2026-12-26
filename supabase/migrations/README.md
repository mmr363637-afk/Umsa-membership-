# UMSA migration history

`schema.sql` is the canonical, idempotent script for a fresh installation. The
numbered files below are incremental migrations for existing installations and
are intentionally kept in chronological order for the SQL Editor workflow in
the project README.

The Supabase Management connector assigns its own timestamp when it applies a
migration. The current UMSA project already has the following remote migrations;
these local files are their source counterparts and **must not be applied again**
to that project:

| Local file | Applied remote version | Applied remote name |
| --- | --- | --- |
| `20261225180000_umsa_private_member_images.sql` | `20261225175030` | `umsa_private_member_images` |
| `20261225181000_umsa_trigger_acl.sql` | `20261225175235` | `umsa_trigger_acl` |
| `20261225210000_umsa_registration_member.sql` | `20261225200717` | `20261225210000_umsa_registration_member` |
| `20261225220000_umsa_english_certificates.sql` | `20261225201800` | `20261225220000_umsa_english_certificates` |
| `20261225230000_umsa_official_card_sections.sql` | `20261225205424` | `20261225230000_umsa_official_card_sections` |
| `20261225243000_umsa_member_self_service_and_support.sql` | `20261225215123` | `umsa_member_self_service_and_support` |
| `20261225250000_umsa_activity_photo_pr.sql` | `20261225215449` | `umsa_activity_photo_pr` |
| `20261225260000_umsa_multiple_committees_and_reliable_profiles.sql` | `20261225222822` | `umsa_multiple_committees_and_reliable_profiles` |
| `20261225273000_umsa_committee_scope_reconciliation.sql` | `20261225223749` | `umsa_committee_scope_reconciliation` |
| `20261225274500_umsa_activity_photo_rpc_and_acl.sql` | `20261225224724` | `umsa_activity_photo_rpc_and_acl` |
| `20261226000000_umsa_activity_evaluations.sql` | `20261226044553` | `umsa_activity_evaluations` |
| `20261226001000_umsa_evaluation_read_rls.sql` | `20261226044817` | `umsa_evaluation_read_rls` |
| `20261226120000_umsa_english_names_and_section_cards.sql` | `20261226112427` | `20261226120000_umsa_english_names_and_section_cards` |
| `20261226121000_umsa_career_evaluation_attendees.sql` | `20261226172613` | `20261226121000_umsa_career_evaluation_attendees` |
| `20261226130000_umsa_member_directory_and_certificate_layout.sql` | `20261226172601` | `20261226130000_umsa_member_directory_and_certificate_layout` |
| `20261226140000_umsa_committee_english_names.sql` | `20261226173727` | `20261226140000_umsa_committee_english_names` |

For another existing project, inspect its migration history first and apply
only missing migrations in the order above. Do not use a timestamp-only diff to
decide whether the connector already applied one of these SQL files: the remote
version and name are both recorded above. For a new project, use `schema.sql`
instead of replaying the historical sequence.

## Follow-up migrations

The follow-up migrations above are recorded as applied to the current remote
project. `schema.sql` includes their final definitions for fresh installations;
for another existing project, inspect its history before applying them.
