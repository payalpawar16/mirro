import { useState } from "react";
import { api } from "../api";
import { useAuth } from "../auth";
import { Logo } from "../board/Icons";
import type { UserDto } from "../types";

export function AuthPage() {
  const setSession = useAuth((s) => s.setSession);
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const body = mode === "login" ? { email, password } : { email, password, displayName };
      const result = await api<{ token: string; user: UserDto }>(`/api/auth/${mode}`, { method: "POST", body });
      setSession(result.token, result.user);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-layout">
      <aside className="auth-hero">
        <div className="brand"><Logo size={40} /><span>MIRRO</span></div>
        <h2>Think together, on one infinite canvas.</h2>
        <ul>
          <li><b>Live</b> editing with colourful cursors</li>
          <li><b>Roles</b> for owners, editors, commenters and viewers</li>
          <li><b>Works offline</b> and merges when you are back</li>
          <li><b>Share links</b> in two clicks</li>
        </ul>
        <div className="blobs" aria-hidden="true"><i /><i /><i /></div>
      </aside>
      <form className="card" onSubmit={submit}>
        <h1>{mode === "login" ? "Welcome back" : "Create your account"}</h1>
        <p className="muted">{mode === "login" ? "Log in to open your boards." : "It takes ten seconds."}</p>
        {mode === "register" && (
          <label>
            Your name
            <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} required maxLength={100} />
          </label>
        )}
        <label>
          Email
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
        </label>
        <label>
          Password {mode === "register" && <span className="muted">(at least 8 characters)</span>}
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={mode === "register" ? 8 : 1}
            autoComplete={mode === "login" ? "current-password" : "new-password"}
          />
        </label>
        {error && <p className="error">{error}</p>}
        <button className="primary" disabled={busy}>
          {busy ? "Please wait..." : mode === "login" ? "Log in" : "Create account"}
        </button>
        <button type="button" className="link" onClick={() => { setMode(mode === "login" ? "register" : "login"); setError(""); }}>
          {mode === "login" ? "New here? Create an account" : "I already have an account"}
        </button>
      </form>
    </div>
  );
}
