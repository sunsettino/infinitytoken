import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { Empty, Layout, RequireAuth } from './components'
import { AuthProvider, ToastProvider, useAuth } from './lib'
import { Profile } from './pages/Account'
import Dashboard from './pages/Dashboard'
import Leaderboard from './pages/Leaderboard'
import Admin from './pages/Admin'
import { Login, Register, Welcome, needsOnboarding } from './pages/Auth'
import Home from './pages/Home'
import MatchRoom from './pages/MatchRoom'
import { CreateMatch, Lobby } from './pages/Matches'
import Rules from './pages/Rules'
import Shop from './pages/Shop'
import Referrals from './pages/Referrals'
import { ReferralLanding, rememberRef, useReferralAttach } from './referral'
import { LiveProvider } from './live'
import { VipProvider } from './vip'
import { DiscordJoinToasts } from './discordJoin'
import Announcements from './pages/Announcements'
import { EpicCallback, useEpicAutoSync } from './epic'
import { LoginModalProvider, peekNext, takeNext } from './loginModal'
import { Privacy, Terms } from './pages/Legal'
import { TeamDetail } from './pages/Teams'
import './styles.css'

/** Sends users who logged in with Discord (no username / Epic name yet) to the profile step. */
function OnboardingGate() {
  const { me } = useAuth()
  useEpicAutoSync()
  useReferralAttach()
  const { pathname } = useLocation()
  if (needsOnboarding(me) && pathname !== '/welcome' && pathname !== '/rules' && pathname !== '/terms' && pathname !== '/privacy') return <Navigate to="/welcome" replace />
  // back from the Discord login (lands on "/"): continue where the player clicked "log in"
  if (me && pathname === '/' && peekNext()) return <Navigate to={takeNext()!} replace />
  return null
}

// invite link in the query string (clutchvs.com/?ref=CODE): remember it and clean the address bar
{
  const u = new URL(window.location.href)
  const ref = u.searchParams.get('ref')
  if (ref) { rememberRef(ref); u.searchParams.delete('ref'); window.history.replaceState(null, '', u.toString()) }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HashRouter>
      <ToastProvider>
        <AuthProvider>
          <LoginModalProvider>
          <LiveProvider><VipProvider>
          <Layout>
            <DiscordJoinToasts />
            <OnboardingGate />
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/matches" element={<Lobby />} />
              <Route path="/match/:id" element={<MatchRoom />} />
              <Route path="/create" element={<RequireAuth><CreateMatch /></RequireAuth>} />
              <Route path="/teams" element={<Navigate to="/dashboard?tab=teams" replace />} />
              <Route path="/team/:id" element={<TeamDetail />} />
              <Route path="/wallet" element={<Navigate to="/dashboard?tab=wallet" replace />} />
              <Route path="/dashboard" element={<RequireAuth><Dashboard /></RequireAuth>} />
              <Route path="/settings" element={<Navigate to="/dashboard" replace />} />
              <Route path="/admin" element={<RequireAuth><Admin /></RequireAuth>} />
              <Route path="/leaderboard" element={<Leaderboard />} />
              <Route path="/u/:username" element={<Profile />} />
              <Route path="/rules" element={<Rules />} />
              <Route path="/announcements" element={<Announcements />} />
              <Route path="/shop" element={<Shop />} />
              <Route path="/referrals" element={<Referrals />} />
              <Route path="/r/:code" element={<ReferralLanding />} />
              <Route path="/privacy" element={<Privacy />} />
              <Route path="/epic-callback" element={<EpicCallback />} />
              <Route path="/terms" element={<Terms />} />
              <Route path="/login" element={<Login />} />
              <Route path="/register" element={<Register />} />
              <Route path="/welcome" element={<Welcome />} />
              <Route path="*" element={<Empty title="Page not found" />} />
            </Routes>
          </Layout>
          </VipProvider></LiveProvider>
          </LoginModalProvider>
        </AuthProvider>
      </ToastProvider>
    </HashRouter>
  </StrictMode>,
)
