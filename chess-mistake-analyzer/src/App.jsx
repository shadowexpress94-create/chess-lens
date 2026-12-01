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
import RequireAuth from "./components/RequireAuth";

const guard = (el) => <RequireAuth>{el}</RequireAuth>;

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/analyzing" element={guard(<Analyzing />)} />
        <Route path="/dashboard" element={guard(<Dashboard />)} />
        <Route path="/game/:id" element={guard(<GameReview />)} />
        <Route path="/lab/review/:id" element={guard(<LabGameReview />)} />
        <Route path="/practice" element={guard(<Practice />)} />
        <Route path="/openings" element={guard(<Openings />)} />
        <Route path="/openings/:slug" element={guard(<OpeningDetail />)} />
        <Route path="/theory-lab" element={guard(<TheoryLab />)} />
        <Route path="/login" element={<Login />} />
      </Routes>
    </BrowserRouter>
  );
}
