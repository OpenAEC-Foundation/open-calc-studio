import React from 'react';
import type { MeasurementShapeKey } from '@/services/measurement/measurementShapes';

/**
 * Kleine lijntekening van een meetregelvorm (#132), in de tekstkleur. `standard`
 * is de gewone regel: aantal × lengte × breedte × hoogte.
 */
const PATHS: Record<MeasurementShapeKey | 'standard', React.ReactNode> = {
  standard: <rect x="2.5" y="4" width="11" height="8" />,
  triangle: <path d="M2.5 12.5h11L2.5 3.5z" />,
  trapezium: <path d="M2 12.5h12l-3-8.5H5z" />,
  circle: <circle cx="8" cy="8" r="5.5" />,
  halfCircle: <path d="M2.5 11a5.5 5.5 0 0 1 11 0z" />,
  cylinder: (
    <>
      <ellipse cx="8" cy="4" rx="5" ry="1.8" />
      <path d="M3 4v8a5 1.8 0 0 0 10 0V4" />
    </>
  ),
  cylinderMantle: (
    <>
      <ellipse cx="8" cy="4" rx="5" ry="1.8" strokeDasharray="1.5 1.5" />
      <path d="M3 4v8a5 1.8 0 0 0 10 0V4" />
      <path d="M5.5 6.5v6M8 6.5v6.5M10.5 6.5v6" strokeWidth="0.8" />
    </>
  ),
  cone: (
    <>
      <path d="M8 2.5 3 12M8 2.5l5 9.5" />
      <ellipse cx="8" cy="12" rx="5" ry="1.6" />
    </>
  ),
  sphere: (
    <>
      <circle cx="8" cy="8" r="5.5" />
      <ellipse cx="8" cy="8" rx="5.5" ry="1.8" strokeWidth="0.8" />
    </>
  ),
};

export const MeasurementShapeIcon: React.FC<{ shape: MeasurementShapeKey | 'standard'; size?: number }> = ({ shape, size = 14 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.2"
    strokeLinejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    {PATHS[shape]}
  </svg>
);
