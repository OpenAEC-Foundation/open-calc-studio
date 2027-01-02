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
  /** DXF only (#161): the shapes of the drawing this measures as a whole. It then has no points of its own. */
  shapeIds?: string[];
}
/** The part of a DXF drawing its page shows, in drawing units with y up (#161). */
export interface DxfFrame { left: number; top: number; width: number; height: number }
/** A drawing: a PDF, or a DXF when it has `dxf`. */
export interface PdfSource {
  id: string;
  fileName: string;
  dataBase64: string;
  /** Set for a DXF. Stored, because the points of its measurements lie on this page. */
  dxf?: DxfFrame;
  pageScales: Record<string, number>;
  measurements: SavedPdfMeasurement[];
  revision?: { label: string; previousSourceId?: string; importedAt: string };
}
/** A measurement (or calibration) that is being placed, before it is finished. */
export interface PdfDraft { page: number; tool: PdfMeasurementType | 'calibrate'; rectangle: boolean; points: PdfPoint[] }
export interface PdfWorkspace {
  version: 1;
  activeSourceId: string | null;
  sources: PdfSource[];
}
/** One measurement at one side of an undo step; `measurement: null` = it was not there. */
export interface PdfMeasurementStep { sourceId: string; id: string; measurement: SavedPdfMeasurement | null; /** Place in the list; without it where it is now, or the end. */ index?: number }
/** Clockwise view rotation of a page, in degrees. Points stay in the unrotated page. */
export type PdfPageRotation = 0 | 90 | 180 | 270;
