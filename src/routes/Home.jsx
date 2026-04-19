import { Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext.jsx';

export default function Home() {
  const { user, signOut } = useAuth();

  return (
    <div className="min-h-screen p-6">
      <div className="max-w-4xl mx-auto">
        <header className="flex items-center justify-between mb-12">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-accent flex items-center justify-center text-bg font-bold">
              L
            </div>
            <span className="text-xl font-bold tracking-tight">LiftCast</span>
          </div>
          <div className="flex items-center gap-4 text-sm">
            <span className="text-text-muted">{user?.email}</span>
            <button onClick={signOut} className="text-text-muted hover:text-text">
              Sign out
            </button>
          </div>
        </header>

        <div className="mb-10">
          <h1 className="text-4xl font-bold tracking-tight mb-2">
            Pick your role on this device
          </h1>
          <p className="text-text-muted">
            Both options sync to the same session through your account.
          </p>
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <Link
            to="/controller"
            className="card p-6 hover:border-accent transition-colors group"
          >
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 rounded-lg bg-accent/10 flex items-center justify-center text-accent">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="5" y="2" width="14" height="20" rx="2" />
                  <line x1="12" y1="18" x2="12" y2="18" />
                </svg>
              </div>
              <h2 className="text-xl font-semibold">Controller</h2>
            </div>
            <p className="text-text-muted text-sm mb-4">
              Phone or laptop. Drives the workout, tracks sets and reps, starts rest timers.
            </p>
            <span className="text-accent text-sm font-medium group-hover:underline">
              Open controller &rarr;
            </span>
          </Link>

          <Link
            to="/cast"
            className="card p-6 hover:border-accent transition-colors group"
          >
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 rounded-lg bg-info/10 flex items-center justify-center text-info">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="2" y="4" width="20" height="14" rx="2" />
                  <line x1="8" y1="22" x2="16" y2="22" />
                  <line x1="12" y1="18" x2="12" y2="22" />
                </svg>
              </div>
              <h2 className="text-xl font-semibold">Display</h2>
            </div>
            <p className="text-text-muted text-sm mb-4">
              Garage monitor. Shows the current exercise, rep targets, and rest timers full-screen.
            </p>
            <span className="text-info text-sm font-medium group-hover:underline">
              Open display &rarr;
            </span>
          </Link>
        </div>

        <div className="mt-12 card p-4 text-sm text-text-muted">
          <div className="font-medium text-text mb-1">Garage kiosk setup</div>
          On the garage machine, bookmark <code className="text-accent bg-bg-raised px-1.5 py-0.5 rounded">/cast</code> and
          launch Chromium with <code className="text-accent bg-bg-raised px-1.5 py-0.5 rounded">--kiosk --app=...</code>.
          See <code className="text-accent bg-bg-raised px-1.5 py-0.5 rounded">scripts/kiosk/</code> for the installer.
        </div>
      </div>
    </div>
  );
}
