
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

export const fetchUserRecentGames = async (
    username: string
): Promise<UserGame[]> => {
    try {
        const rawData = await apiFetch<string>(
            `https://lichess.org/api/games/user/${username}?until=${Date.now()}&max=20&pgnInJson=true&sort=dateDesc`,
            { method: "GET", headers: { accept: "application/x-ndjson" } }
        );

        return rawData
            .split("\n")
            .filter(Boolean)
            .map((game) => JSON.parse(game)) as UserGame[];
    } catch (error) {
        if (error instanceof ApiError && error.status === 404) return [];
        console.error("Error fetching recent games:", error);
        return [];
    }
};
