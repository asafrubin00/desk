import { ImageResponse } from 'next/og';

// Home Screen icon (PNG; iPhones don't use SVG icons). Same mark as icon.svg.
export const size = { width: 180, height: 180 };
export const contentType = 'image/png';

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#0d1520' }}>
        <div
          style={{
            width: 144,
            height: 144,
            borderRadius: 72,
            border: '5px solid #b39a62',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#e9e2d0',
            fontSize: 79,
            fontFamily: 'serif',
          }}
        >
          D
        </div>
      </div>
    ),
    size,
  );
}
