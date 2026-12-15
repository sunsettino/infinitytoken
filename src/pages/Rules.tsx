import { Link } from 'react-router-dom'
import { BRAND, MAP_CODES, MIN_ENTRY, MIN_WITHDRAW, PLATFORM_FEE, sizeLabel } from '../config'
import { Tok } from '../token'

export default function Rules() {
  const fee = Math.round(PLATFORM_FEE * 100)
  return (
    <div className="narrow prose">
      <h1>Rules & FAQ</h1>

      <h2>Match flow</h2>
      <ol>
        <li>A player or team creates a match: mode, team size, region, platform, first-to and entry fee.</li>
        <li>Entry fees of every player on the roster are locked in escrow immediately.</li>
        <li>When an opponent accepts, their entries are locked too and the match goes <b>Live</b>.</li>
        <li>The <b>host</b> (team that created the match) makes a private lobby or loads the map code and shares it in the match chat.</li>
        <li>Play the agreed first-to. Record your gameplay — it's your proof.</li>
        <li>Both teams report. A team reporting a loss ends the match instantly and pays the winner.</li>
        <li>If both teams claim the win, the match is <b>disputed</b>; staff review proof and decide. Funds stay locked meanwhile.</li>
      </ol>

      <h2>Payouts</h2>
      <p>The pot is all entries combined. {BRAND.name} keeps a {fee}% service fee; the rest is split equally among the winning players.
        Example: 1v1 with <Tok v={500} /> entry → pot <Tok v={1000} /> → winner gets <Tok v={Math.round(1000 * (1 - PLATFORM_FEE))} />.</p>

      <h2>General rules</h2>
      <ul>
        <li>One account per person. Your Epic username must be correct and match the account you play on.</li>
        <li>No cheating, macros that give an unfair advantage, teaming, account sharing or smurfing for someone else.</li>
        <li>Only roster players may play. Substitutes forfeit the match.</li>
        <li>If an opponent doesn't show up within 15 minutes, post proof in chat and report the win.</li>
        <li>Disconnections: the round is replayed if both teams agree, otherwise it counts.</li>
        <li>False reports, abuse or fake proof = loss of the match, balance hold and ban.</li>
        <li>Cancelling a live match requires both teams to agree (Request cancel).</li>
      </ul>

      <h2 id="terms">Terms (summary)</h2>
      <ul>
        <li>You must be 18+ and allowed to take part in skill-based competitions with entry fees where you live.</li>
        <li>Withdrawals may require identity verification (KYC). We can hold funds during investigations.</li>
        <li>{BRAND.name} is not affiliated with Epic Games. Fortnite is a trademark of Epic Games, Inc.</li>
        <li>Play responsibly. Never wager money you can't afford to lose.</li>
      </ul>

      <h2>FAQ</h2>
      <h3>Can I play with friends?</h3>
      <p>Yes — create a team in <b>Teams</b>, invite friends by username, then create or accept 2v2, 3v3 or 4v4 matches choosing your roster.</p>
      <h3>What is Cover / Take win?</h3>
      <p>In 2v2, 3v3 and 4v4 you can <b>Cover</b> a teammate: you pay their entry fee. If you win and you ticked <b>Take win</b>, you receive their whole share
        of the prize. Without Take win, you get back the entry you covered and your teammate keeps the profit. If you lose, the covered entry is lost.</p>
      <h3>Who are MOD and OWNER in the chat?</h3>
      <p><b>OWNER</b> marks the site owners. <b>MOD</b> marks a staff member who joined your match to help (for example in a dispute). Staff never judge matches they play in.</p>
      <h3>Which maps do we play?</h3>
      <p>Every match uses the official map for its mode and team size — the code is shown in the match room.</p>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Mode</th>{[1, 2, 3, 4].map((n) => <th key={n}>{sizeLabel(n)}</th>)}</tr></thead>
          <tbody>
            {Object.entries(MAP_CODES).map(([mode, codes]) => (
              <tr key={mode}><td>{mode}</td>{[1, 2, 3, 4].map((n) => <td key={n} className="small">{codes[n] ?? '—'}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3>How do I buy tokens?</h3>
      <p>In <b>Shop → Tokens</b> choose <b>PayPal</b> or <b>USDC</b>, then pick a pack (1 token = €1).</p>
      <ul>
        <li><b>PayPal:</b> send the exact price in euros to the paypal.me shown at checkout as <b>Friends &amp; Family</b>, with <b>no note</b>.
          Then type the email of the PayPal account you paid from. Tokens arrive automatically, usually within a minute.</li>
        <li><b>USDC on the Solana network</b> (from Phantom, Solflare or an exchange such as Binance or Coinbase): you get your own payment address and the exact amount, updated live.
          Tokens arrive automatically, usually in under a minute after the payment reaches our wallet.</li>
      </ul>
      <h3>What if I pay the wrong amount or the wrong way?</h3>
      <p>Mistakes are <b>not refunded</b>. <b>Too little:</b> nothing is credited until the rest arrives (payments add up). <b>Too much:</b> you get only the tokens of your pack, the extra is kept.</p>
      <ul>
        <li><b>PayPal:</b> send the rest from the <b>same PayPal account</b>. Payments sent as Goods &amp; Services, in another currency or to another account are held for a staff check.
          A PayPal email can be used by one ClutchVS account only.</li>
        <li><b>USDC:</b> send the rest to the <b>same address</b>. Another network or token, or another address: the money is lost. Payments under 1 USDC are lost.</li>
      </ul>
      <p>Details in the <Link to="/terms" className="link">Terms of Service</Link>.</p>
      <h3>How do referrals work?</h3>
      <p>In <b>Referrals</b> generate your link and share it. A friend counts once they've created a new account from it and linked <b>Discord</b> and <b>Epic Games</b>.
        Rewards arrive automatically: 1 friend = 5 Snipes, 3 friends = 0.50 tokens, 5 friends = 1 free Legend Wheel spin, 10 friends = 30 days of VIP.</p>
      <h3>What are VIP and VIP+?</h3>
      <p>Monthly plans in <b>Shop → Explore VIP</b>, paid in tokens. Each purchase lasts 30 days and doesn't renew by itself: buy again to extend.</p>
      <ul>
        <li><b>VIP</b> (<Tok v={300} /> / 30 days): purple VIP tag next to your name, 5 Snipes, 5% fee on tips you send, priority support.</li>
        <li><b>VIP+</b> (<Tok v={800} /> / 30 days): gold shining name and gold VIP+ tag, 10 Snipes, 5 Streak Shields, 1% fee on tips you send, priority support.</li>
      </ul>
      <p>Snipes and Shields arrive when your plan starts and then every 30 days while it's active: buying more months adds days, it doesn't give the next months' perks early. Upgrading from VIP to VIP+ keeps the value of the VIP days you had left and tops up this month to VIP+ perks. You can also gift VIP or VIP+ to another player: they get 30 days.</p>
      <h3>Can I tip other players?</h3>
      <p>Yes: press <b>Tip</b> on a player's card or profile. From <Tok v={10} /> to <Tok v={50000} /> per tip, with an optional message.
        A 10% fee applies (5% with VIP, 1% with VIP+): tip <Tok v={1000} /> and the player receives <Tok v={900} />. Tips arrive instantly and can't be undone. They don't count in wins, earnings or leaderboards.</p>
      <h3>Is there a minimum entry or withdrawal?</h3>
      <p>Every match has an entry fee of at least <Tok v={MIN_ENTRY} />. Withdrawals start from <Tok v={MIN_WITHDRAW} />.</p>
      <h3>Which games are supported?</h3>
      <p>Fortnite right now. More games are coming.</p>
    </div>
  )
}
