import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Board } from "./ui/Board";
import { Game } from "./ui/Game";
import "./styles.css";

const isBoard = new URLSearchParams(window.location.search).get("view") === "board";

createRoot(document.getElementById("root")!).render(<StrictMode>{isBoard ? <Board /> : <Game />}</StrictMode>);
