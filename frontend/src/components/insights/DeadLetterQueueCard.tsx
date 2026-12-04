"use client";

import React, { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { Card, Button } from "@/components/ui";
import { useToast } from "@/context/ToastContext";
import {
  fetchDeadLetterEvents,
  retryDeadLetterEvent,
  retryAllDeadLetterEvents,
  DeadLetterEvent,
} from "@/lib/api";
import {
  AlertOctagon,
  RefreshCw,
  CheckCircle2,
  ExternalLink,
  RotateCw,
} from "lucide-react";
import { cn } from "@/lib/utils";

export interface DeadLetterQueueCardProps {
  currentUserId: string;
}

export function DeadLetterQueueCard({ currentUserId }: DeadLetterQueueCardProps) {
  const { showToast } = useToast();
  const [events, setEvents] = useState<DeadLetterEvent[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [retryingAll, setRetryingAll] = useState<boolean>(false);

  const loadDlq = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchDeadLetterEvents(50, 0, currentUserId);
      setEvents(data.events || []);
      setTotal(data.total || 0);
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : "Failed to load dead-letter queue", "error");
    } finally {
      setLoading(false);
    }
  }, [currentUserId, showToast]);

  useEffect(() => {
    loadDlq();
  }, [loadDlq]);

  const handleRetrySingle = async (eventId: string) => {
    setRetryingId(eventId);
    try {
      await retryDeadLetterEvent(eventId, currentUserId);
      showToast(`Event ${eventId} re-queued for delivery`, "success");
      setEvents((prev) => prev.filter((e) => e.id !== eventId));
      setTotal((prev) => Math.max(0, prev - 1));
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : "Retry failed", "error");
    } finally {
      setRetryingId(null);
    }
  };

  const handleRetryAll = async () => {
    setRetryingAll(true);
    try {
      const res = await retryAllDeadLetterEvents(currentUserId);
      showToast(res.message, "success");
      setEvents([]);
      setTotal(0);
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : "Bulk retry failed", "error");
    } finally {
      setRetryingAll(false);
    }
  };

  return (
    <Card padding="none" className="overflow-hidden">
      <div className="p-5 border-b border-border bg-surface flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-lg bg-red-500/10 border border-red-500/20 text-red-600 dark:text-red-400">
            <AlertOctagon className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-section font-semibold text-content-primary">
                Outbox Dead-Letter Queue (DLQ)
              </h2>
              {total > 0 && (
                <span className="font-mono-numbers text-xs font-semibold px-2 py-0.5 rounded-full bg-red-500/10 text-red-700 dark:text-red-400 border border-red-500/20">
                  {total} failed
                </span>
              )}
            </div>
            <p className="text-caption text-content-secondary mt-0.5">
              Inspect poisoned outbox messages that exceeded retry thresholds and recover event dispatching.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="ghost"
            size="sm"
            onClick={loadDlq}
            disabled={loading}
            icon={<RefreshCw className={cn("w-3.5 h-3.5", loading && "animate-spin")} />}
          >
            Refresh
          </Button>
          {total > 0 && (
            <Button
              variant="secondary"
              size="sm"
              loading={retryingAll}
              onClick={handleRetryAll}
              icon={<RotateCw className="w-3.5 h-3.5" />}
            >
              Retry All ({total})
            </Button>
          )}
        </div>
      </div>

      <div className="p-5">
        {loading ? (
          <div className="py-8 text-center text-caption text-content-tertiary flex items-center justify-center gap-2">
            <RefreshCw className="w-4 h-4 animate-spin text-brand-600" />
            Loading dead-letter events...
          </div>
        ) : total === 0 ? (
          <div className="p-4 bg-emerald-500/10 border border-emerald-500/20 rounded-input flex items-center justify-between text-caption">
            <span className="text-emerald-700 dark:text-emerald-300 font-medium flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              Event outbox healthy · 0 dead-lettered events detected
            </span>
            <span className="text-emerald-800 dark:text-emerald-300 font-mono text-xs">
              All events delivered or pending
            </span>
          </div>
        ) : (
          <div className="space-y-3">
            {events.map((ev) => (
              <div
                key={ev.id}
                className="p-3.5 bg-surface-subtle border border-border rounded-input flex flex-col md:flex-row md:items-center justify-between gap-3 text-caption hover:border-border-strong transition-subtle"
              >
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono-numbers font-semibold text-content-primary">
                      {ev.id}
                    </span>
                    <span className="font-mono text-xs px-2 py-0.5 rounded bg-surface border border-border text-content-secondary">
                      {ev.event_type}
                    </span>
                    <Link
                      href={`/ticket/${ev.ticket_id}`}
                      className="inline-flex items-center gap-1 font-mono text-xs text-brand-600 dark:text-brand-orange hover:underline"
                    >
                      <span>{ev.ticket_id}</span>
                      <ExternalLink className="w-3 h-3" />
                    </Link>
                    <span className="text-[11px] text-content-tertiary font-mono-numbers">
                      {new Date(ev.created_at).toLocaleString()}
                    </span>
                  </div>
                  {ev.last_error && (
                    <div className="text-xs font-mono text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 p-2 rounded truncate max-w-2xl">
                      Error: {ev.last_error}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0 self-end md:self-center">
                  <span className="text-[11px] text-content-tertiary">
                    Retries: {ev.retry_count}
                  </span>
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={retryingId === ev.id}
                    onClick={() => handleRetrySingle(ev.id)}
                    icon={<RotateCw className="w-3.5 h-3.5" />}
                  >
                    Retry
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}
