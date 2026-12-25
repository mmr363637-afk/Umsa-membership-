import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout';
import { RequireAuth, RequirePermission } from './components/RouteGuard';
import { Spinner, Toasts } from './components/ui';
import { useAuthStore } from './store/authStore';

const Activities = lazy(() => import('./pages/Activities'));
const ActivityDetail = lazy(() => import('./pages/ActivityDetail'));
const Cards = lazy(() => import('./pages/Cards'));
const Certificates = lazy(() => import('./pages/Certificates'));
const Committees = lazy(() => import('./pages/Committees'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
const Login = lazy(() => import('./pages/Login'));
const MemberProfile = lazy(() => import('./pages/MemberProfile'));
const Members = lazy(() => import('./pages/Members'));
const Messages = lazy(() => import('./pages/Messages'));
const MyProfile = lazy(() => import('./pages/MyProfile'));
const Register = lazy(() => import('./pages/Register'));
const Settings = lazy(() => import('./pages/Settings'));
const Templates = lazy(() => import('./pages/Templates'));
const Users = lazy(() => import('./pages/Users'));
const VerifyCertificate = lazy(() => import('./pages/VerifyCertificate'));
const VerifyMember = lazy(() => import('./pages/VerifyMember'));

const pageLoader = <div className="flex min-h-[50vh] items-center justify-center"><Spinner /></div>;
const routerBasename = import.meta.env.BASE_URL.replace(/\/$/, '') || '/';

export default function App() {
  const init = useAuthStore((s) => s.init);
  useEffect(() => { void init(); }, [init]);

  return (
    <BrowserRouter basename={routerBasename}>
      <Suspense fallback={pageLoader}>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/verify/certificate/:code" element={<VerifyCertificate />} />
          <Route path="/verify/member/:code" element={<VerifyMember />} />
          <Route
            element={
              <RequireAuth>
                <Layout />
              </RequireAuth>
            }
          >
            <Route index element={<Dashboard />} />
            <Route path="members" element={<RequirePermission permission="members.view"><Members /></RequirePermission>} />
            <Route path="members/:id" element={<RequirePermission permission="members.view"><MemberProfile /></RequirePermission>} />
            <Route path="my-profile" element={<MyProfile />} />
            <Route path="activities" element={<RequirePermission permission="activities.view"><Activities /></RequirePermission>} />
            <Route path="activities/:id" element={<RequirePermission permission="activities.view"><ActivityDetail /></RequirePermission>} />
            <Route path="certificates" element={<RequirePermission permission="certificates.view"><Certificates /></RequirePermission>} />
            <Route path="templates" element={<RequirePermission permission="templates.manage"><Templates /></RequirePermission>} />
            <Route path="cards" element={<RequirePermission permission="cards.view"><Cards /></RequirePermission>} />
            <Route path="messages" element={<RequirePermission permission="messages.view"><Messages /></RequirePermission>} />
            <Route path="committees" element={<RequirePermission permission="committees.manage"><Committees /></RequirePermission>} />
            <Route path="users" element={<RequirePermission permission="users.manage"><Users /></RequirePermission>} />
            <Route path="settings" element={<RequirePermission permission="settings.manage"><Settings /></RequirePermission>} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
      <Toasts />
    </BrowserRouter>
  );
}
