// src/App.jsx
import React from "react";
import { Routes, Route, Link } from "react-router-dom";

import HomePage from "./HomePage.jsx";    // ensure filename/case matches
import GuidePage from "./GuidePage.jsx";      // ensure Guide.jsx exists
import Estimation from "./estimation.jsx";

export default function App() {
  return (
    <div>
      {/* Optional simple navbar */}
      {/* Floating Glass Navbar */}
      <nav className="fixed top-6 left-1/2 -translate-x-1/2 w-[100%] max-w-9xl z-50 bg-white/80 backdrop-blur-md border border-white/20 shadow-lg shadow-slate-200/40 rounded-2xl px-6 py-4 flex items-center justify-between transition-all duration-300">
        <div className="flex items-center gap-6">
          <Link to="/" className="flex items-center gap-2 group">
            <a class="px-6 py-3 bg-teal-500 hover:bg-teal-600 text-white font-medium rounded-lg transition-all duration-200 transform hover:scale-105 shadow-lg hover:shadow-xl flex items-center gap-2" href="/estimate" data-discover="true"><span>E</span></a>
            <span className="text-xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-slate-800 to-slate-600">
              Esti-Check
            </span>
          </Link>
        </div>

        <div className="flex items-center gap-6 text-sm font-medium text-slate-600">
          <Link to="/estimate" className="hover:text-indigo-600 transition-colors">Estimate</Link>
          <Link to="/guide" className="hover:text-indigo-600 transition-colors">Guide</Link>
          
        </div>
      </nav>

      {/* Spacer for fixed navbar */}
      <div className="h-32"></div>

      <main>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/estimate" element={<Estimation />} />
          <Route path="/guide" element={<GuidePage />} />
        </Routes>
      </main>
    </div>
  );
}
