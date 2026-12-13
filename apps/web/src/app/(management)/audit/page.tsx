'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { ShieldAlert } from 'lucide-react';
import { PERMISSIONS } from '@pharmacy/shared';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/components/providers';
import { Badge, Skeleton } from '@/components/ui/primitives';

interface AuditRow {
  id: string;
  action: string;
  entity: string;
  entityId: string | null;
  createdAt: string;
  actorUser: { username: string; fullName: string } | null;
}

export default function AuditLogsPage() {
  const { hasPermission } = useAuth();
  const canView = hasPermission(PERMISSIONS.AUDIT_VIEW);

  const auditQuery = useQuery({
    queryKey: ['audit-logs'],
    queryFn: () => apiFetch<{ items: AuditRow[] }>('/audit-logs?limit=30'),
    enabled: canView,
  });

  if (!canView) {
    return (
      <div className="glass-card rounded-2xl p-10 text-center space-y-3">
        <ShieldAlert className="h-10 w-10 text-amber-600 mx-auto" />
        <h2 className="text-lg font-bold text-slate-900">Access Restricted</h2>
        <p className="text-sm text-slate-600">Only authorized owners can view audit logs.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="glass-card rounded-2xl p-5">
        <h2 className="text-xl font-bold text-slate-900">Audit Logs</h2>
        <p className="text-xs text-slate-600">
          Immutable security and operational trail (Asia/Karachi display).
        </p>
      </div>

      <div className="glass-card rounded-2xl overflow-hidden">
        {auditQuery.isLoading ? (
          <div className="p-6 space-y-3">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-emerald-50/90 border-b border-emerald-100 text-xs uppercase text-slate-600">
                <tr>
                  <th className="px-5 py-3.5">Timestamp</th>
                  <th className="px-5 py-3.5">Actor</th>
                  <th className="px-5 py-3.5">Action</th>
                  <th className="px-5 py-3.5">Entity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-emerald-100/70">
                {(auditQuery.data?.items ?? []).map((row) => (
                  <tr key={row.id} className="hover:bg-emerald-50/40">
                    <td className="px-5 py-3 text-xs text-slate-600">
                      {new Date(row.createdAt).toLocaleString('en-PK', {
                        timeZone: 'Asia/Karachi',
                      })}
                    </td>
                    <td className="px-5 py-3 font-medium text-slate-900">
                      {row.actorUser ? `${row.actorUser.fullName} (${row.actorUser.username})` : 'System'}
                    </td>
                    <td className="px-5 py-3">
                      <Badge variant="mint">{row.action}</Badge>
                    </td>
                    <td className="px-5 py-3 text-xs font-mono text-slate-600">
                      {row.entity} {row.entityId ? `#${row.entityId.slice(0, 8)}` : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
