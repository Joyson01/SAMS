import React, { useState } from 'react';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { DashboardLayout } from './layouts/DashboardLayout';
import { permittedPage } from './layouts/navigation';

const StudentOverview = React.lazy(() => import('./features/academics/AcademicWorkspace').then(module => ({ default: module.StudentOverview })));
const MyClasses = React.lazy(() => import('./features/academics/AcademicWorkspace').then(module => ({ default: module.MyClasses })));
const TeacherProfiles = React.lazy(() => import('./features/academics/AcademicWorkspace').then(module => ({ default: module.TeacherProfiles })));
const AcademicNotices = React.lazy(() => import('./features/academics/AcademicWorkspace').then(module => ({ default: module.AcademicNotices })));
const Preferences = React.lazy(() => import('./features/academics/AcademicWorkspace').then(module => ({ default: module.Preferences })));
const MarksPage = React.lazy(() => import('./features/academics/MarksPage').then(module => ({ default: module.MarksPage })));
const EventsPage = React.lazy(() => import('./features/academics/EventsPage').then(module => ({ default: module.EventsPage })));
const TeacherDashboard = React.lazy(() => import('./features/teaching/TeachingWorkspace').then(module => ({ default: module.TeacherDashboard })));
const TeacherTimetable = React.lazy(() => import('./features/teaching/TeachingWorkspace').then(module => ({ default: module.TeacherTimetable })));
const TeachingAdministration = React.lazy(() => import('./features/teaching/TeachingWorkspace').then(module => ({ default: module.TeachingAdministration })));
const TeacherLogbook = React.lazy(() => import('./features/teaching/TeachingWorkspace').then(module => ({ default: module.TeacherLogbook })));

const TimetableEditor = React.lazy(() => import('./features/academics/TimetableEditor').then(module => ({ default: module.TimetableEditor })));
const LaptopAttendancePage = React.lazy(() => import('./features/live/LaptopAttendancePage').then(module => ({ default: module.LaptopAttendancePage })));
const RecognitionTestPage = React.lazy(() => import('./features/recognition/RecognitionTestPage').then(module => ({ default: module.RecognitionTestPage })));
const AnonymousDetectionPage = React.lazy(() => import('./features/detection/AnonymousDetectionPage').then(module => ({ default: module.AnonymousDetectionPage })));
const AcademicTools = React.lazy(() => import('./features/academics/AcademicTools').then(module => ({ default: module.AcademicTools })));
const UsersPage = React.lazy(() => import('./features/users/UsersPage').then(module => ({ default: module.UsersPage })));
const DepartmentPage = React.lazy(() => import('./features/department/DepartmentPage').then(module => ({ default: module.DepartmentPage })));
const MyAttendancePage = React.lazy(() => import('./features/users/MyAttendancePage').then(module => ({ default: module.MyAttendancePage })));
const DashboardOverview = React.lazy(() => import('./pages/DashboardOverview').then(module => ({ default: module.DashboardOverview })));
const StudentListPage = React.lazy(() => import('./features/students/StudentListPage').then(module => ({ default: module.StudentListPage })));
const FaceEnrollmentPage = React.lazy(() => import('./features/enrollment/FaceEnrollmentPage').then(module => ({ default: module.FaceEnrollmentPage })));
const AttendancePage = React.lazy(() => import('./features/attendance/AttendancePage').then(module => ({ default: module.AttendancePage })));
const MediaAttendancePage = React.lazy(() => import('./features/media/MediaAttendancePage').then(module => ({ default: module.MediaAttendancePage })));
const ReportsPage = React.lazy(() => import('./features/reports/ReportsPage').then(module => ({ default: module.ReportsPage })));
const SubjectManagementPage = React.lazy(() => import('./features/subjects/SubjectManagementPage').then(module => ({ default: module.SubjectManagementPage })));
const TimetablePage = React.lazy(() => import('./features/timetable/TimetablePage').then(module => ({ default: module.TimetablePage })));
const SettingsPage = React.lazy(() => import('./features/settings/SettingsPage').then(module => ({ default: module.SettingsPage })));
const AuditLogsPage = React.lazy(() => import('./features/security/AuditLogsPage').then(module => ({ default: module.AuditLogsPage })));

const StudentTimetable = React.lazy(() => import('./features/timetable/StudentTimetable'));
const Classmates = React.lazy(() => import('./components/Classmates').then(module => ({ default: module.Classmates })));
const ClassSpace = React.lazy(() => import('./components/ClassSpace'));
const ClassroomBoard = React.lazy(() => import('./components/ClassroomBoard'));
const SemesterResults = React.lazy(() => import('./components/SemesterResults').then(module => ({ default: module.SemesterResults })));

type WorkspaceProps = {
  role: string;
  userName: string;
  userId: string;
  avatarUrl: string | null;
  activeTab: string;
  enrollingStudentId?: string;
  setActiveTab: (tab: string) => void;
  setEnrollingStudentId: (id?: string) => void;
  handleLogout: () => Promise<void>;
};

