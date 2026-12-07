// Server-Sent Events hub for chat (doctor meeting item 16). One response per open tab,
// kept in memory per user id. Single Node process only: with more than one process the
// events would need a shared bus (Postgres LISTEN/NOTIFY or Redis).
const streams = new Map();
const PING_MS = 25_000;

export function openStream(id, req, res) {
  const userId = Number(id);
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.write("retry: 3000\n\n");
  if (!streams.has(userId)) streams.set(userId, new Set());
  streams.get(userId).add(res);

  const ping = setInterval(() => res.write(": ping\n\n"), PING_MS);
  req.on("close", () => {
    clearInterval(ping);
    const set = streams.get(userId);
    set?.delete(res);
    if (set?.size === 0) streams.delete(userId);
  });
}

// Sends one event to every open tab of each user id.
export function publish(userIds, event, data) {
  const frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const id of new Set(userIds.map(Number))) {
    for (const res of streams.get(id) ?? []) res.write(frame);
  }
}
