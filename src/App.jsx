import { Routes, Route, Navigate } from 'react-router-dom';
import Login from './routes/Login.jsx';
import Home from './routes/Home.jsx';
import Controller from './routes/Controller.jsx';
import Display from './routes/Display.jsx';
import Plans from './routes/Plans.jsx';
import PlanDetail from './routes/PlanDetail.jsx';
import Workout from './routes/Workout.jsx';
import History from './routes/History.jsx';
import Dashboard from './routes/Dashboard.jsx';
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
        </div>
      </div>
    );
  }

  const Protected = ({ children }) => <ProtectedRoute>{children}</ProtectedRoute>;

  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/" element={<Protected><Home /></Protected>} />
      <Route path="/controller" element={<Protected><Controller /></Protected>} />
      <Route path="/plans" element={<Protected><Plans /></Protected>} />
      <Route path="/plans/:planId" element={<Protected><PlanDetail /></Protected>} />
      <Route path="/workout/:workoutId" element={<Protected><Workout /></Protected>} />
      <Route path="/workout" element={<Protected><Workout /></Protected>} />
      <Route path="/history" element={<Protected><History /></Protected>} />
      <Route path="/dashboard" element={<Protected><Dashboard /></Protected>} />
      <Route path="/cast" element={<Protected><Display /></Protected>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
