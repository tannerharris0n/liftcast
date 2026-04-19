import { Routes, Route, Navigate } from 'react-router-dom';
import Login from './routes/Login.jsx';
import Home from './routes/Home.jsx';
import Controller from './routes/Controller.jsx';
import Display from './routes/Display.jsx';
import ProtectedRoute from './components/ProtectedRoute.jsx';
import { useAuth } from './contexts/AuthContext.jsx';

export default function App() {
  const { configured } = useAuth();

  if (!configured) {
    return (
      <div className="min-h-screen flex items-center justify-center p-8">
        <div className="card p-8 max-w-md">
          <h1 className="text-2xl font-bold mb-4">Supabase not configured</h1>
          <p className="text-text-muted mb-4">
            Set <code className="text-accent">VITE_SUPABASE_URL</code> and{' '}
            <code className="text-accent">VITE_SUPABASE_ANON_KEY</code> in your{' '}
            <code className="text-accent">.env</code> file, then restart.
          </p>
          <p className="text-text-dim text-sm">
            See README.md for full setup instructions.
          </p>
        </div>
      </div>
    );
  }

  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route
        path="/"
        element={
          <ProtectedRoute>
            <Home />
          </ProtectedRoute>
        }
      />
      <Route
        path="/controller"
        element={
          <ProtectedRoute>
            <Controller />
          </ProtectedRoute>
        }
      />
      <Route
        path="/cast"
        element={
          <ProtectedRoute>
            <Display />
          </ProtectedRoute>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
