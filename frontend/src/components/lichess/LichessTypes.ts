
export interface UserGame {
  id: string;
  speed: string;
  lastMoveAt: number;
  status: string;
  winner?: "white" | "black";
  players: {
    white: GameUser;
    black: GameUser;
  };
  pgn: string;
}

export interface GameUser {
  user?: { id: string; name: string };
  rating?: number;
}

export const getSpeedColor = (speed: string): string => {
  switch (speed) {
    case "bullet":
    case "ultrabullet":
      return "#e67e22"; // Orange
    case "blitz":
      return "#f39c12"; // Yellow-orange
    case "rapid":
      return "#27ae60"; // Green
    case "classical":
    case "correspondence":
      return "#2980b9"; // Blue
    default:
      return "#95a5a6"; // Gray
  }
};

import { apiFetch, ApiError } from '@/lib/api';

/** Outcome of a Lichess username lookup: the player exists, Lichess says there's no such user, or the lookup itself failed. */
export type LichessLookupStatus = "found" | "notFound" | "error";

export const fetchUserRecentGames = async (
    username: string
): Promise<{ games: UserGame[]; status: LichessLookupStatus }> => {
    try {
        const rawData = await apiFetch<string>(
            `https://lichess.org/api/games/user/${username}?until=${Date.now()}&max=20&pgnInJson=true&sort=dateDesc`,
            { method: "GET", headers: { accept: "application/x-ndjson" } }
        );

        const games = rawData
            .split("\n")
            .filter(Boolean)
            .map((game) => JSON.parse(game)) as UserGame[];
        return { games, status: "found" };
    } catch (error) {
        if (error instanceof ApiError && error.status === 404) return { games: [], status: "notFound" };
        console.error("Error fetching recent games:", error);
        return { games: [], status: "error" };
    }
};

/**
 * Checks a Lichess username via the same-origin verify-player proxy, which
 * tells a genuine 404 / closed account apart from a network or upstream failure.
 */
export const lookupLichessPlayer = async (username: string): Promise<LichessLookupStatus> => {
    try {
        const res = await fetch(
            `/api/onboarding/verify-player?platform=lichess&username=${encodeURIComponent(username)}`
        );
        if (!res.ok) return "error";
        const data = await res.json();
        return data?.found ? "found" : "notFound";
    } catch {
        return "error";
    }
};
