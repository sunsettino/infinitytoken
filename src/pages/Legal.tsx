import { Link } from 'react-router-dom'
import { BRAND } from '../config'

const UPDATED = '11 December 2026'

export function Privacy() {
  return (
    <div className="narrow prose">
      <h1>Privacy Policy</h1>
      <p className="muted">Last updated: {UPDATED}</p>
      <p>This policy explains what data {BRAND.name} ("we") collects when you use {BRAND.domain} and the site at sunsettino.github.io/infinitytoken, and how we use it.</p>

      <h2>Data we collect</h2>
      <ul>
        <li><b>Discord account</b> (when you log in): your Discord user ID, username, avatar and email address, provided by Discord with your consent. Your Discord display name and username are shown to other players on your player card.</li>
        <li><b>Epic Games account</b> (when you link it): your Epic account ID and display name, provided by Epic Games with your consent ("Basic Profile"). We do not receive your Epic password.</li>
        <li><b>Profile data you choose</b>: username, region, cosmetic items you own or equip.</li>
        <li><b>Activity</b>: matches you create or join, results you report, chat messages in match rooms, teams, wallet transactions and notifications.</li>
        <li><b>Technical data</b>: session tokens stored in your browser to keep you logged in.</li>
      </ul>

      <h2>How we use it</h2>
      <ul>
        <li>To run your account, matchmaking, teams, the shop and leaderboards.</li>
        <li>To show your Epic display name to opponents so they can add you in Fortnite, and keep it in sync with Epic.</li>
        <li>To resolve disputes, prevent cheating, fraud and multi-accounting.</li>
        <li>To meet legal obligations (for example payment and identity checks before withdrawals).</li>
      </ul>

      <h2>What is public</h2>
      <p>Your username, avatar, decoration, Epic display name, region, stats and leaderboard positions are visible to other players. Your email, wallet balance and transactions are private.</p>

      <h2>Sharing</h2>
      <p>We do not sell your data. We use service providers to run the site: Supabase (database and authentication), GitHub Pages (hosting), Discord and Epic Games (login). They process data only to provide their service.</p>

      <h2>Retention and your rights</h2>
      <p>We keep your data while your account is active and as long as required by law afterwards. You can ask to access, correct or delete your data, or unlink Discord/Epic, by writing to <a className="link" href={`mailto:${BRAND.supportEmail}`}>{BRAND.supportEmail}</a>. If you are in the EU you also have the rights granted by the GDPR, including complaining to your data-protection authority.</p>

      <h2>Age</h2>
      <p>{BRAND.name} is only for people aged 18 or over.</p>

      <h2>Contact</h2>
      <p><a className="link" href={`mailto:${BRAND.supportEmail}`}>{BRAND.supportEmail}</a> · See also our <Link to="/terms" className="link">Terms of Service</Link>.</p>
    </div>
  )
}

export function Terms() {
  return (
    <div className="narrow prose">
      <h1>Terms of Service</h1>
      <p className="muted">Last updated: {UPDATED}</p>
      <ul>
        <li>You must be 18 or older and allowed to take part in skill-based competitions with entry fees where you live.</li>
        <li>One account per person. You log in with Discord and must link your own Epic Games account.</li>
        <li>Matches follow the <Link to="/rules" className="link">Rules</Link>. Cheating, false reports, account sharing or fake proof lead to loss of the match, balance holds and bans.</li>
        <li>Entry fees are held in escrow until the match is settled; {BRAND.name} keeps a service fee from each pot.</li>
        <li>Cosmetic items (avatars, decorations, titles, wheel rewards) have no cash value and cannot be exchanged for money.</li>
        <li>Custom titles and chat messages must not contain insults, slurs or hate speech. Banned words are blocked or replaced with asterisks; abuse can lead to removal of the title without refund and to a ban.</li>
        <li>Withdrawals may require identity verification. We may hold funds during investigations.</li>
        <li>{BRAND.name} is not affiliated with, endorsed or sponsored by Epic Games, Inc. or Discord Inc.</li>
        <li>We may update these terms; continued use means you accept the new version.</li>
      </ul>
      <p>Contact: <a className="link" href={`mailto:${BRAND.supportEmail}`}>{BRAND.supportEmail}</a> · <Link to="/privacy" className="link">Privacy Policy</Link></p>
    </div>
  )
}
