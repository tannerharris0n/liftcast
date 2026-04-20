import { useAuth } from '../contexts/AuthContext.jsx';

export default function ProtectedRoute({ children }) {
  const { user, loading, error, refresh } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-bg">
        <div className="text-center">
          <div className="inline-flex items-center gap-2 mb-3">
            <div className="w-8 h-8 rounded-lg bg-accent flex items-center justify-center text-bg font-bold">L</div>
            <span className="text-xl font-bold tracking-tight">LiftCast</span>
          </div>
          <div className="text-text-muted text-sm tabular">Authenticating...</div>
        </div>
      </div>
    );
  }

  if (error) {
    const is401 = error.status === 401;
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="card p-6 max-w-md">
          <h1 className="text-xl font-bold mb-3">
            {is401 ? 'Not signed in' : 'Authentication error'}
          </h1>
          <p className="text-text-muted text-sm mb-4">
            {is401
              ? 'This page is gated by Cloudflare Access. If you got here without a Cloudflare sign-in prompt, something is misconfigured.'
              : error.message || 'Could not establish a session.'}
          </p>
          <div className="flex gap-2">
            <button onClick={refresh} className="btn-primary">Retry</button>
            <a href="/" className="btn-secondary">Back to start</a>
          </div>
          {error.code && (
            <div className="text-text-dim text-xs mt-3 tabular">code: {error.code}</div>
          )}
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="card p-6 max-w-md">
          <h1 className="text-xl font-bold mb-2">Signed out</h1>
          <p className="text-text-muted text-sm mb-4">
            Refresh the page to re-authenticate via Cloudflare Access.
          </p>
          <button onClick={refresh} className="btn-primary">Refresh</button>
        </div>
      </div>
    );
  }

  return children;
}
