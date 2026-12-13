import React from 'react';
import Link from 'next/link';
import { Clock, ArrowLeft } from 'lucide-react';
import { Badge, Button } from '@/components/ui/primitives';

export function PhasePlaceholder({
  title,
  phase,
  description,
}: {
  title: string;
  phase: string;
  description: string;
}) {
  return (
    <div className="glass-card rounded-2xl p-8 max-w-2xl space-y-4">
      <div className="flex items-center gap-2">
        <Badge variant="mint">{phase}</Badge>
        <Badge variant="outline">Scheduled</Badge>
      </div>
      <h2 className="text-2xl font-extrabold text-slate-900">{title}</h2>
      <p className="text-sm text-slate-600 leading-relaxed">{description}</p>
      <div className="flex items-center gap-2 text-xs text-emerald-800 bg-emerald-50 border border-emerald-100 rounded-xl p-3">
        <Clock className="h-4 w-4 shrink-0" />
        <span>
          This module is part of the approved PRD roadmap and will be built after Phase 0 approval.
        </span>
      </div>
      <Link href="/dashboard" className="inline-block">
        <Button variant="outline" size="sm" className="gap-1.5">
          <ArrowLeft className="h-4 w-4" /> Back to Dashboard
        </Button>
      </Link>
    </div>
  );
}
