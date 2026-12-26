import { useEffect, useState } from "react";
import { api } from "../api";
import type { BoardDto } from "../types";

/** Opened from a share link: joins the board with the link's role, then shows the board. */
export function JoinPage({ token }: { token: string }) {
  const [error, setError] = useState("");
  useEffect(() => {
    api<BoardDto>(`/api/share-links/${encodeURIComponent(token)}/join`, { method: "POST" })
      .then((board) => {
        window.location.hash = `#/board/${board.id}`;
      })
      .catch((e: Error) => setError(e.message));
  }, [token]);
  return (
    <div className="center-page">
      {error ? (
        <>
          <p className="error">{error}</p>
          <a href="#/">Back to my boards</a>
        </>
      ) : (
        <p>Joining board...</p>
      )}
    </div>
  );
}
