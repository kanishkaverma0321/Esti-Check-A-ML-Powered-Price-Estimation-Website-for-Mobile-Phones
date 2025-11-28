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
      <header className="bg-white shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <Link to="/" className="text-xl font-bold text-slate-800">Esti-Check</Link>
            <nav className="hidden sm:flex gap-3">
              <Link to="/estimate" className="text-slate-600 hover:text-slate-900">Estimate</Link>
              <Link to="/guide" className="text-slate-600 hover:text-slate-900">Guide</Link>
            </nav>
          </div>
          <div>
            {/* placeholder for city dropdown / auth */}
          </div>
        </div>
      </header>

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
