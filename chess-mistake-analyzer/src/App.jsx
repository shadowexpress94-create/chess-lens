import { BrowserRouter, Routes, Route } from "react-router-dom";
import Landing from "./pages/Landing";
import Analyzing from "./pages/Analyzing";
import Dashboard from "./pages/Dashboard";
import GameReview, { LabGameReview } from "./pages/GameReview";
import Practice from "./pages/Practice";
import Openings from "./pages/Openings";
import OpeningDetail from "./pages/OpeningDetail";
import Login from "./pages/Login";
import TheoryLab from "./pages/TheoryLab";

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/analyzing" element={<Analyzing />} />
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/game/:id" element={<GameReview />} />
        <Route path="/lab/review/:id" element={<LabGameReview />} />
        <Route path="/practice" element={<Practice />} />
        <Route path="/openings" element={<Openings />} />
        <Route path="/openings/:slug" element={<OpeningDetail />} />
        <Route path="/theory-lab" element={<TheoryLab />} />
        <Route path="/login" element={<Login />} />
      </Routes>
    </BrowserRouter>
  );
}
