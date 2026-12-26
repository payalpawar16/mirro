import { useEffect, useState } from "react";
import { useAuth } from "./auth";
import { AuthPage } from "./pages/AuthPage";
import { BoardsPage } from "./pages/BoardsPage";
import { BoardPage } from "./pages/BoardPage";
import { JoinPage } from "./pages/JoinPage";

function useHash(): string {
  const [hash, setHash] = useState(window.location.hash || "#/");
  useEffect(() => {
    const onChange = () => setHash(window.location.hash || "#/");
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return hash;
}

export default function App() {
  const token = useAuth((s) => s.token);
  const hash = useHash();
  if (!token) return <AuthPage />; // the share link stays in the address bar, so after login we continue
  const board = hash.match(/^#\/board\/([0-9a-f-]{36})$/i);
  if (board) return <BoardPage key={board[1]} boardId={board[1]} />;
  const join = hash.match(/^#\/join\/([\w-]+)$/);
  if (join) return <JoinPage key={join[1]} token={join[1]} />;
  return <BoardsPage />;
}