export default function AuthenticatedWorkspace({
  role, userName, userId, avatarUrl, activeTab, enrollingStudentId,
  setActiveTab, setEnrollingStudentId, handleLogout,
}: WorkspaceProps) {
  const [chatSelection, setChatSelection] = useState<{ peerId: string }>();

  const currentTab = permittedPage(activeTab, role);
  const academicTab = ['classroom', 'semester-results'].includes(currentTab);
  const handleNavigate = (tab: string, studentId?: string) => {
    const next = permittedPage(tab, role);
    if (!next || (next === currentTab && !studentId)) return;
    const destination = new URL('/', window.location.origin);
    destination.searchParams.set('page', next);
    if (studentId) destination.searchParams.set('student_id', studentId);
    history.pushState(null, '', destination);
    setEnrollingStudentId(studentId);
    setActiveTab(next);
    document.getElementById('main-content')?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  };

  return (
    <ErrorBoundary fallbackTitle="Application Error" fallbackMessage="An error occurred in the workspace layout.">
      <DashboardLayout
        role={role}
        userName={userName}
        avatarUrl={avatarUrl}
        onLogout={handleLogout}
        activeTab={currentTab}
        openChat={peerId => { setChatSelection({ peerId }); handleNavigate("messages"); }}
        setActiveTab={handleNavigate}
      >
        <ErrorBoundary key={activeTab} fallbackTitle={`Error in ${activeTab.toUpperCase()}`}>
          {currentTab === 'student-overview' && <StudentOverview onNavigate={handleNavigate}/>}
          {currentTab === 'academic-notices' && <AcademicNotices role={role} onNavigate={handleNavigate}/>}
          {currentTab === 'preferences' && <Preferences/>}
          {currentTab === 'teacher-overview' && <TeacherDashboard onNavigate={handleNavigate}/>}
          {currentTab === 'teacher-timetable' && <TeacherTimetable onNavigate={handleNavigate}/>}
          {currentTab === 'teacher-classes' && <MyClasses onNavigate={handleNavigate}/>}
          {currentTab === 'teacher-logbook' && <TeacherLogbook admin={role === 'ADMIN'}/>}
          {currentTab === 'teaching-admin' && <TeachingAdministration/>}
          {['teacher-profile','teacher-profiles'].includes(currentTab) && <TeacherProfiles admin={role === 'ADMIN'}/>}
          {currentTab === 'events' && <EventsPage role={role}/>}
          {currentTab === 'marks' && <MarksPage role={role}/>}
          {currentTab === 'my-attendance' && role === 'STUDENT' && <MyAttendancePage />}
          {currentTab === 'student-profile' && role === 'STUDENT' && <MyAttendancePage profileView />}
          {currentTab === 'my-timetable' && role === 'STUDENT' && <StudentTimetable />}
          {currentTab === 'classmates' && role === 'STUDENT' && <ClassSpace />}
          {currentTab === 'messages' && ['STUDENT', 'FACULTY', 'ADMIN'].includes(role) && <Classmates role={role} key={userId} accountId={userId} selection={chatSelection} onSelectionHandled={() => setChatSelection(undefined)} />}
          {academicTab && currentTab === 'classroom' && <ClassroomBoard />}
          {academicTab && currentTab === 'semester-results' && <SemesterResults studentView={role === 'STUDENT'} />}
          {currentTab === 'department' && role === 'HOD' && <DepartmentPage />}
          {role !== 'STUDENT' && role !== 'HOD' && <>
          {currentTab === 'recognition-test' && role === 'ADMIN' && <RecognitionTestPage />}
          {currentTab === 'anonymous-detection' && ['ADMIN','FACULTY'].includes(role) && <AnonymousDetectionPage />}
          {currentTab === 'users' && role === 'ADMIN' && <UsersPage />}
          {currentTab === 'dashboard' && role !== 'FACULTY' && <DashboardOverview onNavigate={handleNavigate} admin={role === 'ADMIN'} />}
          {currentTab === 'students' && <StudentListPage canEditPrivateProfile={role === 'ADMIN'} onNavigate={handleNavigate} canManage={role === 'ADMIN' || role === 'OPERATOR'} />}
          {currentTab === 'subjects' && role === 'ADMIN' && <><SubjectManagementPage onNavigate={handleNavigate} /><AcademicTools /></>}
          {currentTab === 'timetable' && <><TimetablePage onNavigate={handleNavigate} canEdit={role === 'ADMIN'} />{role === 'ADMIN' && <TimetableEditor />}</>}
          {currentTab === 'enrollment' && (
            <FaceEnrollmentPage
              initialStudentId={enrollingStudentId}
              canRemoveFaceData={role === 'ADMIN'}
              onNavigate={role === 'ADMIN' ? handleNavigate : undefined}
            />
          )}
          {currentTab === 'live' && <LaptopAttendancePage />}
          {currentTab === 'media' && <MediaAttendancePage onNavigate={handleNavigate} />}
          {currentTab === 'attendance' && <AttendancePage />}
          {currentTab === 'audit' && <AuditLogsPage />}
          {currentTab === 'reports' && <ReportsPage />}
          {currentTab === 'settings' && role === 'ADMIN' && <SettingsPage />}
          </>}
        </ErrorBoundary>
      </DashboardLayout>
    </ErrorBoundary>
  );
}
