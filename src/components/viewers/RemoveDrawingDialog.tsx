/** Confirm removing a whole PDF drawing from the estimate, and say what happens to linked quantities (#161). */
import Modal from '@/components/common/Modal';
import { uiText } from '@/i18n/uiText';

export function RemoveDrawingDialog({ name, measurements, linkedRows, totalRows, onClose, onRemove }: {
  name: string;
  /** Measurements on this drawing; they go with it. */
  measurements: number;
  /** Estimate rows whose quantity follows one measurement on this drawing. */
  linkedRows: number;
  /** Estimate rows whose quantity is the total of all PDF measurements of a kind. */
  totalRows: number;
  onClose: () => void;
  onRemove: () => void;
}) {
  return <Modal open onClose={onClose} title={uiText('pdf.shape.removeDrawing', 'Remove drawing')} className="pdf-ws-remove-dialog">
    <p>{uiText('pdf.shape.removeDrawingConfirm', 'Remove “{{name}}” from this estimate? Measurements on this drawing: {{count}}. They are removed with it.', { name, count: measurements })}</p>
    {linkedRows > 0 && <p>{uiText('pdf.shape.removeDrawingLinked', 'Estimate rows that take their quantity from a measurement on this drawing: {{count}}. They keep their last value, are no longer updated and show that their source is missing.', { count: linkedRows })}</p>}
    {totalRows > 0 && <p>{uiText('pdf.shape.removeDrawingTotals', 'Estimate rows that use the total of all PDF measurements: {{count}}. That total drops by the measurements on this drawing.', { count: totalRows })}</p>}
    <p className="pdf-ws-remove-note">{uiText('pdf.shape.removeDrawingUndo', 'This cannot be undone with Undo. Close the estimate without saving to get the drawing back.')}</p>
    <div className="oa-dialog-actions">
      <button type="button" className="oa-button oa-button--quiet" autoFocus onClick={onClose}>{uiText('cancel', 'Cancel')}</button>
      <button type="button" className="oa-button oa-button--danger" onClick={onRemove}>{uiText('pdf.shape.removeDrawing', 'Remove drawing')}</button>
    </div>
  </Modal>;
}
