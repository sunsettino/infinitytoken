/**
 * Rules shown in the match room (left column).
 * Box Fight and Realistic are the official rules; the other modes are still PLACEHOLDER TEXT.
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
    'You must not exploit bugs to keep extra loot from round to round.',
    'If a player leaves once the barrier falls, the round must continue. Do not exit the match.',
    'Respawning during an active round will result in forfeiting the round.',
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
    'Opening chests, ammo crates, collecting floor loot, or using slurp barrels during a round will lead to forfeiture of that round.',
    'If a player leaves once loot has been distributed, the round must continue. Do not exit the match.',
    'Respawning during an active round will result in forfeiting the round.',
    "'Zone Wars' and 'Comp Mode' options must be enabled.",
    'Performance mode must be disabled unless otherwise agreed in match chat.',
  ],
  'Zero Build Box Fight': [
    'Use the default map {map}. {ft} rounds.',
    'No building: the map has building disabled.',
    'Default loot only.',
  ],
}

export const rulesFor = (mode: string, mapCode: string, firstTo: number) =>
  (MODE_RULES[mode] ?? ['Use the map code above. {ft} rounds.']).map((r) => r.replace('{map}', mapCode || '—').replace('{ft}', `First to ${firstTo} (+2)`))
