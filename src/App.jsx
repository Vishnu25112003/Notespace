import { Fragment, lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import { ThemeProvider } from './context/ThemeContext.jsx';
import LockGate from './components/common/LockGate.jsx';
import SignIn from './pages/SignIn.jsx';
import HomeScreen, { NotesScreen } from './pages/HomeScreen.jsx';
import SimpleList from './pages/SimpleList.jsx';
import SimpleEditor from './pages/SimpleEditor.jsx';
import SectionList from './pages/SectionList.jsx';
import SectionWorkspace from './pages/SectionWorkspace.jsx';
import PageEditor from './pages/PageEditor.jsx';
import TaskList from './pages/TaskList.jsx';
import TaskEditor from './pages/TaskEditor.jsx';
import { ConflictList, ConflictView } from './pages/Conflicts.jsx';
import { OfflineBar } from './components/common/SyncStatus.jsx';
import Loader from './components/common/Loader.jsx';
import { useReminders } from './reminders.js';

const VaultApp = lazy(() => import('./vault/VaultApp.jsx'));

// A fresh editor for each note: leaving one saves it, and two notes can never mix
function OnePerPath({ children }) {
  return <Fragment key={useLocation().pathname}>{children}</Fragment>;
}

function Screens() {
  const { account } = useAuth();
  useReminders(account);
  if (!account) return <SignIn />;
  return (<>
    <OfflineBar />
    <Routes>
      <Route path="/" element={<HomeScreen />} />
      <Route path="/notes" element={<NotesScreen />} />
      <Route path="/simple" element={<SimpleList />} />
      <Route path="/simple/:id" element={<OnePerPath><SimpleEditor /></OnePerPath>} />
      <Route path="/sections" element={<SectionList />} />
      <Route path="/sections/:sectionId" element={<SectionWorkspace />}>
        <Route path="pages/:pageId" element={<OnePerPath><PageEditor /></OnePerPath>} />
      </Route>
      <Route path="/tasks" element={<TaskList />} />
      <Route path="/tasks/:id" element={<OnePerPath><TaskEditor /></OnePerPath>} />
      <Route path="/vault/*" element={<Suspense fallback={<Loader fullScreen />}><VaultApp /></Suspense>} />
      <Route path="/conflicts" element={<ConflictList />} />
      <Route path="/conflicts/:id" element={<OnePerPath><ConflictView /></OnePerPath>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  </>);
}

export default function App() {
  return (
    <ThemeProvider>
      <LockGate>
        <BrowserRouter>
          <AuthProvider>
            <Screens />
          </AuthProvider>
        </BrowserRouter>
      </LockGate>
    </ThemeProvider>
  );
}
