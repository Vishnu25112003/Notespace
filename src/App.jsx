import { Fragment } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import { ThemeProvider } from './context/ThemeContext.jsx';
import LockGate from './components/common/LockGate.jsx';
import SignIn from './pages/SignIn.jsx';
import HomeScreen from './pages/HomeScreen.jsx';
import SimpleList from './pages/SimpleList.jsx';
import SimpleEditor from './pages/SimpleEditor.jsx';
import SectionList from './pages/SectionList.jsx';
import SectionWorkspace from './pages/SectionWorkspace.jsx';
import PageEditor from './pages/PageEditor.jsx';

// A fresh editor for each note: leaving one saves it, and two notes can never mix
function OnePerPath({ children }) {
  return <Fragment key={useLocation().pathname}>{children}</Fragment>;
}

function Screens() {
  const { account } = useAuth();
  if (!account) return <SignIn />;
  return (
    <Routes>
      <Route path="/" element={<HomeScreen />} />
      <Route path="/simple" element={<SimpleList />} />
      <Route path="/simple/:id" element={<OnePerPath><SimpleEditor /></OnePerPath>} />
      <Route path="/sections" element={<SectionList />} />
      <Route path="/sections/:sectionId" element={<SectionWorkspace />}>
        <Route path="pages/:pageId" element={<OnePerPath><PageEditor /></OnePerPath>} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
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
