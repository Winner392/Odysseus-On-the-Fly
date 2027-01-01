import React from 'react';
import { ShieldAlert, Smartphone, X } from 'lucide-react';
import { AndroidPermissionRecord, InboundCommandEvent } from '../types/odysseus';

interface InboundApprovalModalProps {
  command: InboundCommandEvent;
  permissionRecord: AndroidPermissionRecord | null;
  onApprove: () => void;
  onDeny: () => void;
}

export function InboundApprovalModal({
  command,
  permissionRecord,
  onApprove,
  onDeny,
}: InboundApprovalModalProps) {
  const paramKeys = Object.keys(command.params || {});

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="inbound-approval-title"
    >
      <div className="w-full max-w-md rounded-xl ody-surface border ody-border shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b ody-border flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <ShieldAlert className="w-4 h-4 text-amber-500 shrink-0" />
            <h2 id="inbound-approval-title" className="font-display text-sm font-bold truncate">
              Remote Phone Access Request
            </h2>
          </div>
          <button
            type="button"
            onClick={onDeny}
            className="p-1.5 rounded-md ody-text-muted hover:opacity-100"
            aria-label="Deny request"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <p className="leading-relaxed">
            <span className="font-semibold">{command.requester}</span> is requesting access to{' '}
            <span className="font-semibold">
              {permissionRecord?.label || command.requiredResource || command.action}
            </span>{' '}
            on this device.
          </p>

          <div className="rounded-lg ody-surface-muted border ody-border p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="ody-text-muted">Action</span>
              <span className="font-mono font-medium">{command.action}</span>
            </div>
            {permissionRecord && (
              <div className="flex items-center justify-between gap-2">
                <span className="ody-text-muted">Android Permission</span>
                <span className="font-mono text-[11px] truncate max-w-[230px]">
                  {permissionRecord.androidPermission}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <span className="ody-text-muted">Android OS Grant</span>
              <span className="font-medium text-emerald-600 dark:text-emerald-400">
                {permissionRecord?.osState === 'granted' ? 'Granted on Device' : 'Required'}
              </span>
            </div>
          </div>

          {paramKeys.length > 0 && (
            <div className="rounded-lg ody-surface-muted border ody-border p-3">
              <div className="text-[11px] ody-text-muted mb-1.5 flex items-center gap-1.5">
                <Smartphone className="w-3.5 h-3.5" />
                Request Parameters
              </div>
              <pre className="font-mono text-[11px] overflow-x-auto whitespace-pre-wrap break-all">
                {JSON.stringify(command.params, null, 2)}
              </pre>
            </div>
          )}

          <p className="text-[11px] ody-text-muted">
            Approving grants access for this single command only. You can revoke remote access or
            trigger the Emergency Killswitch at any time.
          </p>
        </div>

        <div className="px-5 py-3.5 border-t ody-border flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onDeny}
            className="px-4 py-2 text-xs font-medium rounded-lg border ody-border ody-surface-muted hover:brightness-95 dark:hover:brightness-110 whitespace-nowrap"
          >
            Deny
          </button>
          <button
            type="button"
            onClick={onApprove}
            className="px-4 py-2 text-xs font-semibold rounded-lg ody-accent-bg whitespace-nowrap"
          >
            Allow Once
          </button>
        </div>
      </div>
    </div>
  );
}
