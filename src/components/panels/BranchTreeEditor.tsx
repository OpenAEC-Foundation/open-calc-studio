import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { runCommand } from '@/commands/buttons';
import { useAppStore } from '@/state/appStore';
import { confirmThen } from '@/utils/confirmDialog';
import type { Branch } from '@/types/costModel';
import { planIncorporation } from '@/services/grid/branchIncorporation';

/** Tree editor for budget variant branches (git-like) */
export const BranchTreeEditor: React.FC = () => {
  const { t } = useTranslation();
  const schedule = useAppStore(s => s.schedule);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [addingUnderId, setAddingUnderId] = useState<string | null>(null);
  const [newBranchName, setNewBranchName] = useState('');
  // Enter (or Escape) followed by blur may fire both handlers before the re-render;
  // this guard makes each add-session commit at most once.
  const addSessionDone = useRef(false);

  const startAdding = (parentId: string) => {
    addSessionDone.current = false;
    setAddingUnderId(parentId); setNewBranchName('');
  };
  const finishAdding = (parentId: string | null) => {
    if (addSessionDone.current) return;
    addSessionDone.current = true;
    const name = newBranchName.trim();
    if (parentId && name) void runCommand('variant.add', { name, parentId }, t('branches.addSub'));
    setAddingUnderId(null); setNewBranchName('');
  };

  const rename = (id: string) => {
    const name = editName.trim();
    if (name) void runCommand('variant.rename', { id, name }, t('grid:subsheet.rename'));
  };

  /**
   * In de begroting opnemen (#161, idee van Juan): de optie wordt definitief.
   * Eerst zeggen wat er gebeurt, want de andere opties gaan weg met hun rijen.
   */
  const incorporate = (branch: Branch) => {
    const { items, schedule: current } = useAppStore.getState();
    const list = current.branches ?? [];
    const plan = planIncorporation(items, list, branch.id);
    if (!plan) return;
    // Alleen de bovenste afgevallen opties noemen, niet wat erop staat.
    const names = plan.discarded
      .filter(id => !plan.discarded.includes(list.find(b => b.id === id)?.parentId ?? ''))
      .map(id => `'${list.find(b => b.id === id)?.name ?? id}'`).join(', ');
    const message = [
      t('branches.incorporateConfirm', { name: branch.name, moved: plan.movedIds.length }),
      names ? t('branches.incorporateDiscard', { names, deleted: plan.deletedIds.length }) : '',
      t('branches.incorporateUndo'),
    ].filter(Boolean).join('\n\n');
    confirmThen(message, () => void runCommand('variant.incorporate', { id: branch.id }, t('branches.incorporateUndoLabel')));
  };

  const enabled = schedule.branchesEnabled ?? false;
  const branches = schedule.branches ?? [];

  // Build tree
  const roots = branches.filter(b => b.parentId === null);
  const childrenOf = (id: string) => branches.filter(b => b.parentId === id);

  const renderBranch = (branch: Branch, depth: number) => {
    const children = childrenOf(branch.id);
    const isEditing = editingId === branch.id;
    const isMain = branch.id === 'main';

    return (
      <div key={branch.id}>
        <div style={{
          // Compact, zodat de knoppen passen in de standaardbreedte van het paneel.
          display: 'flex', alignItems: 'center', gap: 4,
          padding: '2px 0', paddingLeft: depth * 12,
          fontSize: 12,
        }}>
          <span style={{ color: 'var(--theme-text-muted)', flexShrink: 0 }}>├─</span>
          {isEditing ? (
            <>
              <input
                className="prop-input"
                style={{ flex: 1, minWidth: 0, fontSize: 12, height: 22 }}
                value={editName}
                autoFocus
                onChange={e => setEditName(e.target.value)}
                onBlur={() => {
                  rename(branch.id);
                  setEditingId(null);
                }}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    rename(branch.id);
                    setEditingId(null);
                  } else if (e.key === 'Escape') {
                    setEditingId(null);
                  }
                }}
              />
            </>
          ) : (
            <>
              <span
                style={{
                  flex: 1, minWidth: 0,
                  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                  fontWeight: isMain ? 600 : 400,
                  color: 'var(--theme-text)',
                  cursor: isMain ? 'default' : 'pointer',
                }}
                title={branch.name}
                onDoubleClick={() => {
                  if (!isMain) { setEditingId(branch.id); setEditName(branch.name); }
                }}
              >
                {branch.name}
              </span>
              <button
                title={t('branches.addSub')}
                style={{ fontSize: 11, padding: '1px 5px', flexShrink: 0, border: '1px solid var(--theme-border)', background: 'var(--theme-surface)', borderRadius: 3, cursor: 'pointer', color: 'var(--theme-text)' }}
                onClick={() => startAdding(branch.id)}
              >+</button>
              {/* Niet voor een optieset: daarvan neem je één optie op. */}
              {!isMain && children.length === 0 && (
                <button
                  title={t('branches.incorporateTitle')}
                  style={{ fontSize: 11, padding: '1px 5px', flexShrink: 0, border: '1px solid var(--theme-border)', background: 'var(--theme-surface)', borderRadius: 3, cursor: 'pointer', color: 'var(--theme-text)' }}
                  onClick={() => incorporate(branch)}
                >{t('branches.incorporate')}</button>
              )}
              {!isMain && (
                <button
                  title={t('branches.delete')}
                  style={{ fontSize: 11, padding: '1px 4px', flexShrink: 0, border: 'none', background: 'none', cursor: 'pointer', color: 'var(--theme-danger-color)' }}
                  onClick={() => {
                    confirmThen(t('branches.confirmDelete', { name: branch.name }), () => void runCommand('variant.remove', { id: branch.id }, t('branches.delete')));
                  }}
                >✕</button>
              )}
            </>
          )}
        </div>
        {children.map(c => renderBranch(c, depth + 1))}
        {addingUnderId === branch.id && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '2px 0', paddingLeft: (depth + 1) * 12, fontSize: 12 }}>
            <span style={{ color: 'var(--theme-text-muted)' }}>└─</span>
            <input
              className="prop-input"
              style={{ flex: 1, minWidth: 0, fontSize: 12, height: 22 }}
              autoFocus
              value={newBranchName}
              placeholder={t('branches.namePlaceholder')}
              onChange={e => setNewBranchName(e.target.value)}
              onBlur={() => finishAdding(branch.id)}
              onKeyDown={e => {
                if (e.key === 'Enter') finishAdding(branch.id);
                else if (e.key === 'Escape') finishAdding(null);
              }}
            />
          </div>
        )}
      </div>
    );
  };

  return (
    <div style={{ padding: 8 }} data-help-topic="variants">
      {!enabled && (
        <div style={{ fontSize: 11, color: 'var(--theme-text-muted)' }}>
          {t('branches.enableHint')} <b>{t('branches.enableHintPath')}</b>.
        </div>
      )}

      {enabled && (
        <>
          <div style={{ fontSize: 11, color: 'var(--theme-text-muted)', marginBottom: 8 }}>
            {t('branches.explain')}
          </div>
          <div style={{ border: '1px solid var(--theme-border)', borderRadius: 4, padding: 6, background: 'var(--theme-surface)' }}>
            {roots.length === 0 ? (
              <div style={{ fontSize: 11, color: 'var(--theme-text-muted)', padding: '8px 0' }}>
                {t('branches.empty')}
              </div>
            ) : (
              roots.map(r => renderBranch(r, 0))
            )}
            {roots.length === 0 && (
              <button
                style={{ fontSize: 11, padding: '4px 8px', border: '1px solid var(--theme-border)', background: 'var(--theme-bg)', borderRadius: 3, cursor: 'pointer', color: 'var(--theme-text)' }}
                onClick={() => void runCommand('variant.setEnabled', { on: true }, t('branches.createMain'))}
              >{t('branches.createMain')}</button>
            )}
          </div>
        </>
      )}
    </div>
  );
};
