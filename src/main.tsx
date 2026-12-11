import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter, Route, Routes } from 'react-router-dom'
import { Empty, Layout, RequireAuth } from './components'
import { AuthProvider, ToastProvider } from './lib'
import { Leaderboard, Profile, Settings, Wallet } from './pages/Account'
import Admin from './pages/Admin'
import { Login, Register } from './pages/Auth'
import Home from './pages/Home'
import MatchRoom from './pages/MatchRoom'
import { CreateMatch, Lobby } from './pages/Matches'
import Rules from './pages/Rules'
import { TeamDetail, Teams } from './pages/Teams'
import './styles.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HashRouter>
      <ToastProvider>
        <AuthProvider>
          <Layout>
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/matches" element={<Lobby />} />
              <Route path="/match/:id" element={<MatchRoom />} />
              <Route path="/create" element={<RequireAuth><CreateMatch /></RequireAuth>} />
              <Route path="/teams" element={<RequireAuth><Teams /></RequireAuth>} />
              <Route path="/team/:id" element={<TeamDetail />} />
              <Route path="/wallet" element={<RequireAuth><Wallet /></RequireAuth>} />
              <Route path="/settings" element={<RequireAuth><Settings /></RequireAuth>} />
              <Route path="/admin" element={<RequireAuth><Admin /></RequireAuth>} />
              <Route path="/leaderboard" element={<Leaderboard />} />
              <Route path="/u/:username" element={<Profile />} />
              <Route path="/rules" element={<Rules />} />
              <Route path="/login" element={<Login />} />
              <Route path="/register" element={<Register />} />
              <Route path="*" element={<Empty title="Page not found" />} />
            </Routes>
          </Layout>
        </AuthProvider>
      </ToastProvider>
    </HashRouter>
  </StrictMode>,
)
