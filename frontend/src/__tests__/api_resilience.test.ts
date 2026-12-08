import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  fetchTickets,
  createTicket,
  assignTicket,
  unassignTicket,
  updateTicketStatus,
  escalateTicket,
  transferTicket,
  bulkAssignTickets,
  bulkUpdateStatus,
} from "@/lib/api";

describe("Frontend API Client Resilience: Tracing, Idempotency & Error Correlation", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("attaches X-Request-ID automatically on requests", async () => {
    let capturedHeaders: Headers | undefined;
    global.fetch = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
      capturedHeaders = new Headers(init?.headers);
      return {
        ok: true,
        status: 200,
        json: async () => ({ tickets: [], total: 0, limit: 20, offset: 0, view: "triage" }),
      };
    });

    await fetchTickets("triage", 20, 0, "USR-101");

    const reqId = capturedHeaders?.get("X-Request-ID");
    expect(reqId).toBeTruthy();
    expect((reqId || "").length).toBeGreaterThan(8);
  });

  it("sends Idempotency-Key on createTicket, bulkAssignTickets, and bulkUpdateStatus", async () => {
    const keys: Array<string | null> = [];
    global.fetch = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
      const hdrs = new Headers(init?.headers);
      keys.push(hdrs.get("Idempotency-Key"));
      return {
        ok: true,
        status: 200,
        json: async () => ({ id: "TCK-1", tboh_id: "TBOH-1", status: "success", total_assigned: 1, total_succeeded: 1 }),
      };
    });

    await createTicket(
      {
        title: "Test",
        description: "Desc",
        tboh_id: "TBOH-1",
        priority: "High",
        check_in_date: "2026-12-20T12:00:00Z",
      },
      "USR-101"
    );
    await bulkAssignTickets(["TCK-1"], "USR-102", "USR-104");
    await bulkUpdateStatus(["TCK-1"], "Pending", "USR-104", "custom-idem-key-99");

    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBeTruthy();
    expect(keys[0]).not.toBe(keys[1]);
    expect(keys[2]).toBe("custom-idem-key-99");
  });

  it("surfaces Retry-After on HTTP 429 and request_id reference on HTTP 500", async () => {
    global.fetch = vi.fn().mockResolvedValueOnce({
      ok: false,
      status: 429,
      headers: new Headers({ "Retry-After": "45" }),
      json: async () => ({ detail: "Rate limit exceeded." }),
    });

    await expect(fetchTickets("triage")).rejects.toThrow("Rate limit exceeded. (Retry after 45s)");

    global.fetch = vi.fn().mockResolvedValueOnce({
      ok: false,
      status: 500,
      headers: new Headers({ "X-Request-ID": "trace-500-abc" }),
      json: async () => ({ detail: "Internal server error", request_id: "trace-500-abc" }),
    });

    await expect(fetchTickets("triage")).rejects.toThrow("Internal server error (Ref: trace-500-abc)");
  });

  it("attaches If-Match ETag header when expectedVersion is provided on ticket mutations", async () => {
    const ifMatchValues: Array<string | null> = [];
    global.fetch = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
      const hdrs = new Headers(init?.headers);
      ifMatchValues.push(hdrs.get("If-Match"));
      return {
        ok: true,
        status: 200,
        json: async () => ({ status: "ok" }),
      };
    });

    await assignTicket("TCK-1", "USR-101", "USR-101", 3);
    await unassignTicket("TCK-1", "USR-101", 4);
    await updateTicketStatus("TCK-1", "Pending", "USR-101", 5);
    await escalateTicket("TCK-1", "Urgent", "USR-101", 6);
    await transferTicket("TCK-1", "USR-102", "Handoff", "USR-101", 7);
    await assignTicket("TCK-1", "USR-101", "USR-101");

    expect(ifMatchValues).toEqual([
      'W/"3"',
      'W/"4"',
      'W/"5"',
      'W/"6"',
      'W/"7"',
      null,
    ]);
  });
});
