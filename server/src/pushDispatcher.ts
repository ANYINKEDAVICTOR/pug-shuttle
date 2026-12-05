export type PushRoute = "/map" | "/notifications" | "/stops";

export interface PushMessage {
  to: string;
  title: string;
  body: string;
  sound: "default";
  priority: "high";
  channelId: "shuttle-alerts";
  data: {
    route: PushRoute;
    shuttleId: string;
    stopId: string;
  };
}

export interface PushTicket {
  status: "ok" | "error";
  message?: string;
  details?: { error?: string };
}

export interface PushTransport {
  (messages: PushMessage[]): Promise<PushTicket[]>;
}

export interface PushDispatchResult {
  sent: number;
  failed: number;
  disabledTokens: string[];
  errors: string[];
  dryRun: boolean;
}

function isPushTicket(value: unknown): value is PushTicket {
  if (typeof value !== "object" || value === null || !("status" in value)
    || (value.status !== "ok" && value.status !== "error")) return false;
  if ("message" in value && value.message !== undefined && typeof value.message !== "string") return false;
  if ("details" in value && value.details !== undefined) {
    if (typeof value.details !== "object" || value.details === null) return false;
    if ("error" in value.details && value.details.error !== undefined
      && typeof value.details.error !== "string") return false;
  }
  return true;
}

async function expoTransport(messages: PushMessage[]): Promise<PushTicket[]> {
  const response = await fetch("https://exp.host/--/api/v2/push/send", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(messages),
  });
  if (!response.ok) throw new Error(`Expo Push API returned HTTP ${response.status}.`);
  const payload: unknown = await response.json();
  if (typeof payload !== "object" || payload === null || !("data" in payload)
    || !Array.isArray(payload.data)) {
    throw new Error("Expo Push API returned an invalid ticket response.");
  }
  if (!payload.data.every(isPushTicket)) {
    throw new Error("Expo Push API returned an invalid ticket.");
  }
  return payload.data;
}

export class ExpoPushDispatcher {
  private readonly transport: PushTransport;
  private readonly dryRun: boolean;

  constructor(options: { dryRun?: boolean; transport?: PushTransport } = {}) {
    this.dryRun = options.dryRun ?? false;
    this.transport = options.transport ?? expoTransport;
  }

  async send(messages: PushMessage[]): Promise<PushDispatchResult> {
    const result: PushDispatchResult = {
      sent: 0,
      failed: 0,
      disabledTokens: [],
      errors: [],
      dryRun: this.dryRun,
    };
    for (let offset = 0; offset < messages.length; offset += 100) {
      const batch = messages.slice(offset, offset + 100);
      if (this.dryRun) {
        result.sent += batch.length;
        continue;
      }
      let tickets: PushTicket[];
      try {
        tickets = await this.transport(batch);
      } catch (error) {
        result.failed += batch.length;
        result.errors.push(error instanceof Error ? error.message : "Expo Push API request failed.");
        continue;
      }
      if (tickets.length !== batch.length) {
        result.failed += batch.length;
        result.errors.push(`Expo Push API returned ${tickets.length} tickets for ${batch.length} messages.`);
        continue;
      }
      tickets.forEach((ticket, index) => {
        if (ticket.status === "ok") {
          result.sent += 1;
          return;
        }
        result.failed += 1;
        const token = batch[index]?.to;
        if (ticket.details?.error === "DeviceNotRegistered" && token) {
          result.disabledTokens.push(token);
        }
        if (ticket.message) result.errors.push(ticket.message);
      });
    }
    return result;
  }
}
