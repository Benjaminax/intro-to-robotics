import { ConnectionState, ServerWsMessage } from "../types/vision";

export interface VisionWsClientOptions {
  token?: string;
  onStateChange: (state: ConnectionState) => void;
  onMessage: (msg: ServerWsMessage) => void;
  onError?: (reason: string) => void;
}

/**
 * Reconnecting WebSocket client that automatically picks wss:// on https:// pages
 * and routes through Vite's /ws proxy (or VITE_WS_BASE when explicitly set).
 */
export class VisionWsClient {
  private ws: WebSocket | null = null;
  private shouldReconnect = false;
  private reconnectAttempt = 0;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private token: string;
  private readonly onStateChange: (state: ConnectionState) => void;
  private readonly onMessage: (msg: ServerWsMessage) => void;
  private readonly onError?: (reason: string) => void;

  constructor(options: VisionWsClientOptions) {
    this.token = options.token ?? "";
    this.onStateChange = options.onStateChange;
    this.onMessage = options.onMessage;
    this.onError = options.onError;
  }

  public setToken(token: string): void {
    this.token = token;
  }

  public isOpen(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  public connect(): void {
    this.shouldReconnect = true;
    this.clearReconnectTimer();
    this.openSocket(false);
  }

  public disconnect(): void {
    this.shouldReconnect = false;
    this.reconnectAttempt = 0;
    this.clearReconnectTimer();
    this.clearPingTimer();
    if (this.ws) {
      const socket = this.ws;
      this.ws = null;
      try {
        socket.close(1000, "client_disconnect");
      } catch {
        // ignore close errors
      }
    }
    this.onStateChange("disconnected");
  }

  public sendFrame(jpegBuffer: ArrayBuffer): boolean {
    if (!this.isOpen() || !this.ws) {
      return false;
    }
    // Avoid saturating socket send buffer on slow networks
    if (this.ws.bufferedAmount > 512 * 1024) {
      return false;
    }
    this.ws.send(jpegBuffer);
    return true;
  }

  public sendJson(payload: Record<string, unknown>): boolean {
    if (!this.isOpen() || !this.ws) {
      return false;
    }
    this.ws.send(JSON.stringify(payload));
    return true;
  }

  private buildUrl(): string {
    const envBase = (import.meta.env.VITE_WS_BASE as string | undefined)?.trim();
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const base = envBase ? envBase.replace(/\/+$/, "") : `${protocol}//${window.location.host}`;
    const url = new URL(`${base}/ws/stream`);
    if (this.token.trim()) {
      url.searchParams.set("token", this.token.trim());
    }
    return url.toString();
  }

  private openSocket(isRetry: boolean): void {
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }

    this.onStateChange(isRetry ? "reconnecting" : "connecting");
    const socket = new WebSocket(this.buildUrl());
    socket.binaryType = "arraybuffer";
    this.ws = socket;

    socket.onopen = () => {
      if (this.ws !== socket) return;
      this.reconnectAttempt = 0;
      this.onStateChange("connected");
      this.startPingLoop();
    };

    socket.onmessage = (event: MessageEvent) => {
      if (typeof event.data !== "string") return;
      try {
        const parsed = JSON.parse(event.data) as ServerWsMessage;
        this.onMessage(parsed);
      } catch (err) {
        this.onError?.(`Invalid JSON from server: ${String(err)}`);
      }
    };

    socket.onerror = () => {
      this.onError?.("WebSocket transport error");
    };

    socket.onclose = (event: CloseEvent) => {
      this.clearPingTimer();
      if (this.ws === socket) {
        this.ws = null;
      }
      // 4401 / 1008 = auth failure; don't spin infinitely
      if (event.code === 4401 || event.code === 1008) {
        this.shouldReconnect = false;
        this.onStateChange("auth_error");
        this.onError?.(event.reason || "Unauthorized token");
        return;
      }

      if (!this.shouldReconnect) {
        this.onStateChange("disconnected");
        return;
      }

      this.scheduleReconnect();
    };
  }

  private scheduleReconnect(): void {
    this.clearReconnectTimer();
    const baseMs = 500;
    const maxMs = 10000;
    const delay = Math.min(maxMs, baseMs * Math.pow(2, this.reconnectAttempt)) + Math.random() * 250;
    this.reconnectAttempt += 1;
    this.onStateChange("reconnecting");
    this.reconnectTimer = window.setTimeout(() => {
      if (this.shouldReconnect) {
        this.openSocket(true);
      }
    }, delay);
  }

  private startPingLoop(): void {
    this.clearPingTimer();
    this.pingTimer = window.setInterval(() => {
      if (this.isOpen()) {
        this.sendJson({ type: "ping", ts: Date.now() });
      }
    }, 15000);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private clearPingTimer(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }
}
