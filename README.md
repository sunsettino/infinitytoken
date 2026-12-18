# ClutchVS — piattaforma wager per Fortnite (e altri giochi in futuro)

Sito di match a soldi/XP tra giocatori: **1v1, 2v2, 3v3, 4v4**, team con amici, escrow delle quote,
report del risultato, dispute gestite dallo staff, wallet, classifica, notifiche, pannello admin.

## Come funziona (flusso di un match)

1. **Crea** un match: modalità (Box Fight, Zone Wars, Realistic…), team size, regione, piattaforma, first-to, quota.
2. La quota di **ogni giocatore del roster** viene bloccata subito (escrow).
3. Un avversario **accetta** → anche le sue quote vanno in escrow → match **Live**.
4. L'host crea la private match / map code in Fortnite e lo scrive nella **chat del match**.
5. Entrambe le squadre **riportano** il risultato:
   - una squadra dice "abbiamo perso" → l'altra vince subito e riceve il premio;
   - entrambe dicono "abbiamo vinto" → **disputa** → lo staff decide (vincitore o rimborso).
6. Pot = quota × giocatori × 2, la piattaforma trattiene il **10%** (`PLATFORM_FEE`), il resto va ai vincitori.
7. Annullamento: prima che qualcuno accetti → il creatore annulla e tutti sono rimborsati; dopo → serve l'accordo di entrambe le squadre.

## Due modalità

| | Demo (default) | Reale (Supabase) |
|---|---|---|
| Dati | nel browser (localStorage) | database Postgres |
| Utenti veri tra loro | no (bot simulati) | sì |
| Sicurezza soldi | nessuna | tutta lato server (funzioni SQL + RLS) |
| Setup | zero | 10 minuti (vedi sotto) |

Il sito passa automaticamente alla modalità reale quando trova `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`.

## Attivare il backend reale (gratis) — passi manuali

1. Crea un account su <https://supabase.com> → **New project** (regione EU, es. Frankfurt).
2. **SQL Editor → New query** → incolla tutto `supabase/schema.sql` → **Run**.
3. **Project Settings → API**: copia *Project URL* e *anon public key*.
4. Su GitHub: repo → **Settings → Secrets and variables → Actions → Variables** → crea
   `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` con quei valori → rilancia il workflow (tab Actions).
5. Supabase → **Authentication → URL Configuration**: Site URL = `https://clutchvs.com/`, Redirect URLs = `https://clutchvs.com/**`.
6. Registrati sul sito, poi nel SQL Editor: `update profiles set role = 'admin' where username = 'TUO_USERNAME';`

## Sviluppo locale

```bash
npm install
npm run dev
```

## Shop (cosmetici)

