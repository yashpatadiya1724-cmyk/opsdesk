import { TicketsListResponse, TicketDetail, InsightsResponse } from "./types";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

function generateCorrelationId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `req-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

async function request<T>(path: string, options: RequestInit = {}, userId: string = "USR-101"): Promise<T> {
  const url = `${API_BASE}${path}`;
  const headers = new Headers(options.headers || {});
  headers.set("X-User-Id", userId);
  if (!headers.has("X-Request-ID")) {
    headers.set("X-Request-ID", generateCorrelationId());
  }

  if (typeof window !== "undefined") {
    const token = localStorage.getItem("opsdesk_token");
    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }
  }

  if (!headers.has("Content-Type") && options.body && typeof options.body === "string") {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(url, { ...options, headers });
  if (!res.ok) {
    if (res.status === 401 && typeof window !== "undefined") {
      const token = localStorage.getItem("opsdesk_token");
      const authMode = process.env.NEXT_PUBLIC_AUTH_MODE || (token ? "jwt" : "demo");
      if (authMode === "jwt" || token) {
        localStorage.removeItem("opsdesk_token");
        if (window.location && window.location.pathname !== "/login") {
          const redirectPath = `/login?from=${encodeURIComponent(window.location.pathname + (window.location.search || ""))}`;
          window.location.href = redirectPath;
        }
      }
    }
    let errorDetail = `HTTP ${res.status}`;
    let errRequestId: string | null = res.headers?.get?.("X-Request-ID") ?? null;
    try {
      const errJson = await res.json();
      errorDetail = errJson.detail || errorDetail;
      if (errJson.request_id) {
        errRequestId = errJson.request_id;
      }
    } catch {
      // ignore json parse error
    }
    if (res.status === 429) {
      const retryAfter = res.headers?.get?.("Retry-After");
      if (retryAfter && !errorDetail.includes("Retry")) {
        errorDetail = `${errorDetail} (Retry after ${retryAfter}s)`;
      }
    } else if (res.status >= 500 && errRequestId) {
      errorDetail = `${errorDetail} (Ref: ${errRequestId})`;
    }
    throw new Error(errorDetail);
  }
  return res.json();
}

export async function fetchTickets(
  view: string = "triage",
  limit: number = 20,
  offset: number = 0,
  userId: string = "USR-101",
  intentFilter?: string,
  searchQuery?: string,
  priorityFilter?: string,
  statusFilter?: string,
  signal?: AbortSignal
): Promise<TicketsListResponse> {
  let path = `/api/tickets?view=${encodeURIComponent(view)}&limit=${limit}&offset=${offset}`;
  if (intentFilter) {
    path += `&intent=${encodeURIComponent(intentFilter)}`;
  }
  if (searchQuery && searchQuery.trim()) {
    path += `&search=${encodeURIComponent(searchQuery.trim())}`;
  }
  if (priorityFilter) {
    path += `&priority=${encodeURIComponent(priorityFilter)}`;
  }
  if (statusFilter) {
    path += `&status=${encodeURIComponent(statusFilter)}`;
  }
  return request<TicketsListResponse>(path, { signal }, userId);
}

export async function fetchTicketDetail(id: string, userId: string = "USR-101", signal?: AbortSignal): Promise<TicketDetail> {
  return request<TicketDetail>(`/api/tickets/${encodeURIComponent(id)}`, { signal }, userId);
}

export async function createTicket(
  payload: {
    title: string;
    description: string;
    tboh_id: string;
    priority: string;
    check_in_date: string;
    lcd_date?: string | null;
    intent?: string | null;
    agency_id?: string | null;
  },
  userId: string = "USR-101",
  idempotencyKey?: string
): Promise<{ id: string; tboh_id: string; status: string }> {
  return request("/api/tickets", {
    method: "POST",
    headers: { "Idempotency-Key": idempotencyKey || generateCorrelationId() },
    body: JSON.stringify(payload),
  }, userId);
}

function occHeaders(expectedVersion?: number): Record<string, string> | undefined {
  return expectedVersion !== undefined ? { "If-Match": `W/"${expectedVersion}"` } : undefined;
}

export async function assignTicket(ticketId: string, agentId: string, userId: string = "USR-101", expectedVersion?: number) {
  return request(`/api/tickets/${ticketId}/assign`, {
    method: "POST",
    headers: occHeaders(expectedVersion),
    body: JSON.stringify({ agent_id: agentId }),
  }, userId);
}

export async function unassignTicket(ticketId: string, userId: string = "USR-101", expectedVersion?: number) {
  return request(`/api/tickets/${ticketId}/unassign`, {
    method: "POST",
    headers: occHeaders(expectedVersion),
  }, userId);
}

export async function updateTicketStatus(ticketId: string, status: string, userId: string = "USR-101", expectedVersion?: number) {
  return request(`/api/tickets/${ticketId}/status`, {
    method: "POST",
    headers: occHeaders(expectedVersion),
    body: JSON.stringify({ status }),
  }, userId);
}

export async function escalateTicket(ticketId: string, reason: string, userId: string = "USR-101", expectedVersion?: number) {
  return request(`/api/tickets/${ticketId}/escalate`, {
    method: "POST",
    headers: occHeaders(expectedVersion),
    body: JSON.stringify({ reason }),
  }, userId);
}

export async function transferTicket(ticketId: string, targetAgentId: string, reason: string, userId: string = "USR-101", expectedVersion?: number) {
  return request(`/api/tickets/${ticketId}/transfer`, {
    method: "POST",
    headers: occHeaders(expectedVersion),
    body: JSON.stringify({ target_agent_id: targetAgentId, reason }),
  }, userId);
}

export async function postMessage(ticketId: string, messageType: "PublicReply" | "InternalNote", content: string, userId: string = "USR-101") {
  return request(`/api/tickets/${ticketId}/messages`, {
    method: "POST",
    body: JSON.stringify({ message_type: messageType, content }),
  }, userId);
}

export async function createSideThread(
  ticketId: string,
  payload: { supplier_name: string; subject: string; recipients: string[]; initial_message: string },
  userId: string = "USR-101"
) {
  return request(`/api/tickets/${ticketId}/side-threads`, {
    method: "POST",
    body: JSON.stringify(payload),
  }, userId);
}

export async function postSideThreadMessage(ticketId: string, sideConversationId: string, body: string, userId: string = "USR-101") {
  return request(`/api/tickets/${ticketId}/side-threads/${sideConversationId}/messages`, {
    method: "POST",
    body: JSON.stringify({ body }),
  }, userId);
}

export async function suggestIntent(title: string, description: string, userId: string = "USR-101") {
  return request<{ intent: string; confidence: number; source: string }>("/api/ai/suggest-intent", {
    method: "POST",
    body: JSON.stringify({ title, description }),
  }, userId);
}

export async function linkSuggestedBug(ticketId: string, bugLink: string, userId: string = "USR-101") {
  return request(`/api/tickets/${ticketId}/link-suggestion`, {
    method: "POST",
    body: JSON.stringify({ bug_link: bugLink }),
  }, userId);
}

export async function fetchInsightsThemes(days: number = 7, userId: string = "USR-104"): Promise<InsightsResponse> {
  return request<InsightsResponse>(`/api/insights/themes?days=${days}`, {}, userId);
}

export function getExportUrl(): string {
  return `${API_BASE}/api/export/tickets.csv`;
}

export async function loginUser(
  email: string,
  password: string
): Promise<{ access_token: string; token_type: string; expires_in?: number; user?: { id: string; name: string; role: string; email: string } }> {
  const data = await request<{
    access_token: string;
    token_type: string;
    expires_in?: number;
    user?: { id: string; name: string; role: string; email: string };
  }>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  if (typeof window !== "undefined" && data?.access_token) {
    localStorage.setItem("opsdesk_token", data.access_token);
    if (data.user?.id) {
      localStorage.setItem("opsdesk_user_id", data.user.id);
    }
  }
  return data;
}

export async function bulkAssignTickets(
  ticketIds: string[],
  agentId: string,
  userId: string = "USR-101",
  idempotencyKey?: string
) {
  return request<{ status: string; total_assigned: number; agent_id: string; assigned_ticket_ids: string[] }>(
    "/api/tickets/bulk-assign",
    {
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey || generateCorrelationId() },
      body: JSON.stringify({ ticket_ids: ticketIds, agent_id: agentId }),
    },
    userId
  );
}

export async function bulkUpdateStatus(
  ticketIds: string[],
  newStatus: string,
  userId: string = "USR-101",
  idempotencyKey?: string
) {
  return request<{ status: string; total_succeeded: number; total_failed: number; succeeded_ticket_ids: string[] }>(
    "/api/tickets/bulk-status",
    {
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey || generateCorrelationId() },
      body: JSON.stringify({ ticket_ids: ticketIds, status: newStatus }),
    },
    userId
  );
}

export interface AuditLogEntry {
  id: string;
  ticket_id: string;
  actor_id: string;
  action: string;
  details: Record<string, unknown>;
  created_at: string;
}

export async function fetchAuditTrail(ticketId: string, order: "asc" | "desc" = "desc", userId: string = "USR-101"): Promise<AuditLogEntry[]> {
  return request<AuditLogEntry[]>(
    `/api/tickets/${encodeURIComponent(ticketId)}/audit-trail?order=${order}`,
    {},
    userId
  );
}

export interface DeadLetterEvent {
  id: string;
  event_type: string;
  ticket_id: string;
  agency_id: string;
  visibility: string;
  payload: Record<string, unknown>;
  created_at: string;
  delivered_at?: string | null;
  status: string;
  retry_count: number;
  last_error?: string | null;
}

export async function fetchDeadLetterEvents(limit: number = 50, offset: number = 0, userId: string = "USR-104") {
  return request<{ events: DeadLetterEvent[]; total: number }>(
    `/api/admin/outbox/dead-letter?limit=${limit}&offset=${offset}`,
    {},
    userId
  );
}

export async function retryDeadLetterEvent(eventId: string, userId: string = "USR-104") {
  return request<{ id: string; status: string; retry_count: number; message: string }>(
    `/api/admin/outbox/retry/${encodeURIComponent(eventId)}`,
    { method: "POST" },
    userId
  );
}

export async function retryAllDeadLetterEvents(userId: string = "USR-104") {
  return request<{ retried_count: number; message: string }>(
    "/api/admin/outbox/retry-all",
    { method: "POST" },
    userId
  );
}


