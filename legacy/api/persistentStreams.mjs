// Only long-lived subscriptions participate. Normal requests finish through server.close().
const streams = new Set();
let draining = false;

export function startPersistentStream(response, headers = {}) {
  if (response.destroyed || response.writableEnded) return false;
  if (draining) {
    response.writeHead(503, { Connection: 'close', 'Retry-After': '1' });
    response.end();
    return false;
  }
  response.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
    ...headers,
  });
  streams.add(response);
  const heartbeat = setInterval(() => {
    if (!response.destroyed && !response.writableEnded) response.write(': keepalive\n\n');
  }, 20000);
  heartbeat.unref();
  response.once('close', () => {
    clearInterval(heartbeat);
    streams.delete(response);
  });
  return true;
}

export function drainPersistentStreams() {
  draining = true;
  for (const response of streams) {
    if (response.destroyed || response.writableEnded) continue;
    response.shouldKeepAlive = false;
    response.end();
  }
}
