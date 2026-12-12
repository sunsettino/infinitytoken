/**
 * Rules shown in the match room (left column).
 * PLACEHOLDER TEXT — replace with the official ClutchVS rules for each mode.
 * {map} is replaced with the match's map code, {ft} with "first to N".
 */
export const GENERAL_RULES: string[] = [
  'Play on the map code shown above. Rounds played on any other map do not count.',
  'Ping pong (+2): you must win by 2 rounds. In a first to 5, at 4-4 you keep playing until someone leads by 2 (e.g. 6-4).',
  'The host creates the private match and shares the lobby in the chat.',
  'Record your games: clips are your proof if there is a dispute.',
  'If you lose, report the loss: it pays out instantly. False reports lead to bans.',
  'Disconnections: the round is replayed once. A second disconnection counts as a lost round.',
  'Cheating, account sharing or teaming means loss of the match and a ban.',
]

export const MODE_RULES: Record<string, string[]> = {
  'Box Fight': [
    'Use the default map {map}. {ft} rounds.',
    'Start each round inside your box. Leaving the box area before the round starts is not allowed.',
    'Default loot only, no extra items.',
  ],
  'Build Fight': [
    'Use the default map {map}. {ft} rounds.',
    'Building and editing are allowed everywhere inside the arena.',
    'Default loadout only.',
  ],
  'Zone Wars': [
    'Use the default map {map}. {ft} rounds.',
    'Follow the zone: taking storm damage on purpose to bait is allowed, leaving the map is not.',
    'Default loot from the map only.',
  ],
  'Realistic': [
    'Use the default map {map}. {ft} rounds.',
    'Default loot (Striker AR and shotgun) only.',
    'No camping in the spawn area.',
  ],
  'Zero Build Box Fight': [
    'Use the default map {map}. {ft} rounds.',
    'No building: the map has building disabled.',
    'Default loot only.',
  ],
}

export const rulesFor = (mode: string, mapCode: string, firstTo: number) =>
  (MODE_RULES[mode] ?? ['Use the map code above. {ft} rounds.']).map((r) => r.replace('{map}', mapCode || '—').replace('{ft}', `First to ${firstTo} (+2)`))
