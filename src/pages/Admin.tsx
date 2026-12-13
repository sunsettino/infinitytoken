import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { Empty, statusLabel } from '../components'
import { sizeLabel } from '../config'
import { ago, useAction, useAuth, useLive } from '../lib'
import { isStaff } from '../types'
import { Select } from '../ui/Select'
import { Tok } from '../token'

export default function Admin() {
  const { me } = useAuth()
  const [q, setQ] = useState('')
  const staff = isStaff(me?.role)
  const owner = me?.role === 'owner'
  const { data: disputes } = useLive(() => (staff ? api.adminDisputes() : Promise.resolve([])), [staff], [])
  const { data: users } = useLive(() => (staff ? api.adminUsers(q) : Promise.resolve([])), [staff, q], [])
  const [adj, setAdj] = useState<Record<string, string>>({})
  const { busy, run } = useAction()
  if (!staff) return <Empty title="Admins only" />
  const sorted = [...disputes].sort((a, b) => (a.status === 'disputed' ? -1 : 1) - (b.status === 'disputed' ? -1 : 1))
  return (
    <>
      <div className="page-head">
        <h1>Admin panel</h1>
        <p className="muted">{owner ? 'Owner: promote or remove admins and adjust balances in the Users table.' : 'Admin: resolve disputes and live matches.'}</p>
      </div>
      <h2 className="section-title">Disputes & live matches</h2>
      {sorted.length === 0 ? <p className="muted">Nothing to review.</p> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Status</th><th>Match</th><th>Reports</th><th>Entry</th><th>Started</th><th>Resolve</th></tr></thead>
            <tbody>
              {sorted.map((m) => (
                <tr key={m.id}>
                  <td><span className={`status status-${m.status}`}>{statusLabel[m.status]}</span></td>
                  <td><Link to={`/match/${m.id}`} className="link">{m.team1_name} vs {m.team2_name}</Link><br /><small className="muted">{sizeLabel(m.team_size)} {m.mode}</small></td>
                  <td className="small">{m.report1 ?? '—'} / {m.report2 ?? '—'}</td>
                  <td><Tok v={m.entry_fee} /></td>
                  <td className="muted">{ago(m.accepted_at ?? m.created_at)}</td>
                  <td className="row gap wrap-row">
                    <button className="chip-btn" disabled={busy} onClick={() => run(() => api.adminResolve(m.id, 1), 'Resolved')}>T1 wins</button>
                    <button className="chip-btn" disabled={busy} onClick={() => run(() => api.adminResolve(m.id, 2), 'Resolved')}>T2 wins</button>
                    <button className="chip-btn" disabled={busy} onClick={() => run(() => api.adminResolve(m.id, 'refund'), 'Refunded')}>Refund</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <h2 className="section-title">Users</h2>
      <input className="search" placeholder="Search username…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search users" />
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>User</th><th>Role</th><th className="right">Balance</th><th className="right">W/L</th>{owner && <th>Adjust balance</th>}</tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td><Link to={`/u/${u.username}`} className="link">{u.username}</Link><br /><small className="muted">{u.epic_name}</small></td>
                <td>
                  {owner && u.role !== 'owner' && u.id !== me?.id ? (
                    <Select size="sm" ariaLabel={`Role of ${u.username}`} value={u.role as 'user' | 'admin'} disabled={busy}
                      onChange={(r) => run(() => api.adminSetRole(u.id, r), `${u.username} is now ${r}`)}
                      options={[{ value: 'user', label: 'user' }, { value: 'admin', label: 'admin', color: '#ff4d6a' }]} />
                  ) : <span className={u.role === 'owner' ? 'chip chip-owner' : ''}>{u.role}</span>}
                </td>
                <td className="right"><Tok v={u.balance} /></td>
                <td className="right">{u.wins}/{u.losses}</td>
                {owner && (
                  <td>
                    <span className="row gap">
                      <input className="tiny" type="number" step="0.01" placeholder="±0.00" value={adj[u.id] ?? ''} onChange={(e) => setAdj({ ...adj, [u.id]: e.target.value })} aria-label={`Adjust ${u.username}`} />
                      <button className="chip-btn" disabled={busy || !adj[u.id]} onClick={() => run(() => api.adminAdjustBalance(u.id, Math.round(Number(adj[u.id]) * 100), 'Manual adjustment'), 'Balance updated').then((ok) => ok && setAdj({ ...adj, [u.id]: '' }))}>Apply</button>
                    </span>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}
