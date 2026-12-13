import { Link } from 'react-router-dom'
import { api } from '../api'
import { MatchCard } from '../components'
import { BRAND, GAMES, PLATFORM_FEE } from '../config'
import { useAuth, useLive } from '../lib'
import { LoginButton } from '../loginModal'
import { Tok } from '../token'

export default function Home() {
  const { me } = useAuth()
  const { data: open } = useLive(() => api.listMatches({ status: 'open' }), [], [])
  const { data: top } = useLive(() => api.leaderboard('earnings'), [], [])
  return (
    <>
      <section className="hero">
        <div className="hero-text">
          <p className="eyebrow">Fortnite wagers · 1v1 to 4v4</p>
          <h1>Your skill.<br /><span className="cash">Your payout.</span></h1>
          <p className="lead">
            Challenge players and squads in Box Fights, Zone Wars and Realistics. Entry fees are held in escrow,
            the winner takes the pot. No luck, just clutch.
          </p>
          <div className="row gap">
            <Link to="/matches" className="btn btn-primary btn-lg">Find a match</Link>
            {!me && <LoginButton next="/matches" className="btn btn-ghost btn-lg">Create account</LoginButton>}
            {me && <Link to="/create" className="btn btn-ghost btn-lg">Create match</Link>}
          </div>
        </div>
        <div className="hero-stats">
          <div className="stat"><b>{open.length}</b><span>open matches</span></div>
          <div className="stat"><b>{Math.round((1 - PLATFORM_FEE) * 100)}%</b><span>of the pot to winners</span></div>
          <div className="stat"><b>1v1–4v4</b><span>solo or with your team</span></div>
        </div>
      </section>

      <section className="section">
        <h2 className="section-title">How it works</h2>
        <ol className="steps">
          <li><b>1. Create or join</b><span>Pick mode, region, first-to and entry fee — or accept an open challenge.</span></li>
          <li><b>2. Funds go to escrow</b><span>Every player's entry is locked the moment the match is created or accepted.</span></li>
          <li><b>3. Play in Fortnite</b><span>The host shares a private lobby / map code in the match chat. Play the first-to.</span></li>
          <li><b>4. Report & get paid</b><span>Both teams report. Winner gets the pot instantly. Disputes go to staff with proof.</span></li>
        </ol>
      </section>

      <section className="section">
        <div className="section-head">
          <h2 className="section-title">Open matches</h2>
          <Link to="/matches" className="link">View all →</Link>
        </div>
        <div className="grid-cards">
          {open.slice(0, 6).map((m) => <MatchCard key={m.id} m={m} />)}
        </div>
        {open.length === 0 && <p className="muted">No open matches right now. <Link to="/create" className="link">Create the first one.</Link></p>}
      </section>

      <section className="section two-col">
        <div>
          <h2 className="section-title">Games</h2>
          <div className="games">
            {GAMES.map((g) => (
              <div key={g.id} className={`game-tile ${g.available ? '' : 'soon'}`} style={{ ['--game' as string]: g.accent }}>
                <span className="game-short">{g.short}</span>
                <span>{g.name}</span>
                <small>{g.available ? 'Live' : 'Coming soon'}</small>
              </div>
            ))}
          </div>
        </div>
        <div>
          <div className="section-head">
            <h2 className="section-title">Top earners</h2>
            <Link to="/leaderboard" className="link">Leaderboard →</Link>
          </div>
          <ol className="mini-board">
            {top.slice(0, 5).map((p, i) => (
              <li key={p.id}><span className="rank">#{i + 1}</span><Link to={`/u/${p.username}`}>{p.username}</Link><b className="cash"><Tok v={p.earnings} /></b></li>
            ))}
          </ol>
        </div>
      </section>

      <section className="section cta">
        <h2>Ready to prove it?</h2>
        <p className="muted">Join {BRAND.name}, link your Epic name, and queue your first match in under a minute.</p>
        {me ? <Link to="/matches" className="btn btn-primary btn-lg">Go to matches</Link> : <LoginButton next="/matches" className="btn btn-primary btn-lg">Sign up free</LoginButton>}
      </section>
    </>
  )
}
