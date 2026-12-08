export const LEAD_LIMIT = Object.freeze({ piano: 3, sax: 2 });

// Let a few recent notes overlap. Never evict a note that has not started yet:
// the second note of a quick chromatic approach still needs to be heard.
export function leadVictims(voices, now, incoming, instrument) {
  const active = [...voices].filter((voice) => voice.role === 'lead');
  let excess = Math.max(0, active.length + incoming - LEAD_LIMIT[instrument]);
  const victims = [];
  for (const voice of active.sort((a, b) => a.startedAt - b.startedAt)) {
    if (excess === 0) break;
    if (voice.startedAt > now) continue;
    victims.push(voice);
    excess--;
  }
  return victims;
}

export function releaseAt(voice, now) {
  return voice.role === 'lead' ? Math.max(now, voice.startedAt + 0.16) : now;
}
