const saxLeadKinds = new Set(['note', 'approach', 'accent', 'resolution', 'dyad', 'symbol', 'delete']);

export function routeGesture(gesture, instrument = 'piano') {
  const useSax = instrument === 'sax' && saxLeadKinds.has(gesture.kind);
  return gesture.notes.map((note, index) => ({
    note,
    voice: useSax && (
      gesture.kind === 'delete' || gesture.kind === 'approach' ||
      (gesture.kind === 'accent' && gesture.notes.length === 2 ? index === 0 : index === gesture.notes.length - 1)
    ) ? 'sax' : 'piano',
  }));
}
