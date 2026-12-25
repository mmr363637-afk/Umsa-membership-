import { Link } from 'react-router-dom';
import { Button, EmptyState } from '../components/ui';
import { useAuthStore } from '../store/authStore';
import MemberProfile from './MemberProfile';

export default function MyProfile() {
  const profile = useAuthStore((s) => s.profile);
  if (!profile?.member_id) {
    return (
      <EmptyState
        title="حساب شما به عضو متصل نیست"
        description="برای مشاهده سوابق شخصی، با مدیر انجمن تماس بگیرید تا حساب کاربری به پرونده عضو متصل شود."
        action={<Link to="/"><Button variant="secondary">بازگشت به داشبورد</Button></Link>}
      />
    );
  }
  return <MemberProfile memberId={profile.member_id} />;
}
