import { useState } from "react";
import { signInWithEmailAndPassword, sendPasswordResetEmail } from "firebase/auth";
import { auth, db } from "../firebase";
import { doc, getDoc } from "firebase/firestore";
import { useNavigate, Link } from "react-router-dom";

export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [showReset, setShowReset] = useState(false);
  const [resetEmail, setResetEmail] = useState("");

  const navigate = useNavigate();

  const handleLogin = async (e) => {
    e.preventDefault();
    setMessage("");

    try {
      const userCred = await signInWithEmailAndPassword(auth, email, password);
      const userId = userCred.user.uid;
      console.log("Logged in user:", userCred.user);

      // Get user role
      const userRef = doc(db, "users", userId);
      const userSnap = await getDoc(userRef);
      if (!userSnap.exists()) {
        setMessage("❌ User profile not found");
        return;
      }
      const role = userSnap.data().role;

      setMessage("✅ Login successful!");
      // Redirect based on role
      if (role === "chief") {
        navigate("/chief-dashboard");
      } else if (role === "leader") {
        navigate("/leader-dashboard");
      } else {
        navigate("/member-dashboard");
      }
    } catch (error) {
      console.error("Login error:", error);
      if (error.code === "auth/user-not-found" || error.code === "auth/wrong-password") {
        setMessage("❌ Invalid email or password");
      } else {
        setMessage("Error: " + error.message);
      }
    }
  };

  const handlePasswordReset = async (e) => {
    e.preventDefault();
    setMessage(""); // Clear any previous messages
    
    if (!resetEmail) {
      setMessage("❌ Please enter your email");
      return;
    }
    
    try {
      await sendPasswordResetEmail(auth, resetEmail);
      setMessage("✅ Password reset email sent! Check your inbox and spam folder.");
      setResetEmail("");
      setTimeout(() => {
        setShowReset(false);
        setMessage("");
      }, 3000);
    } catch (error) {
      console.error("Password reset error:", error);
      if (error.code === "auth/user-not-found") {
        setMessage("❌ No account found with this email");
      } else {
        setMessage("Error: " + error.message);
      }
    }
  };
  
  

  return (
    <div className="min-h-screen bg-gray-100 flex items-center justify-center p-6">
      {!showReset ? (
        // Login Form
        <form
          onSubmit={handleLogin}
          className="bg-white p-6 rounded-2xl shadow-md w-full max-w-md flex flex-col gap-3"
        >
          <h2 className="text-2xl font-bold text-center">Login</h2>
  
          <input
            type="email"
            placeholder="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="border p-2 rounded-lg"
          />
  
          <input
            type="password"
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="border p-2 rounded-lg"
          />
  
          <button
            type="submit"
            className="bg-blue-600 text-white rounded-lg p-2 hover:bg-blue-700 transition"
          >
            Login
          </button>
  
          {message && <p className="text-center mt-2">{message}</p>}
  
          <button
            type="button"
            onClick={() => {
              setShowReset(true);
              setMessage(""); // ADD THIS LINE
            }}
            className="text-blue-600 hover:underline text-sm"
          >
            Forgot Password?
          </button>
  
          <p className="text-center mt-4">
            Need to register?{" "}
            <Link to="/register" className="text-blue-600 hover:underline">
              Go to Registration
            </Link>
          </p>
        </form>
      ) : (
        // Password Reset Form
        <form
          onSubmit={handlePasswordReset}
          className="bg-white p-6 rounded-2xl shadow-md w-full max-w-md flex flex-col gap-3"
        >
          <h2 className="text-2xl font-bold text-center">Reset Password</h2>
          <p className="text-sm text-gray-600 text-center">
            Enter your email to receive a password reset link
          </p>

          {/* Hidden dummy password field to catch password autofill */}
          <input
            type="password"
            name="dummy-password"
            autoComplete="new-password"
            tabIndex={-1}
            style={{ position: 'absolute', top: '-9999px', left: '-9999px' }}
          />

          <input
            type="email"
            name="reset-email"
            autoComplete="email"
            placeholder="Email"
            value={resetEmail}
            onChange={(e) => setResetEmail(e.target.value)}
            className="border p-2 rounded-lg"
          />

          <button
            type="submit"
            className="bg-blue-600 text-white rounded-lg p-2 hover:bg-blue-700 transition"
          >
            Send Reset Email
          </button>

          {message && <p className="text-center mt-2">{message}</p>}

          {/* Spam folder helper note */}
          <div className="bg-yellow-50 border-l-4 border-yellow-400 p-3 rounded text-xs text-yellow-800 mt-3">
            <p className="font-semibold mb-1">📧 Important: Check Your Spam Folder</p>
            <p>Password reset emails sometimes go to spam. If you don't see it in your inbox, please check your spam/junk folder and mark it as "Not Spam".</p>
          </div>

          <button
            type="button"
            onClick={() => {
              setShowReset(false);
              setMessage("");
              setResetEmail("");
            }}
            className="text-gray-600 hover:underline text-sm"
          >
            Back to Login
          </button>
        </form>
      )}
    </div>
  );
  
}