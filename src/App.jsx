import { Link } from "react-router-dom";

export default function App() {
  return (
    <div className="min-h-screen bg-gray-100 flex flex-col items-center justify-center">
      <h1 className="text-3xl font-bold mb-4">Welcome to Kingshot Simulation</h1>
      <div className="flex flex-col gap-2">
        <Link to="/register" className="text-blue-600 hover:underline">
          Go to Registration
        </Link>
        <Link to="/login" className="text-blue-600 hover:underline">
          Go to Login
        </Link>
      </div>
    </div>
  );
}