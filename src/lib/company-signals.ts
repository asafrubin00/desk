/** Signals on the Companies page a reader can filter on. */
export const SIGNALS = {
  belowCost: 'Held: well below cost',
  trim: 'Held: above trim weight',
  results: 'Results in the next 2 weeks',
  nearLow: 'Near 12-month low',
  nearHigh: 'Near 12-month high',
  upside: 'Analysts see 20%+ upside',
} as const;

/** A small mark for each signal in the table; the words show on hover. */
export const SIGNAL_MARK: Record<string, { mark: string; tone: 'good' | 'bad' | 'caution' | 'accent' }> = {
  [SIGNALS.belowCost]: { mark: '▼', tone: 'bad' },
  [SIGNALS.trim]: { mark: '⚖', tone: 'caution' },
  [SIGNALS.results]: { mark: 'R', tone: 'accent' },
  [SIGNALS.nearLow]: { mark: '⤓', tone: 'bad' },
  [SIGNALS.nearHigh]: { mark: '⤒', tone: 'good' },
  [SIGNALS.upside]: { mark: '↗', tone: 'good' },
};
