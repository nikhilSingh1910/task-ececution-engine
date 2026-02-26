import { Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { SSEEvent } from '../types';
import { config } from '../config';
import { logger } from '../logger';

interface SSEClient {
  id: string;
  res: Response;
  clientId: string | null;
}

class SSEService {
  private clients: Map<string, SSEClient> = new Map();
  private heartbeatInterval: NodeJS.Timeout | null = null;

  initialize(): void {
    this.heartbeatInterval = setInterval(() => {
      for (const client of this.clients.values()) {
        try {
          client.res.write(':heartbeat\n\n');
        } catch {
          this.clients.delete(client.id);
        }
      }
    }, config.SSE_HEARTBEAT_MS);

    logger.info('SSE service initialized');
  }

  addClient(res: Response, clientId: string | null): string {
    const id = uuidv4();

    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
      'Access-Control-Allow-Origin': '*',
    });

    res.write(`event: connected\ndata: ${JSON.stringify({ connectionId: id })}\n\n`);

    this.clients.set(id, { id, res, clientId });

    res.on('close', () => {
      this.clients.delete(id);
      logger.info({ sseClientId: id }, 'SSE client disconnected');
    });

    logger.info({ sseClientId: id, clientId }, 'SSE client connected');
    return id;
  }

  broadcast(event: SSEEvent): void {
    const message = `event: ${event.event}\ndata: ${JSON.stringify(event.data)}\n\n`;

    for (const client of this.clients.values()) {
      // If event has a clientId, only send to matching SSE clients
      if (event.clientId && client.clientId && client.clientId !== event.clientId) {
        continue;
      }
      try {
        client.res.write(message);
      } catch {
        this.clients.delete(client.id);
      }
    }
  }

  getClientCount(): number {
    return this.clients.size;
  }

  drainAll(): void {
    for (const client of this.clients.values()) {
      try {
        client.res.end();
      } catch {
        // ignore
      }
    }
    this.clients.clear();

    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = null;
    }

    logger.info('SSE connections drained');
  }
}

export const sseService = new SSEService();
