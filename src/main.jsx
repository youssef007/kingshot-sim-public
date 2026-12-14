import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import App from "./App.jsx";
import Register from "./pages/Register.jsx";
import Login from "./pages/Login.jsx";
import ChiefDashboard from "./pages/ChiefDashboard.jsx";
import LeaderDashboard from "./pages/LeaderDashboard.jsx";
import MemberDashboard from "./pages/MemberDashboard.jsx";
import "./index.css";

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<App />} />
        <Route path="/register" element={<Register />} />
        <Route path="/login" element={<Login />} />
        <Route path="/chief-dashboard" element={<ChiefDashboard />} />
        <Route path="/leader-dashboard" element={<LeaderDashboard />} />
        <Route path="/member-dashboard" element={<MemberDashboard />} />
      </Routes>
    </BrowserRouter>
  </React.StrictMode>
);