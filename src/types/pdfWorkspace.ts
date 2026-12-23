export interface PdfPoint { x: number; y: number }
/** A length in m, an area in m², or a number of marks (#293). */
export type PdfMeasurementType = 'length' | 'area' | 'count';
export interface SavedPdfMeasurement {
  id: string;
  label: string;
  type: PdfMeasurementType;
  page: number;
  value: number;
  points: PdfPoint[]; // PDF.js viewport at scale 1, never screen pixels
  mmPerPoint: number | null; // null for a count: it has no scale
  origin: 'open-calc-studio' | 'open-pdf-studio';
  annotationId?: string;
  originalAnnotation?: unknown;
  sourceVerified?: boolean;
}
export interface PdfSource {
  id: string;
  fileName: string;
  dataBase64: string;
  pageScales: Record<string, number>;
  measurements: SavedPdfMeasurement[];
  revision?: { label: string; previousSourceId?: string; importedAt: string };
}
export interface PdfWorkspace {
  version: 1;
  activeSourceId: string | null;
  sources: PdfSource[];
}
/** One measurement at one side of an undo step; `measurement: null` = it was not there. */
export interface PdfMeasurementStep { sourceId: string; id: string; measurement: SavedPdfMeasurement | null; /** Place in the list; without it where it is now, or the end. */ index?: number }
/** Clockwise view rotation of a page, in degrees. Points stay in the unrotated page. */
export type PdfPageRotation = 0 | 90 | 180 | 270;