- **Avatar** permanenti (60, di cui 12 gratis) generati con stili DiceBear **CC0** + Bottts (uso commerciale libero).
- **Decorazioni** animate: GIF fornite dal proprietario del sito in `public/decorations/` (quadrate, l'avatar occupa l'83% centrale; vengono disegnate al 120% dell'avatar, centrate e sopra). Prezzi per rarità: Common €1 · Rare €2 · Epic €3 · Mythic €4 · Legendary €5,50.
- **Ruote della fortuna**: danno solo cosmetici (mai crediti), l'estrazione avviene nel database e non si vince mai un oggetto già posseduto.
- Il catalogo è in `src/shop/catalog.ts`. Dopo averlo modificato esegui `npm run gen:shop` e lancia nel SQL Editor `supabase/shop_seed.sql` (prezzi lato server).
- Database da zero: esegui `schema.sql`, poi `shop.sql`, `shop_seed.sql`, `leaderboard.sql`, `epic_unlink.sql`, `perks.sql` (upgrade: snipe, anti snipe, scudi, reset), `paypal.sql`, `referrals.sql` (inviti; dopo `shop.sql`, perché sostituisce `spin_wheel` con i giri gratis) e per ultimo `match_privacy.sql` (le partite aperte nascondono chi le ha create).

## Pagamenti token (USDC su Solana, CryptAPI)

- I pacchetti token si pagano in **USDC sulla rete Solana**; CryptAPI crea un indirizzo per ogni ordine e inoltra i fondi al wallet del sito
  (`PAYOUT_ADDRESS` in `supabase/functions/crypto/index.ts`). Fee CryptAPI 1% + fee di rete (pagate dal sito).
- **Sicurezza**: i webhook non vengono usati. La funzione legge i pagamenti dall'API di CryptAPI e accredita solo quando la blockchain Solana
  mostra gli USDC arrivati nel wallet (transazione finalizzata). Ogni transazione (`txid_in`) è accreditata una sola volta (`crypto_credit`).
- **Regole**: i pagamenti allo stesso indirizzo si sommano; quando il totale raggiunge l'importo (±1%) si accredita il pacchetto, una volta sola. Troppo poco = niente finché non arriva la differenza; troppo = solo il pacchetto (nessun rimborso).
- **Setup** (una volta):
  1. Verifica il dominio `clutchvs.com` su <https://cryptapi.io/verify_domain/> (metodo file: il valore va in `public/.well-known/cryptapi-verification.txt`).
  2. SQL Editor: esegui `supabase/migrations/038_admin_panel.sql` (include 035-037: pagamenti, modalità test spenta, pannello admin) (tabelle + controllo automatico ogni minuto con pg_cron).
  3. Edge Functions → Deploy a new function → Via Editor, nome **`crypto`**, incolla `supabase/functions/crypto/index.ts`, **Verify JWT OFF**.
  4. (Opzionale) secret `SOLANA_RPC_URL` con un RPC tuo (Helius/QuickNode) se quelli pubblici rallentano.
  5. (Opzionale) ogni pagamento USDC accreditato arriva su Discord: usa il secret `DISCORD_USDC_WEBHOOK`, oppure lo stesso `DISCORD_PAYPAL_WEBHOOK`.

## Pagamenti token (PayPal, Amici e familiari)

- L'utente manda il prezzo esatto in euro al paypal.me del sito (`PAYPAL_ME` in `src/config.ts`), **Amici e familiari, nessuna nota**,
  poi scrive sul sito l'email del PayPal da cui ha pagato.
- PayPal manda una notifica **IPN** per ogni pagamento alla Edge Function `paypal`: la funzione la rimanda a PayPal e la usa solo se PayPal
  risponde `VERIFIED` e se il pagamento è arrivato al conto del sito (`PAYPAL_EMAIL`). Ogni transazione (`txn_id`) si conta una sola volta.
- **Regole** (`supabase/paypal.sql`): i pagamenti della stessa email si sommano; troppo poco = "mancano €X" finché non arriva il resto (contato da solo);
  un pagamento più grande del pacchetto = solo il pacchetto. Un'email PayPal vale per un solo account ClutchVS; si possono reclamare solo pagamenti
  delle ultime 72 ore. Beni e servizi, altre valute, rimborsi e contestazioni vanno in **Review** (pannello staff → Payments → PayPal).
- Ogni notifica e ogni accredito arrivano anche su **Discord** (webhook) come embed.
- **Setup** (una volta):
  1. SQL Editor: esegui `supabase/migrations/046_paypal.sql`.
  2. Edge Functions → Deploy a new function → Via Editor, nome **`paypal`**, incolla `supabase/functions/paypal/index.ts`, **Verify JWT OFF**.
  3. Secrets: `PAYPAL_EMAIL` = l'email del conto PayPal del sito; `DISCORD_PAYPAL_WEBHOOK` = l'URL del webhook Discord. Mai nel repo.
  4. PayPal → Impostazioni → Notifiche di pagamento istantanee (IPN): URL `https://qygguouphtbpfleyivjt.supabase.co/functions/v1/paypal`, attiva i messaggi.
  5. `PAYPAL_ME` in `src/config.ts` = il nome dopo paypal.me/ (vuoto = PayPal nascosto sul sito).

## Referrals (`/referrals`)

- Ogni giocatore genera un link fisso `clutchvs.com/r/CODICE` (`public/404.html` lo porta a `/#/r/CODICE`, il codice resta nel browser 7 giorni).
- Un account **nuovo** (creato da meno di 72 ore) aperto da quel link diventa amico di chi l'ha condiviso; diventa **valido** quando collega Discord **e** Epic Games.
- Premi automatici, una volta sola: 1 amico = 5 Snipe, 3 = 0,50 token, 5 = 1 giro gratis della Legend Wheel, 10 = in arrivo.
- Controllo: quando si collega Epic, quando si apre la pagina e ogni 5 minuti (pg_cron). SQL: `supabase/migrations/047_referrals.sql`.

## Twitch (tag LIVE)

- I giocatori collegano Twitch dalla Dashboard (identità Supabase Auth `twitch`). Mentre sono in diretta compare il tag rosso **LIVE**
  accanto al nome: chat del match, giocatori del match, profilo e scheda giocatore. Il tag apre il loro canale.
- La Edge Function `twitch` (ogni minuto, pg_cron) chiede a Twitch chi è in diretta e aggiorna `twitch_live` (pubblica).
- **Setup**: app su <https://dev.twitch.tv/console> (redirect `https://qygguouphtbpfleyivjt.supabase.co/auth/v1/callback`);
  Supabase → Authentication → Providers → Twitch (Client ID + Secret); secrets `TWITCH_CLIENT_ID` e `TWITCH_CLIENT_SECRET`;
  deploy della funzione `twitch` (Verify JWT OFF); SQL `supabase/migrations/048_twitch.sql`.

## Bot Discord (entra nel server + ruoli)

- Il login con Discord chiede anche il permesso **"Entrare nei server per te"** (`guilds.join`). Subito dopo il login il sito chiama
  la Edge Function `discord` (`join`): il bot aggiunge il giocatore al server ClutchVS con il ruolo **Verified** (+ VIP / VIP+ se attivo)
  e, se Epic è collegato, il **nome Epic come nickname**. Chi si era registrato prima trova **Join server** in Dashboard → Linked accounts.
- Collegare/scollegare Epic e comprare/regalare VIP mettono il giocatore in `discord_sync_queue`; la scadenza VIP la trova `discord_cron()`.
  Ogni minuto pg_cron chiama la funzione (`sync`) solo se c'è lavoro. Il bot tocca solo i suoi 3 ruoli e toglie solo il nickname messo da lui.
- **Setup**:
  1. <https://discord.com/developers/applications> → la **stessa applicazione** del login Discord di Supabase → **Bot** → Reset Token
     (copialo solo nei secrets di Supabase). Nessun privileged intent serve.
  2. OAuth2 → URL Generator: scope `bot`, permessi **Create Instant Invite, Manage Nicknames, Manage Roles** → apri il link e aggiungi il bot al server.
  3. Nel server crea i ruoli **Verified**, **VIP**, **VIP+** e trascina il ruolo del bot **sopra** di loro (Impostazioni server → Ruoli).
  4. Modalità sviluppatore di Discord → tasto destro sul server / sui ruoli → Copia ID.
  5. Supabase secrets: `DISCORD_BOT_TOKEN`, `DISCORD_GUILD_ID`, `DISCORD_ROLE_VERIFIED`, `DISCORD_ROLE_VIP`, `DISCORD_ROLE_VIP_PLUS`.
  6. Deploy della funzione `discord` (Verify JWT **OFF**) e SQL `supabase/migrations/053_discord_bot.sql` (dopo la 050).
- Il proprietario del server non può essere rinominato da nessun bot (limite di Discord): riceve solo i ruoli.

## Match room: risultato, report e staff (migrazione 056)

- **Mark match as finished** apre la finestra "Confirm win / Confirm loss" con l'avviso sui risultati falsi.
- **Anti win-trade**: la **sconfitta** si può confermare solo **3 minuti** dopo l'inizio del match (controllato dal server).
- **Report** (bandierina in alto a destra, solo per i giocatori, match live o in revisione): motivo (Cheat / hack,
  Toxic behaviour, Match fixing / collusion, Other) + dettagli. Un match live va subito in **dispute**; lo staff vede
  motivo e testo nel match e in **Admin → Matches**.
- **Staff**: i bottoni "team 1 wins / team 2 wins / refund" compaiono solo sui match **in dispute**. L'**owner** può
  risolvere tutte le dispute, anche le sue; gli **admin** quelle degli altri (anche di altri staff) ma mai le proprie.
  I match live non si possono risolvere dallo staff.
- **Admin → Matches**: 5 match, poi "View all" a pagine da 10. Dispute dalla più recente; quelle con un giocatore **VIP+**
  stanno in cima (badge "VIP+ priority"), anche loro dalla più recente. **Staff log**: 10 righe, poi pagine da 25 (fino a 1000).
- SQL: `supabase/migrations/056_match_reports.sql`, poi `057_owner_resolve.sql`, poi `058_dispute_order.sql`.

## Info → Announcements (canale annunci di Discord sul sito)

- La pagina **Announcements** (menu Info, sotto Referrals) mostra i messaggi del canale annunci di Discord come post:
  nome nel server e foto profilo di chi scrive, testo con la formattazione di Discord (grassetto, titoli, link, menzioni,
  emoji, timestamp `<t:…:R>`, spoiler…), foto/video allegati e i "riquadri" (embed). Modifiche e cancellazioni su Discord
  si vedono anche sul sito. Aggiornamento ogni minuto (pg_cron → funzione `discord`, azione `feed`).
- Le immagini di Discord scadono dopo ~1 giorno: la funzione le copia nel bucket pubblico Storage `announcements` (max 10 MB l'una).
- Il sito tiene solo gli ultimi **10** post (i più vecchi spariscono, con le loro immagini). Per cambiare il numero: secret `DISCORD_ADS_KEEP` (1–80).
- **Setup**:
  1. Developer Portal → la tua app → **Bot** → attiva **Message Content Intent** (serve per leggere il testo dei messaggi).
  2. Nel canale annunci di Discord: il bot deve avere **Visualizza canale** e **Leggi cronologia messaggi**.
  3. Tasto destro sul canale → Copia ID → secret Supabase `DISCORD_ADS_CHANNEL_ID`.
  4. Rideploy della funzione `discord` (stesso file, ora ha anche `feed`) ed esegui `supabase/migrations/055_announcements.sql`.

## Casella support@clutchvs.com (Admin → Support mail)

- Solo l'**owner** la vede (gli admin no). Le email a qualunque indirizzo @clutchvs.com arrivano in **Admin → Support mail**,
  raggruppate in conversazioni; si risponde dal sito (parte da support@clutchvs.com), si archivia, si segna non letta, si elimina.
  Nuova email → campanella all'owner. L'HTML del mittente si apre in un riquadro bloccato (niente script); se SPF/DKIM/DMARC falliscono c'è un avviso.
- Funziona con **Resend** (gratis: 3000 email/mese, 100 al giorno; allegati tenuti 30 giorni). Edge Function `support-mail`, SQL `054_support_mail.sql`.
- **Setup**:
  1. Account su <https://resend.com> → **Domains → Add domain** `clutchvs.com` (regione EU) → copia i record DNS su Hostinger (DNS / Nameservers) → Verify.
  2. Nella pagina del dominio attiva **Enable Receiving** → aggiungi su Hostinger il record **MX** che mostra Resend
     (deve avere la priorità più bassa tra gli MX di `clutchvs.com`; togli gli MX vecchi di Hostinger se non usi la loro email).
  3. **API Keys** → crea una chiave *Full access* → secret Supabase `RESEND_API_KEY`.
  4. **Webhooks** → Add endpoint `https://qygguouphtbpfleyivjt.supabase.co/functions/v1/support-mail`, evento **email.received**
     → copia il *Signing secret* (`whsec_…`) → secret Supabase `RESEND_WEBHOOK_SECRET`.
  5. Deploy della funzione `support-mail` (Verify JWT **OFF**) ed esegui `supabase/migrations/054_support_mail.sql`.

## Tip tra giocatori
Pulsante **Tip** sulla scheda giocatore e sul profilo. Tassa del 10% (chi manda paga l'importo, chi riceve prende il 90%). Da 0.10 a 500 token per tip, max 20 tip all'ora, messaggio facoltativo (80 caratteri, parole vietate nascoste).
Entrambi vedono una transazione "Tip" nello storico, chi riceve ha una notifica. Non conta nelle statistiche/classifiche.
Setup: esegui `supabase/migrations/049_tips.sql` nel SQL Editor.

## VIP / VIP+ (Shop → Explore VIP)
- **VIP** 3 token / 30 giorni: tag viola, 5 Snipes, 5% di commissione sulle tip, supporto prioritario.
- **VIP+** 8 token / 30 giorni: nome dorato che luccica + tag VIP+ giallo, 10 Snipes, 5 Shields, 1% sulle tip, supporto prioritario.
- Ogni acquisto = +30 giorni. I perk (Snipes/Shields) arrivano all'attivazione e poi ogni 30 giorni finché il piano è attivo (cron orario `vip-hourly`), non tutti insieme se compri più mesi. Nessun rinnovo automatico (promemoria 1 giorno prima). Upgrade VIP → VIP+ tiene il valore dei giorni rimasti. Max 180 giorni.
- Regalo: "Gift VIP / VIP+ to a player" sotto i pulsanti di acquisto: paghi tu, l'altro riceve 30 giorni + perk.
- Referral: 10 amici = 30 giorni di VIP.
- Setup: esegui `supabase/migrations/050_vip.sql` (dopo 049_tips.sql). Corone in `public/vip/`.

## Home page
Hero con totale pagato ai vincitori, giocatori e partite; barra che scorre con le ultime vincite; finestra stile Mac con un match di esempio (tag VIP, VIP+, LIVE, MOD, OWNER); carte delle modalità con il #1 per vittorie; link Discord (`SOCIALS.discord` in `src/config.ts`).
Setup: esegui `supabase/migrations/051_home.sql` (funzioni pubbliche in sola lettura `home_stats` e `recent_wins`).

## Ricerca giocatori (barra in alto)
Casella "Search players…" in alto a sinistra: da 2 lettere suggerisce fino a 8 giocatori (prima chi inizia con quelle lettere), clic o Invio apre il profilo. Su telefono è una lente che apre la casella.
Setup: esegui `supabase/migrations/052_player_search.sql` (funzione pubblica `search_players`). Finché non la esegui, la ricerca funziona solo da loggati.

## Pannello staff (`/admin`)

- **Admin**: panoramica, match (dispute e live, risoluzione con conferma), giocatori (scheda con transazioni).
- **Owner**: in più ruoli, saldi (con motivo obbligatorio), pagamenti PayPal e USDC (accredito/chiusura manuale), **prelievi** (coda con indirizzo Solana:
  "Segna come pagato" con la firma della transazione, oppure "Rifiuta e rimborsa"), registro di tutte le azioni dello staff.
- Tutto è controllato anche lato server (`supabase/admin.sql`).

## Struttura

```
src/config.ts        brand, fee, giochi/modalità/regioni (aggiungere un gioco = una voce in GAMES)
src/api/backend.ts   interfaccia unica usata dalla UI
src/api/local.ts     backend demo (browser)
src/api/supabase.ts  backend reale
supabase/schema.sql  tabelle, RLS, funzioni (escrow, payout, dispute, team, admin)
src/pages/*          pagine (Home, Matches, MatchRoom, Teams, Wallet, Profile, Leaderboard, Admin, Rules)
```

## Prima di andare live con soldi veri (TODO)

- **Licenza/legale**: in Italia i giochi di abilità a pagamento richiedono concessione ADM; verifica con un legale
  il modello (skill gaming, solo crediti, paesi ammessi) e i ToS di Epic Games.
- **Pagamenti**: integrare un provider che accetti skill gaming (Stripe/PayPal spesso lo vietano), KYC per i prelievi.
- **Verifica account Epic** (Epic Online Services OAuth) invece del nome inserito a mano.
- Upload prove per le dispute (Supabase Storage), timeout automatici, anti-multiaccount, email transazionali.
- Hosting di produzione (Cloudflare Pages / Vercel) + dominio.
