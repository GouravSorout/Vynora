import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from './auth.jsx';
import Layout from './components/Layout.jsx';
import AuthPage from './pages/AuthPage.jsx';
import Feed from './pages/Feed.jsx';
import Explore from './pages/Explore.jsx';
import Create from './pages/Create.jsx';
import PostPage from './pages/PostPage.jsx';
import Profile from './pages/Profile.jsx';
import Messages from './pages/Messages.jsx';
import Reels from './pages/Reels.jsx';
import NewReel from './pages/NewReel.jsx';
import Chat from './pages/Chat.jsx';
import PrivateColumn from './pages/PrivateColumn.jsx';
import ChatSettings from './pages/ChatSettings.jsx';
import StoryViewer from './pages/StoryViewer.jsx';
import SecuritySettings from './pages/SecuritySettings.jsx';
import Logo from './components/Logo.jsx';

export default function App() {
  const { user, loading } = useAuth();

  if (loading) return <div className="splash"><Logo size={88} /></div>;
  if (!user) return <AuthPage />;

  return (
    <Routes>
      <Route path="/stories/:username" element={<StoryViewer />} />
      <Route element={<Layout />}>
        <Route path="/" element={<Feed />} />
        <Route path="/explore" element={<Explore />} />
        <Route path="/create" element={<Create />} />
        <Route path="/post/:id" element={<PostPage />} />
        <Route path="/u/:username" element={<Profile />} />
        <Route path="/security" element={<SecuritySettings />} />
        <Route path="/reels" element={<Reels />} />
        <Route path="/reels/new" element={<NewReel />} />
        <Route path="/reels/:id" element={<Reels />} />
        <Route path="/messages" element={<Messages />} />
        <Route path="/messages/private" element={<PrivateColumn />} />
        <Route path="/messages/settings" element={<ChatSettings />} />
        <Route path="/messages/:username" element={<Chat />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
