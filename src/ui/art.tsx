import type { Kind } from '../core/rules.ts'

/** Картинки на квадратиках листка. */
export function Stamp({ kind }: { kind: Kind }) {
  if (kind === 'plain') {
    return (
      <svg viewBox="0 0 40 40" aria-hidden="true">
        <rect width="40" height="40" fill="#ffcf3f" />
        <path d="M16 22C17 28 16.5 32 15 36H25C23.5 32 23 28 24 22Z" fill="#fff3dc" />
        <path d="M5 23C5 12 11 6 20 6S35 12 35 23C35 25.5 5 25.5 5 23Z" fill="#ff2e6e" />
        {[[13, 14, 2.6], [22, 11, 2.2], [28, 17, 2.8], [19.5, 19.5, 2], [9.500, 20.5, 1.5]].map(([x, y, r]) => <circle key={x} cx={x} cy={y} r={r} fill="#fff3dc" />)}
      </svg>
    )
  }
  return kind === 'mirror' ? (
    <svg viewBox="0 0 40 40" aria-hidden="true">
      <rect width="40" height="40" fill="#ffcf3f" />
      {[17, 13, 9, 5].map((r, i) => (
        <g key={r} fill={['#ff2e88', '#ffcf3f', '#1fd6b0', '#2a0f4f'][i]}>
          <path d={`M20 ${20 - r} A${r} ${r} 0 0 0 20 ${20 + r} Q${20 - r * 0.35} 20 20 ${20 - r}`} />
          <path d={`M20 ${20 - r} A${r} ${r} 0 0 1 20 ${20 + r} Q${20 + r * 0.35} 20 20 ${20 - r}`} />
        </g>
      ))}
      <path d="M20 1V39" stroke="#2a0f4f" strokeWidth="1.4" />
      <circle cx="14.6" cy="20" r="1.7" fill="#fff" />
      <circle cx="25.4" cy="20" r="1.7" fill="#fff" />
    </svg>
  ) : (
    <svg viewBox="0 0 40 40" aria-hidden="true">
      <rect width="40" height="40" fill="#1fd6b0" />
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <path key={i} transform={`rotate(${i * 60} 20 20)`} fill={i % 2 ? '#ff2e88' : '#2a0f4f'} d="M20 20C22 14 28 12 31 15C36 20 34 30 27 35C32 28 31 20 27 18C24 17 21 18 20 20Z" />
      ))}
      <circle cx="20" cy="20" r="2.6" fill="#ffcf3f" />
    </svg>
  )
}

export function Drop({ level, max }: { level: number; max: number }) {
  const y = 44 - (level / max) * 38
  return (
    <svg viewBox="0 0 40 48" aria-hidden="true">
      <defs>
        <clipPath id="drop">
          <path d="M20 2C25 12 36 20 36 31A16 15 0 0 1 4 31C4 20 15 12 20 2Z" />
        </clipPath>
        <linearGradient id="honey" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffe58a" />
          <stop offset="1" stopColor="#ff8a2a" />
        </linearGradient>
      </defs>
      <g clipPath="url(#drop)">
        <rect width="40" height="48" fill="#ffffff1f" />
        <g style={{ transform: `translateY(${y}px)`, transition: 'transform .9s cubic-bezier(.3,1.5,.5,1)' }}>
          <path className="sap-wave" d="M-40 0Q-30 -4 -20 0T0 0T20 0T40 0T60 0T80 0V60H-40Z" fill="url(#honey)" />
        </g>
      </g>
      <path d="M20 2C25 12 36 20 36 31A16 15 0 0 1 4 31C4 20 15 12 20 2Z" fill="none" stroke="#ffcf6a" strokeWidth="1.6" />
    </svg>
  )
}
