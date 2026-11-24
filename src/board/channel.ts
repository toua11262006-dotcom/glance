/**
 * Live link between the game window and the leaderboard window.
 * BroadcastChannel works between windows of the same browser with no network,
 * which is exactly the booth setup: laptop screen + second monitor.
 */
export type BoardMessage =
  | { type: "live"; score: number; timeLeftMs: number; combo: number }
  | { type: "idle" }
  | { type: "scores-changed"; highlightId?: string };

const CHANNEL = "glance.board.v1";

export interface BoardLink {
  send(msg: BoardMessage): void;
  close(): void;
}

export function openBoardLink(onMessage?: (msg: BoardMessage) => void): BoardLink {
  if (typeof BroadcastChannel === "undefined") return { send() {}, close() {} };
  const ch = new BroadcastChannel(CHANNEL);
  if (onMessage) ch.onmessage = (ev) => onMessage(ev.data as BoardMessage);
  return {
    send(msg) {
      try {
        ch.postMessage(msg);
      } catch {
        /* the board is optional; never let it break a run */
      }
    },
    close() {
      ch.close();
    },
  };
}
